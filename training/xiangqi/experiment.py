"""What runs found, compared: an arm of an experiment, or a run, against a baseline.

An arm is runs that only differ in their seed. An experiment is arms against the same baseline,
with the same data, in a file in `training/experiments/` (its README says what is in one).
`report.py` makes the pages; here is only what they say.
"""

from __future__ import annotations

import json
import shlex
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np

from .dataset import join, load
from .pages import decimals, percent, whole
from .results import (
    Result,
    ResultError,
    Side,
    baseline_for,
    precision_of,
    read_json,
    read_side,
)
from .significance import (
    Difference,
    Floats,
    another_seed,
    between_networks,
    between_seeds,
    rating,
    wilcoxon,
)

REPOSITORY = Path(__file__).parents[2]
EXPERIMENTS = REPOSITORY / "training" / "experiments"


class Measure(NamedTuple):
    # As in `terms.md`.
    name: str
    higher_is_better: bool
    form: Callable[[float], str]


RATING = Measure("Rating", True, whole)
BEST = Measure("Finds the move", True, percent)
POLICY = Measure("Policy loss", False, decimals)
VALUE = Measure("Value loss", False, decimals)
# Against the spread of a side with at least 3 seeds, for up to 3; and 4 and more on each side.
SEEDS_FOR_ONE, SEEDS_FOR_BOTH = 3, 4


@dataclass(frozen=True)
class Comparison:
    """One measure of two sides. All differences are ours minus theirs."""

    measure: Measure
    ours: list[float]
    theirs: list[float]
    other_games: Difference
    # None if there are too few seeds to say anything.
    other_seeds: Difference | None
    p: float | None
    wilcoxon: float | None

    @property
    def is_better(self) -> bool:
        return (self.other_games.value > 0) == self.measure.higher_is_better

    @property
    def state(self) -> str:
        """The one place that decides: "unclear" with other games; with them clear, but "few
        seeds" for a test with other seeds, or "unclear with seeds"; or "clear"."""
        if not self.other_games.is_clear:
            return "unclear"
        if self.other_seeds is None:
            return "few seeds"
        return "clear" if self.other_seeds.is_clear else "unclear with seeds"

    def verdict(self) -> str:
        which = "better" if self.is_better else "worse"
        said = {
            "unclear": "No clear difference",
            "few seeds": f"{which.capitalize()}, but too few seeds",
            "unclear with seeds": f"{which.capitalize()}, but not clear with other seeds",
            # Only the main measure decides, and with several others one can look good by chance.
            "clear": f"Clearly {which}" if self.measure is RATING else which.capitalize(),
        }
        return said[self.state]


class Compared(NamedTuple):
    measures: list[Comparison]
    # Why something is missing.
    notes: list[str]


def compare(ours: Side, theirs: Side) -> Compared:
    measures: list[Comparison | None] = []
    notes = []
    sides = (ours, theirs)
    unrated = [side.name for side in sides if any(run.strength is None for run in side.runs)]
    benchmarks = {
        run.strength["fingerprint"] for side in sides for run in side.runs if run.strength
    }
    if unrated:
        notes.append(
            f"No rating yet for {' and '.join(unrated)}, and that is what decides. "
            "node evaluation/src/rate.ts makes it."
        )
    elif len(benchmarks) > 1:
        notes.append("Their ratings are from different benchmarks, so they do not compare.")
    else:
        measures.append(_ratings(ours, theirs))

    unfinished = [side.name for side in sides if any(run.games is None for run in side.runs)]
    if unfinished:
        notes.append(
            f"No losses at the end for {' and '.join(unfinished)}. Running the training command "
            "again adds them."
        )
    elif ours.data["digest"] != theirs.data["digest"]:
        notes.append("They had different data, so their losses do not compare. Only ratings do.")
    else:
        measures += [_on_new_games(BEST, 2, 0, ours, theirs)]
        measures += [_on_new_games(POLICY, 1, 0, ours, theirs)]
        if ours.learns_value and theirs.learns_value:
            measures += [_on_new_games(VALUE, 4, 3, ours, theirs)]
        else:
            notes.append("Value loss: not compared, as not both learn the value.")
    return Compared([each for each in measures if each is not None], notes)


def benchmarks(side: Side) -> set[str]:
    return {str(run.strength["fingerprint"]) for run in side.runs if run.strength}


def rating_problem(side: Side, baseline: Side) -> str | None:
    """Why the ratings of a side say nothing next to its baseline, in a few words, or None.

    Every value on an experiment's page is next to the baseline: with its ratings missing, or
    from several benchmarks, no rating has anything to be next to. For the baseline itself, the
    side is the baseline."""
    if any(run.strength is None for run in baseline.runs):
        return "not rated" if side is baseline else "baseline not rated"
    if len(benchmarks(baseline)) > 1:
        return "mixed benchmarks" if side is baseline else "baseline: mixed benchmarks"
    if any(run.strength is None for run in side.runs):
        return "not rated"
    if len(benchmarks(side)) > 1:
        return "mixed benchmarks"
    if benchmarks(side) != benchmarks(baseline):
        return "other benchmark"
    return None


def _seeds(ours: list[float], theirs: list[float]) -> tuple[Difference | None, float | None]:
    """With other seeds: the difference with its range, and p.

    With 4 and more on each side, a test that takes nothing for granted. With fewer, the mean of the
    smaller side against the spread of the other, which needs at least 3 seeds: this takes it that
    both sides' seeds vary as much. A range from 2 seeds alone would have no end worth showing.
    """
    if min(len(ours), len(theirs)) >= SEEDS_FOR_BOTH:
        return between_seeds(ours, theirs)
    few, many, sign = (ours, theirs, 1) if len(ours) <= len(theirs) else (theirs, ours, -1)
    if len(many) < SEEDS_FOR_ONE or len(set(many)) == 1:
        # Without any spread, the smallest difference would look certain.
        return None, None
    value, low, high = another_seed(float(np.mean(few)), many, len(few))
    return (Difference(value, low, high) if sign > 0 else Difference(-value, -high, -low)), None


def _on_new_games(
    measure: Measure, what: int, count: int, ours: Side, theirs: Side
) -> Comparison | None:
    """`what` divided by `count`: two of the sums for each game."""
    names = sorted(ours.runs[0].games or {})
    if not names:
        return None
    sums = []
    for side in (ours, theirs):
        games = [run.games or {} for run in side.runs]
        if any(sorted(each) != names for each in games):
            raise ResultError("they were measured with different games")
        sums.append(np.array([[each[name] for name in names] for each in games]))
    # By run, game and sum.
    counts = sums[0][0, :, count]
    if counts.sum() == 0:
        return None
    means = [(side[:, :, what].sum(1) / counts.sum()).tolist() for side in sums]
    by_game = sums[0][:, :, what].mean(0) - sums[1][:, :, what].mean(0)

    def difference(times: Floats) -> Floats:
        with np.errstate(invalid="ignore"):
            return np.asarray((times @ by_game) / (times @ counts))

    a, b = means
    seeds, p = _seeds(a, b)
    one_each = len(ours.runs) == len(theirs.runs) == 1
    known = counts > 0
    return Comparison(
        measure,
        a,
        b,
        other_games=between_networks(difference, len(names)),
        other_seeds=seeds,
        p=p,
        wilcoxon=wilcoxon(by_game[known] / counts[known]) if one_each else None,
    )


def rating_of(run: Result) -> Callable[[Floats], Floats]:
    """Its rating, for each row that says how often to count each opening."""
    assert run.strength is not None
    bots = {each["bot"]: float(each["rating"]) for each in run.strength["against"]}
    scores = run.strength["scores"]

    def fit(times: Floats) -> Floats:
        games, points = [], []
        for bot in bots:
            openings = np.array([int(opening) for opening in scores[bot]])
            games.append(2 * times[:, openings].sum(1))
            points.append(times[:, openings] @ np.array([*scores[bot].values()], np.float64))
        return rating(np.array([*bots.values()]), np.stack(games, 1), np.stack(points, 1))

    return fit


def _openings(run: Result) -> set[int]:
    assert run.strength is not None
    return {int(opening) for scores in run.strength["scores"].values() for opening in scores}


def _ratings(ours: Side, theirs: Side) -> Comparison:
    openings = _openings(ours.runs[0])
    if any(_openings(run) != openings for side in (ours, theirs) for run in side.runs):
        raise ResultError("they were rated with different openings")
    fits = [[rating_of(run) for run in side.runs] for side in (ours, theirs)]

    def difference(times: Floats) -> Floats:
        mean = [np.mean([fit(times) for fit in side], axis=0) for side in fits]
        return np.asarray(mean[0] - mean[1])

    once = np.ones((1, len(openings)))
    a, b = ([float(fit(once)[0]) for fit in side] for side in fits)
    seeds, p = _seeds(a, b)
    return Comparison(
        RATING,
        a,
        b,
        other_games=between_networks(difference, len(openings)),
        other_seeds=seeds,
        p=p,
        wilcoxon=None,
    )


# Which of the sums for each game: the measure, and what it is divided by.
_SUMS = {"policy": (1, 0), "best": (2, 0), "value": (4, 3)}


def final(run: Result, measure: str) -> float | None:
    """At the end, on all of the new games, as comparisons have it. Before that is measured, what
    the last checkpoint had, on a sample of them."""
    if run.games:
        what, count = _SUMS[measure]
        sums = np.array(list(run.games.values()))
        total = float(sums[:, count].sum())
        return float(sums[:, what].sum()) / total if total else None
    value = run.curve[-1][measure] if run.curve else None
    return None if value is None else float(value)


def mean_curve(side: Side, measure: str) -> list[tuple[int, float]]:
    """At the steps that all seeds have."""
    runs = [{entry["step"]: entry[measure] for entry in run.curve} for run in side.runs]
    shared = set.intersection(*(set(run) for run in runs))
    values = {step: [run[step] for run in runs] for step in sorted(shared)}
    return [(s, sum(v) / len(v)) for s, v in values.items() if None not in v]


def different_settings(ours: Side, theirs: Side) -> list[list[str]]:
    names = [*ours.settings, *(name for name in theirs.settings if name not in ours.settings)]
    return [
        [title(name), str(ours.settings.get(name, "–")), str(theirs.settings.get(name, "–"))]
        for name in names
        if ours.settings.get(name) != theirs.settings.get(name)
    ]


def title(name: str) -> str:
    return name.replace("_", " ").capitalize()


def values_text(values: list[float], form: Callable[[float], str]) -> str:
    mean = form(sum(values) / len(values))
    if len(values) == 1:
        return mean
    return f"{mean} ({form(min(values))} to {form(max(values))})"


# Experiments. -----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Arm:
    side: Side
    # Where its runs are. None for a saved baseline, which has no folders.
    folders: list[Path] | None


# Each arm has a color of its own on the page, and there are no more that look different enough.
MOST_ARMS = 7
# Of experiment files. Another one is refused rather than read wrong.
EXPERIMENT_FORMAT = 1


@dataclass(frozen=True)
class Experiment:
    name: str
    question: str
    # Where the runs' data is, from the root of the repository, for the commands that train them
    # again. Several files are joined, as `xiangqi.train` does.
    data: list[str]
    baseline: Arm
    arms: list[Arm]
    # What the runs' folders are relative to.
    root: Path = REPOSITORY
    # Whether the data files are here, and were found to be the runs' data.
    data_checked: bool = False

    @property
    def all(self) -> list[Arm]:
        """The baseline first, then the arms in the order of the file: never by how good."""
        return [self.baseline, *self.arms]


_FIELDS = {"format", "name", "question", "data", "digest", "baseline", "arms"}


def _texts(value: Any) -> bool:
    return isinstance(value, list) and bool(value) and all(isinstance(x, str) for x in value)


def _check_fields(path: Path, content: Any) -> None:
    """So that a file that is wrong says where, and is never half read."""
    if not isinstance(content, dict) or set(content) != _FIELDS:
        raise ResultError(f"{path}: an experiment has {', '.join(sorted(_FIELDS))}")
    if content["format"] != EXPERIMENT_FORMAT:
        raise ResultError(f"{path}: format {content['format']!r}, not {EXPERIMENT_FORMAT}")
    for name in ("name", "question", "digest", "baseline"):
        if not isinstance(content[name], str) or not content[name]:
            raise ResultError(f"{path}: {name} is a text")
    if not _texts(content["data"]):
        raise ResultError(f"{path}: data is a list of files")
    arms = content["arms"]
    if not isinstance(arms, list) or not all(
        isinstance(arm, dict)
        and set(arm) == {"name", "runs"}
        and isinstance(arm["name"], str)
        and arm["name"]
        and _texts(arm["runs"])
        for arm in arms
    ):
        raise ResultError(f"{path}: arms are a list, each with a name and a list of runs")


def _data_digest(paths: list[Path]) -> str | None:
    """Of the data as training joins it, if all of it is here."""
    if not all(path.exists() for path in paths):
        return None
    try:
        return join([load(path) for path in paths]).digest()
    except Exception as error:
        # Whatever is wrong with a file that should be data, it is not this experiment's.
        raise ResultError(f"data {', '.join(map(str, paths))}: not readable ({error!r})") from error


def read_experiment(path: Path, root: Path = REPOSITORY) -> Experiment:
    """From its file. Run folders and data are from the root of the repository."""
    try:
        content = read_json(path)
    except (ValueError, OSError, RecursionError) as error:
        raise ResultError(f"{path}: not JSON that can be read ({error})") from error
    _check_fields(path, content)
    digest = content["digest"]
    found = _data_digest([root / name for name in content["data"]])
    if found is not None and found != digest:
        raise ResultError(f"{path}: its data files are not the data of its digest")
    arms, seen = [], set()
    for each in content["arms"]:
        folders = [root / name for name in each["runs"]]
        for folder in folders:
            if folder.resolve() in seen:
                raise ResultError(f"{path}: {folder.name} is in two arms, and counts only once")
            seen.add(folder.resolve())
        side = read_side(folders, each["name"])
        if side.data["digest"] != digest:
            raise ResultError(
                f"{side.name}: other data than the experiment's {digest[:12]}, "
                "and losses with other data do not compare"
            )
        arms.append(Arm(side, folders))
    names = [arm.side.name for arm in arms]
    if len(set(names)) < len(names):
        raise ResultError(f"{path}: arms need names, each its own")
    if content["baseline"] == "saved":
        saved = baseline_for(digest)
        if saved is None:
            raise ResultError(f"{path}: there is no saved baseline for this data")
        if saved.name in names:
            raise ResultError(f"{path}: an arm has the name of the saved baseline, {saved.name}")
        baseline = Arm(saved, None)
    elif content["baseline"] in names:
        baseline = arms.pop(names.index(content["baseline"]))
    else:
        raise ResultError(f'{path}: the baseline is an arm\'s name, or "saved"')
    if not arms:
        raise ResultError(f"{path}: nothing to compare with the baseline")
    if len(arms) > MOST_ARMS:
        raise ResultError(
            f"{path}: at most {MOST_ARMS} arms and the baseline, so that each has a color of its "
            "own. Make two experiments."
        )
    return Experiment(
        content["name"],
        content["question"],
        content["data"],
        baseline,
        arms,
        root,
        found is not None,
    )


def device_option(device: str) -> str:
    """For `--device`, from what a run's environment says: there, a card is named, as "Tesla T4"."""
    return device if device in ("cpu", "mps") else "cuda"


def train_command(folder: Path, data: list[str], root: Path = REPOSITORY) -> str:
    """How to train a run again, with every setting, from the root of the repository: from what
    the run itself says, so that it cannot differ from what was done.

    Into a new folder next to it: in its own, or in one that has a run, the command would only go
    on from that checkpoint. So the first name that is not taken yet, when the page was made.
    """
    about: dict[str, Any] = json.loads((folder / "run.json").read_text("utf-8"))
    again, number = folder.parent / f"{folder.name}-again", 1
    while again.exists():
        number += 1
        again = folder.parent / f"{folder.name}-again-{number}"
    words = ["python", "-m", "xiangqi.train", str(again.relative_to(root)), *data]
    settings = about["settings"]
    for name, value in settings.items():
        option = f"--{name.replace('_', '-')}"
        if name in ("bf16", "fp16"):
            continue
        if isinstance(value, bool):
            # A flag: `--x False` would be read as true.
            words += [option] if value else []
        else:
            words += [option, str(value)]
    # What it calculated in, and not `auto`, which can choose otherwise on another machine.
    words += ["--precision", precision_of(settings)]
    last = about["parts"][-1]
    words += ["--device", device_option(last["environment"]["device"])]
    words += ["--every", str(last.get("every") or about["measuring"]["every"])]
    words += ["--sample", str(about["measuring"]["sample"])]
    return shlex.join(words)


def devices(side: Side) -> list[str]:
    """What its runs were trained on, as their environments name it."""
    found = {
        str(part["environment"].get("device"))
        for run in side.runs
        for part in run.parts or []
        if "environment" in part
    }
    return sorted(found)


def code_versions(side: Side) -> set[str]:
    return {
        str(part["environment"]["code"])
        for run in side.runs
        for part in run.parts or []
        if "code" in part.get("environment", {})
    }
