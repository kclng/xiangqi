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

    @property
    def learns_value(self) -> bool:
        return bool(self.settings["value_weight"])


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
    digest = hashlib.sha256(network.read_bytes()).hexdigest()
    return strength if strength["network"] == digest else None


def read_side(folders: list[Path], name: str | None = None) -> Side:
    runs, settings, data = [], [], []
    for folder in folders:
        about = read_json(folder / "run.json")
        if about is None:
            raise ResultError(f"{folder}: no run")
        unseen = read_json(folder / "unseen.json")
        seed = about["settings"].pop("seed")
        settings.append(about["settings"])
        data.append(about["data"])
        curve = [{"step": entry["step"], **entry["unseen"]} for entry in read_log(folder)]
        games = unseen["games"] if unseen else None
        runs.append(Result(seed, curve, games, read_strength(folder), about["parts"]))
    if any(other != settings[0] for other in settings):
        raise ResultError(f"{_names(folders)}: one side can only differ in the seed")
    if len({each["digest"] for each in data}) > 1:
        raise ResultError(f"{_names(folders)}: they had different data")
    if len({run.seed for run in runs}) < len(runs):
        raise ResultError(f"{_names(folders)}: the same seed twice says nothing new")
    return Side(name or _common_name(folders), settings[0], data[0], runs)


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
        "runs": [vars(run) for run in side.runs],
    }
    path = folder / f"{side.name}.json"
    if path.exists():
        raise ResultError(f"{path} is there already, and a baseline never changes")
    replace_text(path, json.dumps(content, separators=(",", ":"), allow_nan=False) + "\n")
    return path


def read_baseline(path: Path) -> Side:
    content = read_json(path)
    if content["format"] != FORMAT:
        raise ResultError(f"{path}: {content['format']}, not {FORMAT}")
    runs = [Result(**run) for run in content["runs"]]
    return Side(content["name"], content["settings"], content["data"], runs)


def baseline_for(digest: str, folder: Path = BASELINES) -> Side | None:
    """The one that was trained with the same data, if there is one."""
    sides = [read_baseline(path) for path in sorted(folder.glob("*.json"))]
    return next((side for side in reversed(sides) if side.data["digest"] == digest), None)


def source_text(source: dict[str, Any]) -> str:
    """Where games are from: whatever their records say about that."""
    said = (f"{name} {value}" for name, value in source.items() if name != "games")
    games = f"{source['games']:,} games: " if "games" in source else ""
    return games + (", ".join(said) or "nobody says from where")
