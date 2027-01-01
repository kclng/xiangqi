"""Trains a network: `python -m xiangqi.train runs/first data/games.npz --steps 2000`.

`runs/first/report.html` shows how it is going, also while it runs (`report.py`).

Ctrl+C saves and stops. The same command goes on from there, and on the same machine it ends
with exactly the same weights as a run that was never stopped. For that, nothing is random that
does not follow from the seed and the number of the step.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import platform
import shutil
import signal
import subprocess
from collections.abc import Callable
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
from .model import Network, Shape
from .report import write_report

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
    seed: int = 1


class Losses(NamedTuple):
    """For every position."""

    policy: Tensor
    value: Tensor


def losses(policy: Tensor, value: Tensor, batch: Batch) -> Losses:
    """Cross-entropies. 0 where the data has no move or no value to learn.

    In 32 bits, whatever the network calculated in.
    """
    # Only of legal moves. Not minus infinity for the others: that times a chance of 0 is not a
    # number.
    logits = policy.float().gather(1, batch.moves).masked_fill(~batch.legal, -1e9)
    return Losses(
        -(batch.chances * logits.log_softmax(1)).sum(1),
        -(batch.value * value.float().log_softmax(1)).sum(1),
    )


def learning_rate(settings: Settings, step: int) -> float:
    rise = min(1.0, (step + 1) / max(1, settings.warm_up))
    fall = (1 + math.cos(math.pi * step / settings.steps)) / 2
    return settings.learning_rate * rise * fall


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
    }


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
        self._sources = positions.sources
        self._games = len(positions.keys)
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
                "sources": self._sources,
                "digest": self._digest,
            },
            "environment": environment(self.device),
            "code": _commit(),
        }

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
        with torch.autocast(self.device.type, torch.bfloat16, enabled=self.settings.bf16):
            policy, value = self.network(batch.planes)
        return policy, value

    def train_step(self) -> Losses:
        """The mean losses, still on the device: to look at them would mean to wait for them."""
        # Before anything random. Dropout would follow from it as well.
        torch.manual_seed(_seed(self.settings.seed, 1, self.step))
        rows = self.rows(self.step)
        batch = self.data.batch(rows, torch.rand(len(rows), device=self.device) < 0.5)
        for group in self._optimizer.param_groups:
            group["lr"] = learning_rate(self.settings, self.step)
        self.network.train()
        found = losses(*self._answers(batch), batch)
        mean = Losses(found.policy.mean(), found.value.mean())
        self._optimizer.zero_grad(set_to_none=True)
        (mean.policy + self.settings.value_weight * mean.value).backward()  # type: ignore[no-untyped-call]
        self._optimizer.step()
        self.step += 1
        return Losses(mean.policy.detach(), mean.value.detach())

    @torch.no_grad()
    def measure(self, rows: Tensor) -> dict[str, float | None]:
        """How good the network is, as it would play: with the averages for normalization.

        `policy` and `value` are losses. `uniform` is the policy loss of playing any legal move,
        and `guess` the value loss of always giving the same chances, those of all positions
        together. A network has to be better than these two to know anything. `best` is how often
        the network's first choice is the one to learn. None without any position to measure it
        with.
        """
        self.network.eval()
        sums = torch.zeros(5, dtype=torch.float64, device=self.device)
        results = torch.zeros(3, dtype=torch.float64, device=self.device)
        for part in torch.split(rows, self.settings.batch):
            batch = self.data.batch(part, torch.zeros(len(part), dtype=torch.bool).to(self.device))
            policy, value = self._answers(batch)
            found = losses(policy, value, batch)
            logits = policy.float().gather(1, batch.moves).masked_fill(~batch.legal, -1e9)
            learned = batch.chances.sum(1) > 0
            right = logits.argmax(1) == batch.chances.argmax(1)
            sums += torch.stack(
                [
                    learned.sum(),
                    found.policy.sum(),
                    (batch.legal.sum(1).log() * learned).sum(),
                    (right & learned).sum(),
                    found.value.sum(),
                ]
            )
            results += batch.value.sum(0)
        moves, policy_sum, uniform, best, value_sum = sums.tolist()
        values = round(results.sum().item())
        guess = -torch.xlogy(results, results / values).sum().item() if values else 0.0
        return {
            "policy": policy_sum / moves if moves else None,
            "uniform": uniform / moves if moves else None,
            "best": best / moves if moves else None,
            "value": value_sum / values if values else None,
            "guess": guess / values if values else None,
        }

    def save(self, path: Path) -> None:
        unfinished = path.with_name(f"{path.name}.unfinished")
        torch.save(
            {
                "format": CHECKPOINT,
                "encoding": ENCODING,
                "settings": asdict(self.settings),
                "data": self._digest,
                "environment": environment(self.device),
                "step": self.step,
                "network": self.network.state_dict(),
                "optimizer": self._optimizer.state_dict(),
            },
            unfinished,
        )
        unfinished.replace(path)

    def restore(self, path: Path) -> None:
        """Goes on from a checkpoint of the same run."""
        saved = torch.load(path, map_location=self.device, weights_only=True)
        for name, ours in (
            ("format", CHECKPOINT),
            ("encoding", ENCODING),
            ("settings", asdict(self.settings)),
            ("data", self._digest),
        ):
            if saved[name] != ours:
                raise ValueError(f"{path} is from another run: {name} {saved[name]}, not {ours}")
        here = environment(self.device)
        if saved["environment"] != here:
            print(f"Not exactly as without the break: {saved['environment']}, now {here}")
        self.network.load_state_dict(saved["network"])
        self._optimizer.load_state_dict(saved["optimizer"])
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
    checkpoint, log = folder / "checkpoint.pt", folder / "log.jsonl"
    lines = log.read_text("utf-8").splitlines() if log.exists() else []
    # Without what came after the checkpoint, which will be done again.
    kept = [line for line in lines if json.loads(line)["step"] <= run.step]
    log.write_text("".join(f"{line}\n" for line in kept), "utf-8")

    (folder / "run.json").write_text(json.dumps(run.about(), indent=2) + "\n", "utf-8")

    choose = torch.Generator().manual_seed(_seed(run.settings.seed, 2))
    seen, unseen = (
        rows[torch.randperm(len(rows), generator=choose)[:sample].to(run.device)]
        for rows in (run.training, run.held_back)
    )
    total, steps, start = torch.zeros(2, device=run.device), 0, perf_counter()
    while run.step < run.settings.steps:
        total += torch.stack(run.train_step())
        steps += 1
        stop = should_stop()
        if not stop and run.step % every != 0 and run.step != run.settings.steps:
            continue
        policy, value = (total / steps).tolist()
        if not math.isfinite(policy + value):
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
            "training": {"policy": policy, "value": value},
            "seen": run.measure(seen),
            "unseen": run.measure(unseen),
        }
        with log.open("a", encoding="utf-8") as file:
            file.write(json.dumps(entry, allow_nan=False) + "\n")
        run.save(checkpoint)
        write_report([folder])
        print(_describe(entry), flush=True)
        if stop:
            return run.step == run.settings.steps
        total, steps, start = torch.zeros(2, device=run.device), 0, perf_counter()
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
    )


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="for the checkpoint, the log and the network")
    parser.add_argument("data", type=Path, nargs="+", help="from `python -m xiangqi.dataset`")
    for field in fields(Settings):
        name = f"--{field.name.replace('_', '-')}"
        if isinstance(field.default, bool):
            parser.add_argument(name, action="store_true")
        else:
            parser.add_argument(name, type=type(field.default), default=field.default)
    parser.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    parser.add_argument("--every", type=int, default=200, help="steps between checkpoints")
    parser.add_argument("--sample", type=int, default=4096, help="positions to measure with")
    options = vars(parser.parse_args(arguments))
    settings = Settings(**{field.name: options[field.name] for field in fields(Settings)})

    make_repeatable()
    folder: Path = options["folder"]
    folder.mkdir(parents=True, exist_ok=True)
    positions = join([load(path) for path in options["data"]])
    print(summary(positions))
    run = Run(settings, positions, torch.device(options["device"]))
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
        (folder / "network.onnx").write_bytes(network.SerializeToString())
    print("done" if done else f"stopped after step {run.step}")


if __name__ == "__main__":
    main()
