"""Compares two networks, or two ways to train with several seeds each:

    python -m xiangqi.compare runs/new-1 runs/new-2 ... --with runs/old-1 runs/old-2 ...

Without `--with`, it compares with the baseline for the same data. `--with` also takes the file of a
baseline, such as `training/baselines/practice-baseline.json`, for runs with other data: then only
the ratings compare. Writes `comparison.html` into
the folder of the first run. All runs have to be finished, and rated with
`node evaluation/src/rate.ts`. `--save-baseline "what it is"` instead makes a baseline of them.
"""

from __future__ import annotations

import argparse
import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from html import escape
from pathlib import Path
from typing import NamedTuple

import numpy as np

from .files import replace_text
from .pages import Line, chart, decimals, percent, signed, table, whole, whole_page
from .results import (
    Result,
    ResultError,
    Side,
    baseline_for,
    read_baseline,
    read_side,
    write_baseline,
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


class Measure(NamedTuple):
    # As in `terms.md`.
    name: str
    higher_is_better: bool
    form: Callable[[float], str]


RATING = Measure("Rating", True, whole)
BEST = Measure("Finds the move", True, percent)
POLICY = Measure("Policy loss", False, decimals)
VALUE = Measure("Value loss", False, decimals)
# For one run against several, and for several against several.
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

    def verdict(self) -> str:
        which = "better" if self.is_better else "worse"
        if not self.other_games.is_clear:
            return "No clear difference"
        if self.other_seeds is None:
            return f"{which.capitalize()}, but too few seeds"
        if not self.other_seeds.is_clear:
            return f"{which.capitalize()}, but not clear with other seeds"
        # Only the main measure decides, and with several others one can look good by chance.
        return f"Clearly {which}" if self.measure is RATING else which.capitalize()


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


def _seeds(ours: list[float], theirs: list[float]) -> tuple[Difference | None, float | None]:
    """With other seeds: the difference with its range, and p."""
    if min(len(ours), len(theirs)) >= SEEDS_FOR_BOTH:
        return between_seeds(ours, theirs)
    if len(set(ours if len(ours) > len(theirs) else theirs)) == 1:
        # Without any spread, the smallest difference would look certain.
        return None, None
    if len(ours) == 1 and len(theirs) >= SEEDS_FOR_ONE:
        return another_seed(ours[0], theirs), None
    if len(theirs) == 1 and len(ours) >= SEEDS_FOR_ONE:
        value, low, high = another_seed(theirs[0], ours)
        return Difference(-value, -high, -low), None
    return None, None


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


# The page. --------------------------------------------------------------------------------------


def verdict(ours: Side, theirs: Side, found: Compared) -> str:
    """One sentence, only from the main measure."""
    main = next((each for each in found.measures if each.measure is RATING), None)
    if main is None:
        return "Which one plays better is open."
    if not main.other_games.is_clear:
        return f"{ours.name} and {theirs.name}: no clear difference."
    better, worse = (ours, theirs) if main.is_better else (theirs, ours)
    points = f"{abs(main.other_games.value):.0f} points"
    if main.other_seeds and main.other_seeds.is_clear:
        return f"{better.name} is clearly better than {worse.name}, by {points}."
    why = "another seed can change as much" if main.other_seeds else "there are too few seeds"
    return f"{better.name} leads by {points}. Not clear: {why}."


def _ranges(comparison: Comparison) -> str:
    """The two ranges, as numbers and as lines. Better is always to the right of 0."""
    rows = [("games", comparison.other_games)]
    if comparison.other_seeds:
        rows.append(("seeds", comparison.other_seeds))
    ends = [abs(x) for _, each in rows for x in each if math.isfinite(x)]
    largest = max(ends) * 1.1 or 1.0
    left, right = 180, 352
    middle = (left + right) / 2
    direction = 1 if comparison.measure.higher_is_better else -1

    def x(value: float) -> float:
        # Without an end, it goes on to the edge.
        part = max(-1, min(1, direction * value / largest))
        return round(middle + (right - left) / 2 * part, 1)

    form = comparison.measure.form
    height = 20 * len(rows)
    parts = [f'<line class="zero" x1="{middle}" x2="{middle}" y1="2" y2="{height - 2}"/>']
    for i, (name, each) in enumerate(rows):
        low, high = (signed(end, form) for end in (each.low, each.high))
        y = 10 + 20 * i
        parts += [
            f'<text x="0" y="{y + 4}">{name}</text>',
            f'<text x="48" y="{y + 4}">{low} to {high}</text>',
            f'<line class="range" x1="{x(each.low)}" x2="{x(each.high)}" y1="{y}" y2="{y}"/>',
            f'<circle class="at" cx="{x(each.value)}" cy="{y}" r="4"/>',
        ]
    label = escape(f"{comparison.measure.name}: the difference and its 95% ranges")
    return f'<svg viewBox="0 0 360 {height}" role="img" aria-label="{label}">{"".join(parts)}</svg>'


def _p(p: float) -> str:
    return f"p = {p:.3f}" if p >= 0.001 else "p < 0.001"


def _values(values: list[float], form: Callable[[float], str]) -> str:
    mean = form(sum(values) / len(values))
    if len(values) == 1:
        return mean
    return f"{mean} ({form(min(values))} to {form(max(values))})"


def cards(ours: Side, theirs: Side, found: Compared) -> str:
    shown = []
    for each in found.measures:
        measure = each.measure
        name = measure.name + (" (main measure)" if measure is RATING else "")
        difference = signed(each.other_games.value, measure.form)
        says = [each.verdict()]
        says += [_p(each.p)] if each.p is not None else []
        says += [f"Wilcoxon {_p(each.wilcoxon)}"] if each.wilcoxon is not None else []
        shown.append(
            f'<div class="card measure"><h3>{escape(name)}<b>{difference}</b></h3>'
            f"<p>{_values(each.ours, measure.form)} against "
            f"{_values(each.theirs, measure.form)}</p>"
            f"{_ranges(each)}<small>{escape(' · '.join(says))}</small></div>"
        )
    notes = "".join(f"<p><small>{escape(note)}</small></p>" for note in found.notes)
    several = max(len(ours.runs), len(theirs.runs)) > 1
    about = f"{ours.name} against {theirs.name}"
    about += ", averages (lowest to highest seed)" if several else ""
    about += ". Lines: 95% ranges with other games and seeds, right of 0 is better."
    said = "".join(
        f"<p><small>{escape(f'{side.name}: {side.about}')}</small></p>"
        for side in (ours, theirs)
        if side.about
    )
    return (
        f"<p><small>{escape(about)}</small></p>{said}"
        f'<section class="charts">{"".join(shown)}</section>{notes}'
    )


def mean_curve(side: Side, measure: str) -> list[tuple[int, float]]:
    """At the steps that all seeds have."""
    runs = [{entry["step"]: entry[measure] for entry in run.curve} for run in side.runs]
    shared = set.intersection(*(set(run) for run in runs))
    values = {step: [run[step] for run in runs] for step in sorted(shared)}
    return [(s, sum(v) / len(v)) for s, v in values.items() if None not in v]


def side_lines(side: Side, measure: str, color: int) -> list[Line]:
    lines = [Line(side.name, mean_curve(side, measure), color)]
    if len(side.runs) > 1:
        for run in side.runs:
            points = [(e["step"], e[measure]) for e in run.curve if e[measure] is not None]
            lines.append(Line(side.name, points, color, faint=True))
    return lines


def different_settings(ours: Side, theirs: Side) -> list[list[str]]:
    names = [*ours.settings, *(name for name in theirs.settings if name not in ours.settings)]
    return [
        [title(name), str(ours.settings.get(name, "–")), str(theirs.settings.get(name, "–"))]
        for name in names
        if ours.settings.get(name) != theirs.settings.get(name)
    ]


def title(name: str) -> str:
    return name.replace("_", " ").capitalize()


def page(ours: Side, theirs: Side, now: datetime) -> str:
    found = compare(ours, theirs)
    charts = []
    if ours.compares_on_the_way(theirs):
        for measure, key in ((BEST, "best"), (POLICY, "policy"), (VALUE, "value")):
            if measure is VALUE and not (ours.learns_value and theirs.learns_value):
                continue
            note = f"New games. {'Higher' if measure.higher_is_better else 'Lower'} is better."
            lines = [*side_lines(ours, key, 0), *side_lines(theirs, key, 1)]
            charts.append(chart(measure.name, note, lines, measure.form))
    settings = different_settings(ours, theirs)
    head = ["Setting", ours.name, theirs.name]
    seeds = [", ".join(str(run.seed) for run in side.runs) for side in (ours, theirs)]
    digests = [side.data["digest"][:12] for side in (ours, theirs)]
    marks = [
        sorted({run.strength["fingerprint"] for run in side.runs if run.strength})
        for side in (ours, theirs)
    ]
    settings += [
        ["Seeds", *seeds],
        ["Data", *digests],
        ["Benchmark", *(", ".join(each) or "–" for each in marks)],
    ]
    progress = f'<h2>Progress</h2><section class="charts">{"".join(charts)}</section>'
    return whole_page(
        f"{ours.name} and {theirs.name}",
        f"<h1>{escape(ours.name)} against {escape(theirs.name)}</h1>"
        f'<p class="verdict">{escape(verdict(ours, theirs, found))}</p>'
        f"{cards(ours, theirs, found)}{progress if charts else ''}"
        f"<h2>Differences</h2>{table(head, settings)}",
        now,
    )


def as_text(ours: Side, theirs: Side) -> str:
    """The short form, for a message."""
    found = compare(ours, theirs)
    lines = [verdict(ours, theirs, found)]
    for each in found.measures:
        form = each.measure.form
        ranges = [
            f"{signed(x.low, form)} to {signed(x.high, form)} with other {what}"
            for x, what in ((each.other_games, "games"), (each.other_seeds, "seeds"))
            if x
        ]
        lines.append(
            f"{each.measure.name}: {_values(each.ours, form)} against "
            f"{_values(each.theirs, form)}, {signed(each.other_games.value, form)} "
            f"({'; '.join(ranges)}). {each.verdict()}."
        )
    return "\n".join([*lines, *found.notes])


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("runs", type=Path, nargs="+")
    parser.add_argument("--with", type=Path, nargs="+", dest="others", default=[])
    parser.add_argument("--save-baseline", metavar="ABOUT")
    options = parser.parse_args(arguments)
    try:
        ours = read_side(options.runs)
        if options.save_baseline:
            print(write_baseline(ours, options.save_baseline))
            return
        if len(options.others) == 1 and options.others[0].suffix == ".json":
            # A baseline of other data: only the ratings then compare.
            theirs: Side | None = read_baseline(options.others[0])
        elif options.others:
            theirs = read_side(options.others)
        else:
            theirs = baseline_for(ours.data["digest"])
        if theirs is None:
            raise ResultError("there is no baseline for this data")
        path = options.runs[0] / "comparison.html"
        text = page(ours, theirs, datetime.now(UTC))
        print(as_text(ours, theirs))
    except ResultError as error:
        raise SystemExit(str(error)) from error
    replace_text(path, text)
    print(path)


if __name__ == "__main__":
    main()
