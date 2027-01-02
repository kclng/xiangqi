"""Trains a network: `python -m xiangqi.train runs/first data/games.npz --steps 2000`.

`runs/first/report.html` shows how it is going, also while it runs (`report.py`).

Ctrl+C saves and stops. The same command goes on from there, and on the same machine it ends
with exactly the same weights as a run that was never stopped. For that, nothing is random that
does not follow from the seed and the number of the step.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import platform
import shutil
import signal
import subprocess
from collections.abc import Callable, Iterator
from dataclasses import asdict, dataclass, fields
from datetime import UTC, datetime
from pathlib import Path
from time import perf_counter
from typing import Any, NamedTuple

import numpy as np
import torch
from torch import Tensor

from .batches import Batch, Data
from .dataset import Positions, join, load, summary
from .encoding import ENCODING
from .export import halve, to_onnx
from .files import replace_file, replace_text
from .model import Network, Shape
from .report import write_report
from .results import MEASURED, precision_of, sha256, with_added

CHECKPOINT = "checkpoint-v1"


@dataclass(frozen=True)
class Settings:
    """What decides the result, together with the data. Saved with every checkpoint."""

    blocks: int = 6
    channels: int = 64
    steps: int = 1000
    batch: int = 1024
    # At its highest: it rises for `warm_up` steps, and then falls to 0 in the last one.
    learning_rate: float = 0.002
    warm_up: int = 100
    weight_decay: float = 0.01
    # How much the value counts, next to the policy.
    value_weight: float = 1.0
    # Calculates in bf16, which may be faster on a graphics card. The weights stay in 32 bits.
    bf16: bool = False
    # Or in fp16, as on a T4, which has no bf16. Its range is much smaller: the loss is scaled up
    # before the backward pass, so that small gradients do not become 0, and a step whose
    # gradients do not fit is left out.
    fp16: bool = False
    seed: int = 1

    def __post_init__(self) -> None:
        for field in fields(self):
            value = getattr(self, field.name)
            # As in the default: no 1.5 steps, and no True for a number. But 1 is fine for 1.0.
            kinds = (int, float) if isinstance(field.default, float) else (type(field.default),)
            if type(value) not in kinds:
                raise ValueError(f"{field.name}: {value!r} is not {kinds[-1].__name__}")
        for name in ("blocks", "channels", "steps", "batch"):
            if getattr(self, name) < 1:
                raise ValueError(f"{name}: at least 1")
        for name in ("learning_rate", "warm_up", "weight_decay", "value_weight", "seed"):
            # Written so that it also refuses what is not a number.
            if not 0 <= getattr(self, name) < math.inf:
                raise ValueError(f"{name}: not below 0, and a number")
        if self.bf16 and self.fp16:
            raise ValueError("bf16 and fp16: only one of them")


PRECISIONS = ("32", "bf16", "fp16")


def choose_precision(device: torch.device) -> str:
    """For `--precision auto`, never below 16 bits (Kevin).

    A processor without instructions for 16 bits, as the server's, is fastest in 32: there, bf16
    took 2 to 3 times and fp16 25 times as long. On graphics cards, 16 bits is expected to be
    faster, but that is not measured here yet. From the A100 and RTX 30 on (compute capability 8)
    they have bf16; older ones, such as the T4 (7.5), only fp16, which needs a scaled loss. In a
    small test (`training/experiments/formats.json`, 200 steps and 1 or 2 seeds) neither was found
    to learn differently from 32 bits, which with so few seeds says little.
    """
    if device.type != "cuda":
        return "32"
    major, _ = torch.cuda.get_device_capability(device)
    return "bf16" if major >= 8 else "fp16"


class Losses(NamedTuple):
    """For every position."""

    policy: Tensor
    value: Tensor


def legal_logits(policy: Tensor, batch: Batch) -> Tensor:
    """In the order of `batch.moves`. In 32 bits, whatever the network calculated in."""
    # Not minus infinity for the others: that times a chance of 0 is not a number.
    return policy.float().gather(1, batch.moves).masked_fill(~batch.legal, -1e9)


def losses(policy: Tensor, value: Tensor, batch: Batch) -> Losses:
    """Cross-entropies. 0 where the data has no move or no value to learn."""
    return Losses(
        -(batch.chances * legal_logits(policy, batch).log_softmax(1)).sum(1),
        -(batch.value * value.float().log_softmax(1)).sum(1),
    )


def learning_rate(settings: Settings, step: int) -> float:
    rise = min(1.0, (step + 1) / max(1, settings.warm_up))
    fall = (1 + math.cos(math.pi * step / settings.steps)) / 2
    return settings.learning_rate * rise * fall


def means(found: Losses, batch: Batch) -> Tensor:
    """The mean losses of a batch for the policy and the value, and of how many positions each.

    Each only over the positions that have something to learn for it. Otherwise games without a
    result would make the value count less, and the losses look better than they are.
    """
    sums = torch.stack([found.policy.sum(), found.value.sum()])
    counts = torch.stack([(batch.chances.sum(1) > 0).sum(), (batch.value.sum(1) > 0).sum()])
    return torch.cat([sums / counts.clamp(min=1), counts])


def _seed(*numbers: int) -> int:
    """Unrelated seeds for every step and every epoch."""
    return int(np.random.SeedSequence(numbers).generate_state(1, np.uint64)[0])


def environment(device: torch.device) -> dict[str, Any]:
    """With another one, a run that goes on may get slightly different numbers."""
    return {
        "device": torch.cuda.get_device_name(device) if device.type == "cuda" else device.type,
        "machine": platform.machine(),
        "threads": torch.get_num_threads(),
        "torch": str(torch.__version__),
        "cuda": torch.version.cuda,
        "code": _CODE,
    }


def _code() -> str:
    """Of this package, also if it is not in git or was changed since."""
    digest = hashlib.sha256()
    for path in sorted(Path(__file__).parent.glob("*.py")):
        digest.update(f"{path.name} ".encode() + path.read_bytes())
    return digest.hexdigest()[:12]


# Once, at the start: that is what runs, whatever happens to the files afterwards.
_CODE = _code()


def _commit() -> str | None:
    """Of our code, or None if that is not in git. With a + if something was changed since."""
    if shutil.which("git") is None:
        return None
    command = ["git", "describe", "--always", "--abbrev=12", "--exclude=*", "--dirty=+"]
    found = subprocess.run(
        command, cwd=Path(__file__).parent, capture_output=True, text=True, check=False
    )
    return found.stdout.strip() or None


class Run:
    """A network in training, at some step."""

    def __init__(self, settings: Settings, positions: Positions, device: torch.device):
        self.settings = settings
        self.device = device
        self.step = 0
        self._digest = positions.digest()
        self._sources = positions.games_by_source()
        self._games = len(positions.keys)
        self._game = positions.game
        self._keys = positions.keys
        self.data = Data(positions, device)
        held_back = positions.held_back()
        self.training = torch.from_numpy(np.flatnonzero(~held_back)).to(device)
        self.held_back = torch.from_numpy(np.flatnonzero(held_back)).to(device)
        self._batches = len(self.training) // settings.batch
        if self._batches == 0:
            raise ValueError(f"{len(self.training)} positions do not fill a batch")
        self._epoch = -1
        self._order = self.training
        torch.manual_seed(_seed(settings.seed))
        network = Network(Shape(settings.blocks, settings.channels))
        self.network = network.to(device).to(memory_format=torch.channels_last)
        # Does nothing without fp16.
        self._scaler = torch.amp.GradScaler(device.type, enabled=settings.fp16)
        # Steps whose gradients did not fit into fp16, so that the optimizer left out: the
        # weights, its averages and the weight decay stay as they were. They count as steps all
        # the same, as PyTorch has it: their batch is used up, the learning rate moves on, and the
        # running means of batch normalization have taken in their positions in the forward
        # pass. With a few in thousands, that is not worth doing them again.
        self.skipped = 0
        # Weight decay is for what multiplies, and not for normalization and biases.
        parameters = list(self.network.parameters())
        self._optimizer = torch.optim.AdamW(
            [
                {
                    "params": [p for p in parameters if p.dim() > 1],
                    "weight_decay": settings.weight_decay,
                },
                {"params": [p for p in parameters if p.dim() <= 1], "weight_decay": 0.0},
            ],
            fused=True,
        )

    def about(self) -> dict[str, Any]:
        """What a report says about a run, next to its measurements."""
        return {
            "settings": asdict(self.settings),
            "weights": sum(p.numel() for p in self.network.parameters()),
            "data": {
                "games": self._games,
                "training": len(self.training),
                "held_back": len(self.held_back),
                "sources": [{"games": games, **source} for source, games in self._sources[:20]],
                "digest": self._digest,
            },
        }

    def games(self, rows: Tensor) -> int:
        """How many games the positions at `rows` are from."""
        return len(np.unique(self._game[rows.cpu().numpy()]))

    def rows(self, step: int) -> Tensor:
        """Every position once in each epoch, in another order every time.

        From all games at once: the positions of one game are too much alike for one batch. What
        does not fill a batch at the end of an epoch is left out.
        """
        epoch, place = divmod(step, self._batches)
        if epoch != self._epoch:
            generator = torch.Generator().manual_seed(_seed(self.settings.seed, 0, epoch))
            order = torch.randperm(len(self.training), generator=generator)
            self._epoch, self._order = epoch, self.training[order.to(self.device)]
        size = self.settings.batch
        return self._order[place * size : (place + 1) * size]

    def _answers(self, batch: Batch) -> tuple[Tensor, Tensor]:
        half = torch.float16 if self.settings.fp16 else torch.bfloat16
        enabled = self.settings.bf16 or self.settings.fp16
        with torch.autocast(self.device.type, half, enabled=enabled):
            policy, value = self.network(batch.planes)
        return policy, value

    def train_step(self) -> Tensor:
        """What `means` gives, still on the device: to look at it would mean to wait for it."""
        # Before anything random. Dropout would follow from it as well.
        torch.manual_seed(_seed(self.settings.seed, 1, self.step))
        rows = self.rows(self.step)
        batch = self.data.batch(rows, torch.rand(len(rows), device=self.device) < 0.5)
        for group in self._optimizer.param_groups:
            group["lr"] = learning_rate(self.settings, self.step)
        self.network.train()
        found = means(losses(*self._answers(batch), batch), batch)
        self._optimizer.zero_grad(set_to_none=True)
        loss = found[0] + self.settings.value_weight * found[1]
        self._scaler.scale(loss).backward()  # type: ignore[no-untyped-call]
        # The scale only falls after a step that was left out. To read it, a graphics card has to
        # finish first, which costs a little. Only for fp16.
        before = self.scale
        self._scaler.step(self._optimizer)
        self._scaler.update()
        if self.settings.fp16 and self.scale < before:
            self.skipped += 1
        self.step += 1
        return found.detach()

    @property
    def scale(self) -> float:
        """What the loss is multiplied with before the backward pass: 1 without fp16."""
        return float(self._scaler.get_scale()) if self.settings.fp16 else 1.0

    @torch.no_grad()
    def _measured(self, rows: Tensor) -> Iterator[tuple[Tensor, Tensor]]:
        """For a part of the positions at a time: their value to learn, and for each position what
        `MEASURED` says. As it would play: with the averages for normalization."""
        self.network.eval()
        for part in torch.split(rows, self.settings.batch):
            batch = self.data.batch(part, torch.zeros(len(part), dtype=torch.bool).to(self.device))
            policy, value = self._answers(batch)
            found = losses(policy, value, batch)
            learned = batch.chances.sum(1) > 0
            right = legal_logits(policy, batch).argmax(1) == batch.chances.argmax(1)
            columns = (
                learned,
                found.policy,
                right & learned,
                batch.value.sum(1) > 0,
                found.value,
                batch.legal.sum(1).log() * learned,
            )
            yield batch.value, torch.stack([column.double() for column in columns])

    def measure(self, rows: Tensor) -> dict[str, float | None]:
        """How good the network is at this step.

        `policy` and `value` are losses. `uniform` is the policy loss of playing any legal move,
        and `guess` the value loss of always giving the same chances, those of all positions
        together. A network has to be better than these two to know anything. `best` is how often
        the network's first choice is the one to learn. None without any position to measure it
        with. What they mean exactly is in `terms.md`.
        """
        sums = torch.zeros(len(MEASURED) + 1, dtype=torch.float64, device=self.device)
        results = torch.zeros(3, dtype=torch.float64, device=self.device)
        for value, columns in self._measured(rows):
            sums += columns.sum(1)
            results += value.sum(0)
        moves, policy_sum, best, values, value_sum, uniform = sums.tolist()
        guess = -torch.xlogy(results, results / values).sum().item() if values else 0.0
        return {
            "policy": policy_sum / moves if moves else None,
            "uniform": uniform / moves if moves else None,
            "best": best / moves if moves else None,
            "value": value_sum / values if values else None,
            "guess": guess / values if values else None,
        }

    def by_game(self, rows: Tensor) -> dict[str, list[float]]:
        """The sums of `MEASURED` for each game, under its key.

        To compare two networks, whole games have to be the unit: the positions of one are too
        much alike to count as many. Two games with the same key only differ in the counter at the
        start, so they count as one.
        """
        columns = torch.cat([columns for _, columns in self._measured(rows)], 1).cpu().numpy()
        keys = self._keys[self._game[rows.cpu().numpy()]]
        games, which = np.unique(keys, return_inverse=True)
        sums = [np.bincount(which, column, len(games)) for column in columns[: len(MEASURED)]]
        return {
            f"{key:016x}": [round(float(x), 4) for x in row]
            for key, row in zip(games.tolist(), np.stack(sums, 1), strict=True)
        }

    def save(self, path: Path) -> None:
        """The one before stays next to it, in case something is wrong with this one."""
        state = {
            "format": CHECKPOINT,
            "encoding": ENCODING,
            "settings": asdict(self.settings),
            "data": self._digest,
            "environment": environment(self.device),
            "step": self.step,
            "network": self.network.state_dict(),
            "optimizer": self._optimizer.state_dict(),
            # Else a run that goes on would start again from the first scale.
            "scaler": self._scaler.state_dict(),
            "skipped": self.skipped,
        }
        if path.exists():
            # A copy, so that there is a checkpoint at every moment.
            with path.open("rb") as old:
                replace_file(
                    path.with_name(f"previous-{path.name}"),
                    lambda file: shutil.copyfileobj(old, file),
                )
        replace_file(path, lambda file: torch.save(state, file))

    def restore(self, path: Path) -> None:
        """Goes on from a checkpoint of the same run."""
        saved = torch.load(path, map_location=self.device, weights_only=True)
        for name, ours in (
            ("format", CHECKPOINT),
            ("encoding", ENCODING),
            ("settings", asdict(self.settings)),
            ("data", self._digest),
        ):
            if name == "settings":
                saved[name] = with_added(saved[name])
            if saved[name] != ours:
                raise ValueError(f"{path} is from another run: {name} {saved[name]}, not {ours}")
        for name, now in environment(self.device).items():
            before = saved["environment"].get(name)
            if before != now:
                print(f"Not exactly as without the break: {name} was {before}, and is now {now}")
        self.network.load_state_dict(saved["network"])
        self._optimizer.load_state_dict(saved["optimizer"])
        # Checkpoints from before fp16 have neither.
        if "scaler" in saved:
            self._scaler.load_state_dict(saved["scaler"])
        self.skipped = saved.get("skipped", 0)
        self.step = saved["step"]


def make_repeatable() -> None:
    """The same numbers every time, on the same machine. Before anything is calculated."""
    # Needed for that by CUDA, and read when it starts.
    os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
    torch.use_deterministic_algorithms(True)
    torch.backends.cudnn.benchmark = False


def train(run: Run, folder: Path, every: int, sample: int, should_stop: Callable[[], bool]) -> bool:
    """To the last step, or until `should_stop`. Whether it got to the end.

    Saves, measures, and writes to `log.jsonl` and the report after `every` so many steps.
    `sample` is how many positions to measure with.
    """
    if every < 1 or sample < 1:
        raise ValueError("every and sample: at least 1")
    checkpoint, log, about = (folder / name for name in ("checkpoint.pt", "log.jsonl", "run.json"))
    lines, parts = [], []
    # Without what came after the checkpoint, which will be done again.
    if run.step > 0:
        if about.exists():
            before = json.loads(about.read_text("utf-8"))
            if before["measuring"]["sample"] != sample:
                # With others, the same network would get other numbers.
                size = before["measuring"]["sample"]
                raise ValueError(f"this run is measured with {size} positions")
            parts = [part for part in before["parts"] if part["from"] < run.step]
        else:
            print(f"{about} is gone: the report will not say how this run began")
        if log.exists():
            lines = log.read_text("utf-8").splitlines()
            lines = [line for line in lines if json.loads(line)["step"] <= run.step]
        else:
            print(f"{log} is gone: the report will only show what comes now")
    if run.step == run.settings.steps:
        # Without the two files, there is nothing to say about it. But it is done.
        if lines and parts:
            write_report(folder)
        return True

    # The same ones for every seed, so that runs with the same data can be compared on the way.
    choose = torch.Generator().manual_seed(_seed(0, 2))
    seen, unseen = (
        rows[torch.randperm(len(rows), generator=choose)[:sample].to(run.device)]
        for rows in (run.training, run.held_back)
    )
    parts.append(
        {
            "from": run.step,
            "every": every,
            "time": datetime.now(UTC).isoformat(timespec="seconds"),
            "commit": _commit(),
            "environment": environment(run.device),
        }
    )
    measuring = {
        "sample": sample,
        "seen_games": run.games(seen),
        "unseen_games": run.games(unseen),
    }
    what = {**run.about(), "measuring": measuring, "parts": parts}
    replace_text(about, json.dumps(what, indent=2) + "\n")

    def nothing() -> Tensor:
        return torch.zeros(4, dtype=torch.float64, device=run.device)

    total, steps, start = nothing(), 0, perf_counter()
    while run.step < run.settings.steps:
        policy_mean, value_mean, policies, values = run.train_step()
        # Sums again, so that every position counts the same as in `measure`.
        total += torch.stack([policy_mean * policies, value_mean * values, policies, values])
        steps += 1
        stop = should_stop()
        if not stop and run.step % every != 0 and run.step != run.settings.steps:
            continue
        policy_sum, value_sum, policy_count, value_count = total.tolist()
        if not math.isfinite(policy_sum + value_sum):
            raise ArithmeticError(f"the losses are no numbers any more, before step {run.step}")
        seconds = perf_counter() - start
        entry = {
            "step": run.step,
            "time": datetime.now(UTC).isoformat(timespec="seconds"),
            "seconds": round(seconds, 1),
            "learning_rate": learning_rate(run.settings, run.step - 1),
            "positions_per_second": round(steps * run.settings.batch / seconds),
            # While training, with the normalization of each batch. `seen` are positions of the
            # same games, but measured as in play: a large difference means that the averages
            # for normalization are off. And one between `seen` and `unseen`, that the network
            # learns the games by heart.
            "training": {
                "policy": policy_sum / policy_count if policy_count else None,
                "value": value_sum / value_count if value_count else None,
            },
            "seen": run.measure(seen),
            "unseen": run.measure(unseen),
        }
        if run.settings.fp16:
            # Since the start of the run.
            entry["fp16"] = {"scale": run.scale, "skipped": run.skipped}
        # All of it again, which is not much. And before the checkpoint: what the log has too much
        # is left out when the run goes on, but nothing could bring back what is missing.
        lines.append(json.dumps(entry, allow_nan=False))
        replace_text(log, "".join(f"{line}\n" for line in lines))
        run.save(checkpoint)
        write_report(folder)
        print(_describe(entry), flush=True)
        if stop:
            return run.step == run.settings.steps
        total, steps, start = nothing(), 0, perf_counter()
    return True


def _describe(entry: dict[str, Any]) -> str:
    training, seen, unseen = (
        {name: "-" if x is None else f"{x:.3f}" for name, x in entry[part].items()}
        for part in ("training", "seen", "unseen")
    )
    return (
        f"step {entry['step']}: {entry['positions_per_second']:,} positions/s; "
        f"policy {training['policy']}, seen {seen['policy']}, unseen {unseen['policy']} "
        f"(any move {unseen['uniform']}), best move {unseen['best']}; "
        f"value {training['value']}, seen {seen['value']}, unseen {unseen['value']}"
        + (f"; fp16: {entry['fp16']['skipped']} skipped" if "fp16" in entry else "")
    )


class _OneFormat(argparse.Action):
    """`--precision`, `--bf16` or `--fp16`, and only once: also `--precision 32 --precision bf16`
    or `--fp16 --fp16`, which the group alone lets through, would otherwise be decided by their
    order."""

    def __call__(
        self,
        parser: argparse.ArgumentParser,
        namespace: argparse.Namespace,
        values: Any,
        option_string: str | None = None,
    ) -> None:
        if getattr(namespace, "_format_given", False):
            parser.error("only one number format: --precision, --bf16 or --fp16, once")
        namespace._format_given = True
        namespace.precision = self.const if self.const is not None else values


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="for the checkpoint, the log and the network")
    parser.add_argument("data", type=Path, nargs="+", help="from `python -m xiangqi.dataset`")
    for field in fields(Settings):
        if field.name in PRECISIONS:
            continue
        name = f"--{field.name.replace('_', '-')}"
        if isinstance(field.default, bool):
            # A flag: with type=bool, `--x False` would be true.
            parser.add_argument(name, action="store_true")
        else:
            parser.add_argument(name, type=type(field.default), default=field.default)
    # Only one of them: two would otherwise be decided by the order they are in.
    formats = parser.add_mutually_exclusive_group()
    formats.add_argument(
        "--precision",
        action=_OneFormat,
        choices=("auto", *PRECISIONS),
        default="auto",
        help="what to calculate in. auto: 32 bits on a processor, bf16 on a graphics card that "
        "has it, fp16 on one that does not",
    )
    for short in ("bf16", "fp16"):
        formats.add_argument(
            f"--{short}",
            dest="precision",
            action=_OneFormat,
            nargs=0,
            const=short,
            help=f"--precision {short}",
        )
    parser.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    parser.add_argument("--every", type=int, default=200, help="steps between checkpoints")
    parser.add_argument("--sample", type=int, default=16384, help="positions to measure with")
    options = vars(parser.parse_args(arguments))
    options.pop("_format_given", None)
    folder: Path = options["folder"]
    device = torch.device(options["device"])
    precision = options["precision"]
    if precision == "auto":
        checkpoint = folder / "checkpoint.pt"
        # A run that goes on keeps what it began with, on whatever it goes on.
        if checkpoint.exists():
            saved = torch.load(checkpoint, map_location="cpu", weights_only=True)["settings"]
            precision = precision_of(saved)
        else:
            precision = choose_precision(device)
        print(
            f"calculates in {precision} bits" if precision == "32" else f"calculates in {precision}"
        )
    chosen = {
        name: options[name]
        for name in (field.name for field in fields(Settings))
        if name not in PRECISIONS
    }
    settings = Settings(**chosen, bf16=precision == "bf16", fp16=precision == "fp16")

    make_repeatable()
    folder.mkdir(parents=True, exist_ok=True)
    parts = [load(path) for path in options["data"]]
    positions = join(parts)
    print(summary(positions))
    twice = sum(len(part.keys) for part in parts) - len(positions.keys)
    if twice:
        print(f"left out {twice:,} games that were there already")
    run = Run(settings, positions, device)
    # On a graphics card, they are there now and no longer needed here.
    del positions, parts
    if (folder / "checkpoint.pt").exists():
        run.restore(folder / "checkpoint.pt")
        print(f"goes on after step {run.step}")

    stopped = False

    def stop(*_: object) -> None:
        nonlocal stopped
        stopped = True

    before = [signal.signal(number, stop) for number in (signal.SIGINT, signal.SIGTERM)]
    try:
        done = train(run, folder, options["every"], options["sample"], lambda: stopped)
    finally:
        for number, handler in zip((signal.SIGINT, signal.SIGTERM), before, strict=True):
            signal.signal(number, handler)
    if done:
        network = halve(to_onnx(run.network))
        replace_file(folder / "network.onnx", lambda file: file.write(network.SerializeToString()))
        unseen = {
            "measured": MEASURED,
            # Whose results these are. `results.py` takes no others.
            "data": run.about()["data"]["digest"],
            "network": sha256(folder / "network.onnx"),
            "games": run.by_game(run.held_back),
        }
        replace_text(folder / "unseen.json", json.dumps(unseen) + "\n")
        # Once more, now that there is something to compare with the baseline.
        if (folder / "log.jsonl").exists():
            write_report(folder)
    print("done" if done else f"stopped after step {run.step}")


if __name__ == "__main__":
    main()
