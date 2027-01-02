"""What came out of runs: read from their folders, or from a baseline in the repository."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .files import replace_text

BASELINES = Path(__file__).parents[1] / "baselines"
FORMAT = "baseline-v1"
# What `train.py` measures of every position, in this order: whether it has a move to learn, the
# policy loss, whether the first choice is that move, whether it has a value to learn, and the
# value loss.
MEASURED = ("moves", "policy", "best", "values", "value")


# Settings that came later, with the value that runs from before had.
ADDED = {"fp16": False}


def with_added(settings: dict[str, Any]) -> dict[str, Any]:
    return {**settings, **{name: x for name, x in ADDED.items() if name not in settings}}


def precision_of(settings: dict[str, Any]) -> str:
    """What a run calculated in: 32, bf16 or fp16 bits."""
    return "bf16" if settings.get("bf16") else "fp16" if settings.get("fp16") else "32"


class ResultError(ValueError):
    pass


@dataclass(frozen=True)
class Result:
    """A run. Its network need not be there any more."""

    seed: int
    # After every checkpoint: the step, and what was measured on the new games.
    curve: list[dict[str, Any]]
    # For every new game the sums that `train.py` measures. None before the end of the run.
    games: dict[str, list[float]] | None
    # As `evaluation/src/rate.ts` writes it. None if nobody rated the network.
    strength: dict[str, Any] | None
    # When and with what it was trained.
    parts: list[dict[str, Any]]


@dataclass(frozen=True)
class Side:
    """Runs that only differ in their seed."""

    name: str
    # Without the seed.
    settings: dict[str, Any]
    # `digest`, `sources` and how many games and positions.
    data: dict[str, Any]
    runs: list[Result]
    # On the way, they were measured with so many positions of the new games.
    sample: int
    # What a baseline says about itself.
    about: str = ""

    @property
    def learns_value(self) -> bool:
        return bool(self.settings["value_weight"])

    def compares_on_the_way(self, other: Side) -> bool:
        """Whether their curves come from the same positions. At the end, it is always all of the
        new games."""
        return (self.data["digest"], self.sample) == (other.data["digest"], other.sample)


def read_json(path: Path) -> Any:
    return json.loads(path.read_text("utf-8")) if path.exists() else None


def read_log(folder: Path) -> list[dict[str, Any]]:
    lines = (folder / "log.jsonl").read_text("utf-8").splitlines()
    if not lines:
        raise ResultError(f"{folder}: no checkpoint yet")
    return [json.loads(line) for line in lines]


def read_strength(folder: Path) -> dict[str, Any] | None:
    """Only if it is the rating of the network that is there now."""
    strength, network = read_json(folder / "strength.json"), folder / "network.onnx"
    if strength is None or not network.exists():
        return None
    return strength if strength["network"] == sha256(network) else None


def read_unseen(folder: Path, digest: str) -> dict[str, list[float]] | None:
    """Only if it is about the network that is there now, and these games."""
    unseen, network = read_json(folder / "unseen.json"), folder / "network.onnx"
    if unseen is None or not network.exists():
        return None
    ours = {"measured": list(MEASURED), "data": digest, "network": sha256(network)}
    if any(unseen.get(name) != x for name, x in ours.items()):
        return None
    games: dict[str, list[float]] = unseen["games"]
    return games


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sample_of(about: dict[str, Any]) -> int:
    """There may be fewer positions than `--sample` asks for."""
    return min(int(about["measuring"]["sample"]), int(about["data"]["held_back"]))


def read_side(folders: list[Path], name: str | None = None) -> Side:
    runs, settings, data, samples = [], [], [], set()
    for folder in folders:
        about = read_json(folder / "run.json")
        if about is None:
            raise ResultError(f"{folder}: no run")
        seed = about["settings"].pop("seed")
        settings.append(with_added(about["settings"]))
        data.append(about["data"])
        curve = [{"step": entry["step"], **entry["unseen"]} for entry in read_log(folder)]
        samples.add(sample_of(about))
        games = read_unseen(folder, about["data"]["digest"])
        runs.append(Result(seed, curve, games, read_strength(folder), about["parts"]))
    if any(other != settings[0] for other in settings):
        raise ResultError(f"{_names(folders)}: one side can only differ in the seed")
    if len({each["digest"] for each in data}) > 1:
        raise ResultError(f"{_names(folders)}: they had different data")
    if len(samples) > 1:
        raise ResultError(f"{_names(folders)}: measured with another --sample")
    if len({run.seed for run in runs}) < len(runs):
        raise ResultError(f"{_names(folders)}: the same seed twice says nothing new")
    return Side(name or _common_name(folders), settings[0], data[0], runs, samples.pop())


def _names(folders: list[Path]) -> str:
    return ", ".join(folder.resolve().name for folder in folders)


def _common_name(folders: list[Path]) -> str:
    """`first` for first-1 and first-2, if that is how they are called."""
    names = [folder.resolve().name for folder in folders]
    bases = {name.rpartition("-")[0] for name in names}
    if len(names) > 1 and len(bases) == 1 and "" not in bases:
        return bases.pop()
    return ", ".join(names)


def write_baseline(side: Side, about: str, folder: Path = BASELINES) -> Path:
    """Everything that a comparison needs, and how to train it again."""
    for run in side.runs:
        if run.games is None or run.strength is None:
            raise ResultError(f"{side.name}, seed {run.seed}: not finished, or without a rating")
    content = {
        "format": FORMAT,
        "name": side.name,
        "about": about,
        "settings": side.settings,
        "data": side.data,
        "sample": side.sample,
        "runs": [vars(run) for run in side.runs],
    }
    path = folder / f"{side.name}.json"
    if path.exists():
        raise ResultError(f"{path} is there already, and a baseline never changes")
    other = baseline_for(side.data["digest"], folder)
    if other:
        raise ResultError(f"{other.name} is the baseline for this data, and there can only be one")
    replace_text(path, json.dumps(content, separators=(",", ":"), allow_nan=False) + "\n")
    return path


def read_baseline(path: Path) -> Side:
    try:
        content = read_json(path)
        if content["format"] != FORMAT:
            raise ResultError(f"{path}: {content['format']}, not {FORMAT}")
        runs = [Result(**run) for run in content["runs"]]
        name, settings, data = (content[key] for key in ("name", "settings", "data"))
        settings = with_added(settings)
        side = Side(name, settings, data, runs, content["sample"], content["about"])
        if not isinstance(data["digest"], str):
            raise TypeError("the digest is no text")
        return side
    except (
        KeyError,
        TypeError,
        ValueError,
        AttributeError,
        IndexError,
        # A file that cannot be read, or JSON nested too deep.
        OSError,
        RecursionError,
    ) as error:
        # ResultError is a ValueError, and stays as it is.
        if isinstance(error, ResultError):
            raise
        raise ResultError(f"{path}: not a baseline ({type(error).__name__}: {error})") from error


def baseline_for(digest: str, folder: Path = BASELINES) -> Side | None:
    """The one that was trained with the same data, if there is one.

    A broken file for other data does not stop it from finding this one. If none fits and one is
    broken, that one might have been it: that is an error, and not "there is none".
    """
    broken = []
    try:
        paths = sorted(folder.glob("*.json"))
    except OSError as error:
        raise ResultError(f"{folder}: {error}") from error
    for path in paths:
        try:
            side = read_baseline(path)
        except ResultError as error:
            broken.append(str(error))
            continue
        if side.data["digest"] == digest:
            return side
    if broken:
        raise ResultError("; ".join(broken))
    return None


def source_text(source: dict[str, Any]) -> str:
    """Where games are from: whatever their records say about that."""
    said = (f"{name} {value}" for name, value in source.items() if name != "games")
    games = f"{source['games']:,} games: " if "games" in source else ""
    return games + (", ".join(said) or "nobody says from where")
