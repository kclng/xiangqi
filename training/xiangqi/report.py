"""The pages about training, always in the same form, one file each without anything from the
internet:

    python -m xiangqi.report runs/first                                # one run
    python -m xiangqi.report training/experiments/formats.json         # an experiment
    python -m xiangqi.report runs/new-1 runs/new-2 --save-baseline "what it is"

A run's page is `report.html` in its folder. Training writes it again at every checkpoint. After
`node evaluation/src/rate.ts`, run this once more, and it has the rating as well. It compares the
run with the baseline for the same data: a run is an experiment with one arm of one seed.

An experiment's page is `runs/<name>.html`: all its arms against its baseline in one table, and
the details of each, one at a time. What is in an experiment's file is in `experiments/README.md`.
`--save-baseline` makes a baseline of runs that only differ in their seed.
"""

from __future__ import annotations

import argparse
import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import IntEnum
from html import escape
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np

from .experiment import (
    BEST,
    MOST_ARMS,
    POLICY,
    RATING,
    REPOSITORY,
    VALUE,
    Arm,
    Compared,
    Comparison,
    Experiment,
    code_versions,
    compare,
    devices,
    different_settings,
    final,
    mean_curve,
    rating_problem,
    read_experiment,
    title,
    train_command,
    values_text,
)
from .files import replace_text
from .pages import (
    Limit,
    Line,
    chart,
    decimals,
    duration,
    or_dash,
    percent,
    signed,
    table,
    tile,
    whole,
    whole_page,
)
from .results import (
    ResultError,
    Side,
    baseline_for,
    read_json,
    read_log,
    read_side,
    read_strength,
    read_unseen,
    sample_of,
    source_text,
    with_added,
    write_baseline,
)


@dataclass(frozen=True)
class RunLog:
    name: str
    about: dict[str, Any]
    # One for every checkpoint, in order.
    log: list[dict[str, Any]]
    # What `evaluation/src/rate.ts` found, if it was there.
    strength: dict[str, Any] | None = None

    @property
    def last(self) -> dict[str, Any]:
        return self.log[-1]

    @property
    def learns_value(self) -> bool:
        return bool(self.about["settings"]["value_weight"])

    def values(self, part: str, measure: str) -> list[float | None]:
        return [entry[part].get(measure) for entry in self.log]


def read_run(folder: Path) -> RunLog:
    about = read_json(folder / "run.json")
    return RunLog(folder.resolve().name, about, read_log(folder), read_strength(folder))


class Kind(IntEnum):
    """In the order in which a report has them."""

    LOOK = 0
    EARLY = 1
    FINE = 2


class Check(NamedTuple):
    kind: Kind
    what: str
    value: str
    # What is fine.
    limit: str
    # What it can mean, if it is not.
    hint: str = ""


def checks(run: RunLog) -> list[Check]:
    """What to look at, by the same rules for every run. Problems come first.

    The limits are rules of thumb, and shown, to judge them as well. In the first tenth of a run,
    a network cannot be expected to know anything yet. `terms.md` says what each one is.
    """
    found = []
    early = run.last["step"] < run.about["settings"]["steps"] / 10
    problem = Kind.EARLY if early else Kind.LOOK

    def check(what: str, value: float, limit: float, bad: Kind, hint: str) -> None:
        kind = bad if value > limit else Kind.FINE
        allowed = f"{'up to' if limit > 0 else 'below'} {share(limit)}"
        found.append(Check(kind, what, share(value), allowed, hint if kind is bad else ""))

    training, seen, unseen = (run.last[part] for part in ("training", "seen", "unseen"))
    for name, measure, simple, needed, guess in (
        ("Moves", "policy", "uniform", -0.10, "any move"),
        ("Results", "value", "guess", -0.02, "always the same"),
    ):
        if measure == "value" and not run.learns_value:
            continue
        if unseen[measure] is None or seen[measure] is None:
            found.append(Check(Kind.LOOK, name, "–", "", "nothing to measure it with"))
            continue
        if unseen[simple] == 0:
            found.append(Check(Kind.LOOK, name, "–", "", "only one answer is possible"))
            continue
        hint = "has only just begun" if early else "has hardly learned anything"
        value = unseen[measure] / unseen[simple] - 1
        check(f"{name}: loss against “{guess}”", value, needed, problem, hint)
        # Without a loss, there is nothing to divide by, and nothing left to learn there.
        gap = unseen[measure] / seen[measure] - 1 if seen[measure] > 0 else math.inf
        hint = "may learn its games by heart"
        check(f"{name}: new against training games", gap, 0.25, Kind.LOOK, hint)
        since, worse = _rise(run, measure)
        by_heart = gap > 0.1
        hint = "learns its games by heart" if by_heart else "training may be unstable"
        bad = Kind.LOOK if by_heart else problem
        what = f"{name}: rise since its best" + (f", step {since:,}" if worse > 0 else "")
        check(what, worse, 0.02, bad, hint)
        if training[measure] and seen[measure] / training[measure] > 1.1:
            gap = seen[measure] / training[measure] - 1
            hint = "batch normalization may be off"
            check(f"{name}: measured against while training", gap, 0.1, problem, hint)
    return sorted(found, key=lambda each: each.kind)


def share(value: float) -> str:
    """A difference, such as +16%."""
    return signed(value, "{:.0%}".format)


def _rise(run: RunLog, measure: str) -> tuple[int, float]:
    """Since when the loss on new games is higher than it was, and by how much.

    Of means over three checkpoints, once there are enough. The lowest of many single ones would be
    low by chance, and then every run would seem to get worse.
    """
    losses = zip(run.log, run.values("unseen", measure), strict=True)
    known = [(entry["step"], loss) for entry, loss in losses if loss is not None]
    width = min(3, max(1, len(known) // 2))
    means = [
        (sum(loss for _, loss in known[i - width : i]) / width, known[i - 1][0])
        for i in range(width, len(known) + 1)
    ]
    lowest, step = min(means)
    return step, means[-1][0] / lowest - 1 if lowest > 0 else 0.0


def epochs(run: RunLog, steps: int) -> float:
    return float(steps * run.about["settings"]["batch"] / run.about["data"]["training"])


def status(run: RunLog, now: datetime) -> str:
    step, steps = run.last["step"], run.about["settings"]["steps"]
    spent = sum(entry["seconds"] for entry in run.log)
    if step >= steps:
        return f"Finished: {steps:,} steps, {epochs(run, steps):.1f} epochs, {duration(spent)}."
    quiet = (now - datetime.fromisoformat(run.last["time"])).total_seconds()
    text = f"Step {step:,} of {steps:,} ({step / steps:.0%}), "
    text += f"epoch {epochs(run, step):.1f} of {epochs(run, steps):.1f}, {duration(spent)}."
    # Measuring takes time as well, which `seconds` leaves out.
    if quiet > 60 + 5 * run.last["seconds"]:
        return f"{text} Stopped, or nothing new for {duration(quiet)}."
    return f"{text} About {duration(spent / step * (steps - step))} to go."


def as_text(run: RunLog, now: datetime) -> str:
    """The short form, for a message."""
    marks = ("LOOK", "soon", "ok")
    lines = [f"{run.name}: {status(run, now)}", summary(run)]
    for kind, what, value, limit, hint in checks(run):
        allowed = f" (fine: {limit})" if limit else ""
        lines.append(f"{marks[kind]:4} {what}: {value}{allowed}{f', {hint}' if hint else ''}")
    return "\n".join(lines)


def summary(run: RunLog) -> str:
    """One or two sentences on how it is going, for a message."""
    unseen, strength = run.last["unseen"], run.strength
    parts = []
    if strength:
        low, high = (whole(strength[name]) for name in ("low", "high"))
        edge = (
            " It won or lost everything, so this is only a limit." if strength["atTheEdge"] else ""
        )
        rating = whole(strength["rating"])
        parts.append(f"It plays at a rating of {rating} (95%: {low} to {high}).{edge}")
    if unseen["best"] is not None:
        parts.append(f"In new games, it finds {unseen['best']:.0%} of the moves.")
    return " ".join(parts) or "Nothing to measure it with."


def _points(run: RunLog, part: str, measure: str) -> list[tuple[int, float]]:
    values = zip(run.log, run.values(part, measure), strict=True)
    return [(entry["step"], value) for entry, value in values if value is not None]


# The page. --------------------------------------------------------------------------------------


def _checks(run: RunLog) -> str:
    names = {Kind.LOOK: ("!", "Look"), Kind.EARLY: ("…", "Early"), Kind.FINE: ("✓", "Fine")}

    def mark(kind: Kind) -> str:
        sign, name = names[kind]
        return f'<b role="img" aria-label="{name}">{sign}</b>'

    rows = "".join(
        f'<tr class="{kind.name.lower()}"><td>{mark(kind)}</td>'
        f"<td>{escape(what)}{f'<small>{escape(hint)}</small>' if hint else ''}</td>"
        f"<td>{escape(value)}</td><td>{escape(limit)}</td></tr>"
        for kind, what, value, limit, hint in checks(run)
    )
    games = run.about["measuring"]["unseen_games"]
    chance = f"<p><small>Only {games} new games: it can be chance.</small></p>"
    return (
        '<div class="card checks"><table><thead><tr><th></th><th>Check</th><th>Now</th>'
        f"<th>Fine</th></tr></thead><tbody>{rows}</tbody></table>"
        f"{chance if games < 100 else ''}</div>"
    )


_PARTS = (("While training", "training"), ("Training games", "seen"), ("New games", "unseen"))


def _tiles(run: RunLog, baseline: Side | None) -> str:
    unseen, strength = run.last["unseen"], run.strength
    if strength:
        low, high = (whole(strength[name]) for name in ("low", "high"))
        note = "only a limit" if strength["atTheEdge"] else f"{low} to {high}"
        tiles = [tile("Rating", whole(strength["rating"]), note)]
    else:
        tiles = [tile("Rating", "–", "needs rate.ts")]
    at_first = f"{or_dash(run.log[0]['unseen']['best'], percent)} at step {run.log[0]['step']:,}"
    curve = mean_curve(baseline, "best") if baseline else []
    theirs = dict(curve).get(run.last["step"])
    note = at_first if theirs is None else f"baseline {percent(theirs)}"
    tiles.append(tile("Finds the move", or_dash(unseen["best"], percent), note))
    note = f"any move {or_dash(unseen['uniform'])}"
    tiles.append(tile("Policy loss", or_dash(unseen["policy"]), note))
    if run.learns_value:
        note = f"always the same {or_dash(unseen['guess'])}"
        tiles.append(tile("Value loss", or_dash(unseen["value"]), note))
    return f'<section class="tiles">{"".join(tiles)}</section>'


def _is_part_of(side: Side, baseline: Side) -> bool:
    return any(each.games == side.runs[0].games for each in baseline.runs)


def _with_baseline(
    run: RunLog,
    side: Side | None,
    baseline: Side | None,
    problem: str | None = None,
    found: Compared | None = None,
) -> str:
    if problem:
        return f"<p>{escape(problem)}</p>"
    if baseline is None:
        text = "There is no baseline for this data, and losses with other data do not compare."
        return f"<p>{text}</p>"
    settings = different_settings(side or _as_side(run), baseline)
    different = (
        table(["Setting", run.name, baseline.name], settings)
        if settings
        else "<p>It has the same settings.</p>"
    )
    if side is None:
        return f"{_on_the_way(run, baseline)}{different}"
    if _is_part_of(side, baseline):
        return f"<p>It is one of the {len(baseline.runs)} runs of {escape(baseline.name)}.</p>"
    found = compare(side, baseline) if found is None else found
    text = escape(verdict(side, baseline, found))
    return f'<p class="verdict">{text}</p>{cards(side, baseline, found)}{different}'


def _as_side(run: RunLog) -> Side:
    settings = {name: x for name, x in with_added(run.about["settings"]).items() if name != "seed"}
    return Side(run.name, settings, run.about["data"], [], sample_of(run.about))


def _on_the_way(run: RunLog, baseline: Side) -> str:
    """Before the end of a run, there is only what was measured at the same step."""
    if not _as_side(run).compares_on_the_way(baseline):
        text = "The baseline was measured with another --sample. The comparison comes at the end."
        return f"<p>{text}</p>"
    step, ours = run.last["step"], run.last["unseen"]["policy"]
    theirs = [
        entry["policy"] for each in baseline.runs for entry in each.curve if entry["step"] == step
    ]
    if ours is None or len(theirs) < len(baseline.runs) or None in theirs:
        return "<p>The comparison comes at the end: the baseline has nothing at this step.</p>"
    low, high = min(theirs), max(theirs)
    place = "lower" if ours < low else "higher" if ours > high else "the same"
    return (
        f"<p>Policy loss at step {step:,}: {ours:.3f}, baseline {low:.3f} to {high:.3f} "
        f"({len(theirs)} seeds), so {place}. The full comparison comes at the end.</p>"
    )


def _charts(run: RunLog, baseline: Side | None) -> str:
    unseen = run.last["unseen"]

    def lines(measure: str) -> list[Line]:
        found = [
            Line(name, _points(run, part, measure), color)
            for color, (name, part) in enumerate(_PARTS)
            # The share of moves it finds is not measured while training.
            if measure != "best" or part != "training"
        ]
        if baseline and (measure != "value" or baseline.learns_value):
            last = run.about["settings"]["steps"]
            points = [(s, x) for s, x in mean_curve(baseline, measure) if s <= last]
            found.append(Line("Baseline, new games", points, 3))
        return found

    uniform, guess = unseen["uniform"], unseen["guess"]
    charts = [
        chart(
            "Policy loss",
            "Lower is better.",
            lines("policy"),
            limit=Limit("any move", uniform) if uniform else None,
        ),
        chart(
            "Finds the move",
            "Higher is better.",
            lines("best"),
            percent,
        ),
    ]
    if run.learns_value:
        charts.append(
            chart(
                "Value loss",
                "Lower is better.",
                lines("value"),
                limit=Limit("always the same", guess) if guess else None,
            )
        )
    return f'<section class="charts">{"".join(charts)}</section>'


def _measurements(run: RunLog) -> str:
    head = ["Step", "Learning rate", "Policy loss: while training", "training games", "new games"]
    if run.learns_value:
        head += ["Value loss: while training", "training games", "new games"]
    head += ["Finds the move", "Positions/s"]
    rows = []
    for entry in reversed(run.log):
        row = [whole(entry["step"]), f"{entry['learning_rate']:.2g}"]
        for measure in ("policy", "value") if run.learns_value else ("policy",):
            row += [or_dash(entry[part][measure]) for _, part in _PARTS]
        row += [or_dash(entry["unseen"]["best"], percent), whole(entry["positions_per_second"])]
        rows.append(row)
    return table(head, rows)


def _measured_with(run: RunLog, baseline: Side | None) -> list[list[str]]:
    data, measuring, strength = run.about["data"], run.about["measuring"], run.strength
    positions = f"{data['training']:,} to learn from, {data['held_back']:,} in new games"
    part = (
        f"{measuring['sample']:,} positions at most, from {measuring['unseen_games']:,} new games"
    )
    rows = [
        *(["Games", source_text(source)] for source in data["sources"][:10]),
        ["Positions", f"{positions}, of {data['games']:,} games"],
        ["Data digest", data["digest"]],
        ["On the way", f"{part} and {measuring['seen_games']:,} training games"],
    ]
    if strength:
        rows.append(
            ["Benchmark", f"{strength['benchmark']}, fingerprint {strength['fingerprint']}"]
        )
        rows += [
            [f"Against {each['bot']}", f"{each['score']:.1%} of {each['games']} games"]
            for each in strength["against"]
        ]
    return [*rows, ["Baseline", baseline.name if baseline else "–"]]


def _left_out(skipped: int, steps: int) -> str:
    """Steps whose gradients did not fit, of all: a large share means fp16 is not working."""
    return f"{skipped:,} of {steps:,} steps ({100 * skipped / max(steps, 1):.1f}%)"


def _details(run: RunLog) -> list[list[str]]:
    about, settings = run.about, run.about["settings"]
    parts = about["parts"]
    speed = f"{whole(run.last['positions_per_second'])} positions a second"
    return [
        ["Network", f"{settings['blocks']}x{settings['channels']}, {about['weights']:,} weights"],
        ["Epochs", f"{epochs(run, run.last['step']):.1f}"],
        ["Speed", f"{speed}, without measuring"],
        *(
            [["Left out in fp16", _left_out(run.last["fp16"]["skipped"], run.last["step"])]]
            if "fp16" in run.last
            else []
        ),
        *([title(name), str(value)] for name, value in settings.items()),
        *([title(name), str(value)] for name, value in parts[-1]["environment"].items()),
        # Before January 2027, it was next to the sample.
        ["Measured every", f"{parts[-1].get('every') or about['measuring']['every']:,} steps"],
        ["Commit", str(parts[-1]["commit"])],
        *(["Went on after step", f"{part['from']:,}, {part['time']}"] for part in parts[1:]),
    ]


def page(
    run: RunLog,
    now: datetime,
    side: Side | None,
    baseline: Side | None,
    problem: str | None = None,
    found: Compared | None = None,
) -> str:
    """`side` is the same run for the comparison, once it is finished. `problem`: why there is no
    baseline, when there should be one. `found`: the comparison, if it was made already."""
    curves = baseline if baseline and _as_side(run).compares_on_the_way(baseline) else None
    return whole_page(
        f"Training: {run.name}",
        f"<h1>Training run: {escape(run.name)}</h1><p>{escape(status(run, now))}</p>"
        f"{_tiles(run, curves)}"
        f"<h2>Compared with the baseline</h2>{_with_baseline(run, side, baseline, problem, found)}"
        f"<h2>Checks</h2>{_checks(run)}"
        f"<h2>Progress</h2>{_charts(run, curves)}"
        f"<details><summary>Measured with</summary>{table([], _measured_with(run, baseline))}"
        "</details>"
        f"<details><summary>All measurements</summary>{_measurements(run)}</details>"
        f"<details><summary>Settings and machine</summary>{table([], _details(run))}</details>",
        now,
    )


# What compares two sides. ----------------------------------------------------------------------


def verdict(ours: Side, theirs: Side, found: Compared) -> str:
    """One sentence, only from the main measure."""
    main = next((each for each in found.measures if each.measure is RATING), None)
    if main is None:
        return "Which one plays better is open."
    if main.state == "unclear":
        return f"{ours.name} and {theirs.name}: no clear difference."
    better, worse = (ours, theirs) if main.is_better else (theirs, ours)
    points = f"{abs(main.other_games.value):.0f} points"
    if main.state == "clear":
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


def cards(ours: Side, theirs: Side, found: Compared) -> str:
    shown = []
    for each in found.measures:
        measure = each.measure
        name = measure.name + (" (main measure)" if measure is RATING else "")
        difference = signed(each.other_games.value, measure.form)
        # Only the rating decides: losses say how, not whether.
        says = [each.verdict()] if measure is RATING else []
        says += [_p(each.p)] if each.p is not None else []
        says += [f"Wilcoxon {_p(each.wilcoxon)}"] if each.wilcoxon is not None else []
        shown.append(
            f'<div class="card measure"><h3>{escape(name)}<b>{difference}</b></h3>'
            f"<p>{values_text(each.ours, measure.form)} against "
            f"{values_text(each.theirs, measure.form)}</p>"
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


def side_lines(side: Side, measure: str, color: int) -> list[Line]:
    lines = [Line(side.name, mean_curve(side, measure), color)]
    if len(side.runs) > 1:
        for run in side.runs:
            points = [(e["step"], e[measure]) for e in run.curve if e[measure] is not None]
            lines.append(Line(side.name, points, color, faint=True))
    return lines


def comparison_text(ours: Side, theirs: Side, found: Compared | None = None) -> str:
    """The short form, for a message."""
    found = compare(ours, theirs) if found is None else found
    lines = [verdict(ours, theirs, found)]
    for each in found.measures:
        form = each.measure.form
        ranges = [
            f"{signed(x.low, form)} to {signed(x.high, form)} with other {what}"
            for x, what in ((each.other_games, "games"), (each.other_seeds, "seeds"))
            if x
        ]
        lines.append(
            f"{each.measure.name}: {values_text(each.ours, form)} against "
            f"{values_text(each.theirs, form)}, {signed(each.other_games.value, form)} "
            f"({'; '.join(ranges)})." + (f" {each.verdict()}." if each.measure is RATING else "")
        )
    return "\n".join([*lines, *found.notes])


def _sides(folder: Path, run: RunLog) -> tuple[Side | None, Side | None, str | None]:
    """The run for comparisons, once it is finished; its baseline; and why there is none, if one
    could not be read. A broken baseline must not stop a run, which writes its page at every
    checkpoint."""
    digest = run.about["data"]["digest"]
    finished = read_unseen(folder, digest) is not None
    try:
        baseline, problem = baseline_for(digest), None
    except (ResultError, OSError) as error:
        baseline, problem = None, f"The baselines could not be read: {error}"
    return read_side([folder]) if finished else None, baseline, problem


def _report(folder: Path) -> tuple[str, str | None]:
    """A run's page, and its comparison as text, if there is one: from one comparison."""
    run = read_run(folder)
    side, baseline, problem = _sides(folder, run)
    now = datetime.now(UTC)
    try:
        found = (
            compare(side, baseline)
            if side and baseline and not _is_part_of(side, baseline)
            else None
        )
        text = page(run, now, side, baseline, problem, found)
        said = comparison_text(side, baseline, found) if side and baseline and found else problem
    except Exception as error:
        # A baseline that was read, but does not fit: whatever it breaks, the run goes on.
        if baseline is None:
            raise
        said = f"The baseline {baseline.name} could not be compared with: {error!r}"
        text = page(run, now, side, None, said)
    return text, said


def write_report(folder: Path) -> Path:
    """At every checkpoint, too: nothing about the baseline stops a run."""
    text, _ = _report(folder)
    path = folder / "report.html"
    replace_text(path, text)
    return path


# An experiment. ---------------------------------------------------------------------------------

# A color for each arm, the same in the table, the charts and the details. Not c5, which looks
# too much like c2. The baseline is gray (c8), and dashed in charts.
_COLORS = (0, 1, 2, 3, 4, 6, 7)
_BASELINE = 8
assert len(_COLORS) == MOST_ARMS


def _anchors(experiment: Experiment) -> dict[str, str]:
    """For links: from each arm's name, and its own also when two names differ only in signs."""
    found: dict[str, str] = {}
    for arm in experiment.all:
        anchor = base = "arm-" + (re.sub(r"[^\w-]+", "-", arm.side.name).strip("-") or "x")
        number = 1
        while anchor in found.values():
            number += 1
            anchor = f"{base}-{number}"
        found[arm.side.name] = anchor
    return found


def _color(experiment: Experiment, arm: Arm) -> int:
    return _BASELINE if arm is experiment.baseline else _COLORS[experiment.arms.index(arm)]


def _runs(arm: Arm) -> list[RunLog]:
    """A saved baseline has only what comparisons need."""
    return [read_run(folder) for folder in arm.folders] if arm.folders else []


def _rating(found: Compared) -> Comparison | None:
    return next((each for each in found.measures if each.measure is RATING), None)


def _short(found: Compared, problem: str | None = None) -> str:
    """What the rating says, in a few words. `problem`: why it has none."""
    main = _rating(found)
    if main is None:
        return problem or "not rated"
    points = f"{signed(main.other_games.value, whole)} points"
    return {
        "unclear": "no clear difference",
        "few seeds": f"{points}, too few seeds",
        "unclear with seeds": f"{points}, not clear with other seeds",
        "clear": f"clearly {'better' if main.is_better else 'worse'}, {points}",
    }[main.state]


def headline(experiment: Experiment, found: dict[str, Compared]) -> str:
    baseline = experiment.baseline.side
    problems = {arm.side.name: rating_problem(arm.side, baseline) for arm in experiment.arms}
    said = "; ".join(f"{name}: {_short(each, problems[name])}" for name, each in found.items())
    return f"Against {experiment.baseline.side.name}: {said}."


def _cell(value: str, note: str = "", kind: str = "") -> str:
    small = f"<small>{escape(note)}</small>" if note else ""
    where = f' class="{kind}"' if kind else ""
    return f"<td{where}>{escape(value)}{small}</td>"


def _spread(values: list[float], form: Callable[[float], str]) -> str:
    if len(values) == 1:
        return "1 seed"
    return f"{form(min(values))} to {form(max(values))}"


def _mean(values: list[float]) -> float:
    return sum(values) / len(values)


def _final(side: Side, key: str) -> tuple[list[float], bool]:
    """What each seed had at the end, and whether that is on all new games, the same for every
    arm. An unfinished run only has the last checkpoint's sample."""
    found = [final(run, key) for run in side.runs]
    values = [] if None in found else [x for x in found if x is not None]
    return values, all(run.games for run in side.runs)


def _ratings_of(side: Side, found: Compared | None, theirs: bool = False) -> list[float]:
    """As a comparison has them, if there is one, so that the numbers are the same everywhere."""
    main = _rating(found) if found else None
    if main:
        return main.theirs if theirs else main.ours
    return [float(run.strength["rating"]) for run in side.runs if run.strength]


# In the table, where it is narrow: the headline and the details say it in full.
_WORDS = {"unclear": "unclear", "few seeds": "few seeds", "unclear with seeds": "unclear: seeds"}


def _row(
    experiment: Experiment,
    arm: Arm,
    found: Compared | None,
    logs: list[RunLog],
    any_: Compared | None,
    anchor: str,
) -> str:
    side, baseline = arm.side, experiment.baseline.side
    color = _color(experiment, arm)
    steps = side.settings["steps"]
    note = f"{len(side.runs)} seed{'s' if len(side.runs) > 1 else ''}"
    if steps != baseline.settings["steps"]:
        note += f", {steps:,} steps!"
    name = (
        f'<td><a href="#{anchor}"><i class="c{color}"></i>{escape(side.name)}</a>'
        f"<small>{escape(note)}</small></td>"
    )
    problem = rating_problem(side, baseline)
    if found is None:
        versus = _cell("baseline", "", "soft")
    elif (main := _rating(found)) is None:
        versus = _cell("–", problem or "not rated")
    else:
        games = main.other_games
        ranges = f"{signed(games.low, whole)} to {signed(games.high, whole)}"
        kind = ("better" if main.is_better else "worse") if main.state == "clear" else ""
        versus = _cell(signed(games.value, whole), f"{ranges}\n{kind or _WORDS[main.state]}", kind)
    ratings = _ratings_of(side, found or any_, theirs=found is None)
    if problem is None and len(ratings) == len(side.runs):
        rating_ = _cell(whole(_mean(ratings)), _spread(ratings, whole))
    else:
        rating_ = _cell("–", problem or "not rated")
    cells = [name, versus, rating_]
    for key, form in (("policy", decimals), ("best", percent)):
        values, on_all = _final(side, key)
        if not values:
            cells.append(_cell("–"))
            continue
        spread = _spread(values, form) + ("" if on_all else "\nunfinished: sample")
        cells.append(_cell(form(_mean(values)), spread))
    speeds = [float(log.last["positions_per_second"]) for log in logs]
    cells.append(_cell(whole(_mean(speeds))) if speeds else _cell("–"))
    return f'<tr data-arm="{anchor}">{"".join(cells)}</tr>'


def summary_table(experiment: Experiment, found: dict[str, Compared]) -> str:
    head = ["Arm", "vs baseline", "Rating", "Policy loss", "Finds move", "Pos./s"]
    anchors = _anchors(experiment)
    # For the baseline's ratings, as the first comparison that has them.
    rated = next((each for each in found.values() if _rating(each)), None)
    rows = [
        _row(experiment, arm, found.get(arm.side.name), _runs(arm), rated, anchors[arm.side.name])
        for arm in experiment.all
    ]
    top = "".join(f"<th>{escape(name)}</th>" for name in head)
    return (
        f'<div class="wide summary"><table><thead><tr>{top}</tr></thead>'
        f"<tbody>{''.join(rows)}</tbody></table></div>"
    )


def _could_be_clear(found: Compared) -> bool:
    main = _rating(found)
    return main is not None and main.other_seeds is not None


def chance_note(found: dict[str, Compared]) -> str:
    """How many arms can look clear by chance alone. Each that does not differ from the baseline
    is called clear at most 1 time in 20 (both ranges are 95%); with several, at most that many
    times more, whether or not the shared baseline ties them together."""
    count = sum(_could_be_clear(each) for each in found.values())
    if count == 0:
        return "No arm has the seeds to be called clear yet."
    if count == 1:
        return "An arm that does not differ can still be called clear, up to 1 time in 20."
    return (
        f"{count} arms can be called clear. If none differed, the chance that one of them is "
        f"called clear anyway is up to {count} in 20."
    )


def _about_table(experiment: Experiment, found: dict[str, Compared]) -> str:
    baseline = experiment.baseline.side
    rated = rating_problem(baseline, baseline) is None
    ratings = [float(run.strength["rating"]) for run in baseline.runs if run.strength and rated]
    spread = f", spread {whole(float(np.std(ratings, ddof=1)))}" if len(ratings) > 1 else ""
    seeds = f" Baseline seeds: {', '.join(whole(x) for x in ratings)}{spread}." if ratings else ""
    text = (
        "Means over seeds, lowest to highest seed below. Rating: the difference and its 95% range "
        "with other openings. Clear needs other seeds too: with 4 or more on both sides, a test of "
        "the two groups; with fewer, the mean of the side with fewer against the spread of the "
        "other, if it has 3 or more, taking it that both vary alike. unclear: seeds: clear with "
        "other openings, not with other seeds. Losses: on all new games. Pos./s: positions a "
        f"second in training.{seeds} {chance_note(found)}"
    )
    return f"<p><small>{escape(text)}</small></p>"


def _overview(experiment: Experiment) -> str:
    baseline = experiment.baseline.side
    shown = [arm for arm in experiment.arms if arm.side.compares_on_the_way(baseline)]
    lines = [Line(baseline.name, mean_curve(baseline, "policy"), _BASELINE)]
    lines += [
        Line(arm.side.name, mean_curve(arm.side, "policy"), _color(experiment, arm))
        for arm in shown
    ]
    note = "Means over the seeds, on new games. Lower is better."
    left_out = len(experiment.arms) - len(shown)
    if left_out:
        note += f" {left_out} measured with another --sample on the way, and left out."
    return chart("Policy loss", note, lines)


def _against(arm: Arm, found: Compared) -> str:
    rows = []
    for each in found.measures:
        form = each.measure.form
        seeds = each.other_seeds
        rows.append(
            [
                each.measure.name,
                signed(each.other_games.value, form),
                f"{signed(each.other_games.low, form)} to {signed(each.other_games.high, form)}",
                f"{signed(seeds.low, form)} to {signed(seeds.high, form)}" if seeds else "–",
                # Only the rating decides: losses say how, not whether.
                each.verdict() if each.measure is RATING else "",
            ]
        )
    head = ["", "Difference", "Other games", "Other seeds", ""]
    notes = "".join(f"<p><small>{escape(note)}</small></p>" for note in found.notes)
    return f"{table(head, rows)}{notes}" if rows else notes


def _seed_table(arm: Arm) -> str:
    rows = []
    for run in arm.side.runs:
        commit = run.parts[-1].get("commit") if run.parts else None
        rows.append(
            [
                str(run.seed),
                whole(run.strength["rating"]) if run.strength else "–",
                or_dash(final(run, "policy")),
                or_dash(final(run, "best"), percent),
                # Trained from a copy outside git, it has none.
                str(commit) if commit else "–",
            ]
        )
    return table(["Seed", "Rating", "Policy loss", "Finds the move", "Commit"], rows)


def _arm_charts(experiment: Experiment, arm: Arm) -> str:
    baseline = experiment.baseline.side
    color = _color(experiment, arm)
    charts = []
    for measure, key in ((POLICY, "policy"), (BEST, "best"), (VALUE, "value")):
        if key == "value" and not arm.side.learns_value:
            continue
        lines = side_lines(arm.side, key, color)
        if arm is not experiment.baseline and arm.side.compares_on_the_way(baseline):
            lines.append(Line(baseline.name, mean_curve(baseline, key), _BASELINE))
        better = "Higher" if measure.higher_is_better else "Lower"
        note = f"New games: each seed, and their mean. {better} is better."
        charts.append(chart(measure.name, note, lines, measure.form))
    return f'<section class="charts">{"".join(charts)}</section>'


def _machines(side: Side, baseline: Side) -> list[str]:
    """What else differs from the baseline, and could change numbers a little by itself."""
    said = []
    ours, theirs = devices(side), devices(baseline)
    if ours and theirs and ours != theirs:
        said.append(
            f"Trained on {', '.join(ours)}, the baseline on {', '.join(theirs)}: "
            "that alone can change numbers a little."
        )
    if (
        code_versions(side)
        and code_versions(baseline)
        and code_versions(side) != code_versions(baseline)
    ):
        said.append("Trained with other code than the baseline: the seeds' commits are below.")
    return said


def _commands(experiment: Experiment, arm: Arm) -> str:
    assert arm.folders
    lines = []
    for folder, run in zip(arm.folders, arm.side.runs, strict=True):
        commit = run.parts[-1].get("commit") if run.parts else None
        lines.append(f"# Seed {run.seed}" + (f", at commit {commit}" if commit else ""))
        lines.append(train_command(folder, experiment.data, experiment.root))
    checked = (
        ""
        if experiment.data_checked
        else "<p><small>The data files were not here, so they were not checked against the "
        "experiment's digest.</small></p>"
    )
    return (
        "<details><summary>How to train it again</summary>"
        "<p><small>From the root of the repository, into new folders.</small></p>"
        f'<div class="wide"><pre>{escape(chr(10).join(lines))}</pre></div>{checked}</details>'
    )


def _arm_details(
    experiment: Experiment, arm: Arm, found: Compared | None, first: bool, anchor: str
) -> str:
    side, baseline = arm.side, experiment.baseline.side
    color = _color(experiment, arm)
    parts = []
    if found is None:
        about = f" {side.about}" if side.about else ""
        parts.append(f"<p>The baseline.{escape(about)}</p>")
    else:
        differs = different_settings(side, baseline)
        said = "; ".join(f"{name} {ours} (baseline {theirs})" for name, ours, theirs in differs)
        parts.append(f"<p>{escape(said or 'The same settings as the baseline.')}</p>")
        parts += [f"<p><small>{escape(each)}</small></p>" for each in _machines(side, baseline)]
        parts.append(f"<h3>Against the baseline</h3>{_against(arm, found)}")
    parts.append(f"<h3>Seeds</h3>{_seed_table(arm)}")
    parts.append(_arm_charts(experiment, arm))
    if arm.folders:
        parts.append(_commands(experiment, arm))
        for log in _runs(arm):
            curves = baseline if arm is not experiment.baseline else None
            parts.append(
                f"<details><summary>Seed {log.about['settings']['seed']}: the whole run</summary>"
                f"<h3>Checks</h3>{_checks(log)}{_charts(log, curves)}"
                f"{table([], _details(log))}</details>"
            )
    opened = " open" if first else ""
    return (
        f'<details class="arm" id="{anchor}"{opened}>'
        f'<summary><i class="c{color}"></i>Details: {escape(side.name)}</summary>'
        f"{''.join(parts)}</details>"
    )


def compare_all(experiment: Experiment) -> dict[str, Compared]:
    """Every arm against the baseline. Once for both the page and the text: it takes a while."""
    baseline = experiment.baseline.side
    return {arm.side.name: compare(arm.side, baseline) for arm in experiment.arms}


def experiment_page(
    experiment: Experiment, now: datetime, found: dict[str, Compared] | None = None
) -> str:
    found = compare_all(experiment) if found is None else found
    anchors = _anchors(experiment)
    digest = experiment.baseline.side.data["digest"]
    details = "".join(
        _arm_details(
            experiment,
            arm,
            found.get(arm.side.name),
            arm is experiment.arms[0],
            anchors[arm.side.name],
        )
        for arm in experiment.all
    )
    return whole_page(
        f"Experiment: {experiment.name}",
        f"<h1>Experiment: {escape(experiment.name)}</h1>"
        f"<p>{escape(experiment.question)}</p>"
        f"<p><small>Data {escape(digest[:12])} · {len(experiment.arms)} arms and the baseline"
        "</small></p>"
        f'<p class="verdict">{escape(headline(experiment, found))}</p>'
        f"{summary_table(experiment, found)}{_about_table(experiment, found)}"
        f"<h2>All arms</h2>{_overview(experiment)}"
        "<h2>One arm</h2><p><small>Tap an arm's name in the table, or the heading of its details."
        f"</small></p>{details}",
        now,
    )


def experiment_text(experiment: Experiment, found: dict[str, Compared] | None = None) -> str:
    """The short form, for a message."""
    found = compare_all(experiment) if found is None else found
    baseline = experiment.baseline.side
    lines = [headline(experiment, found)]
    for arm in experiment.arms:
        said = comparison_text(arm.side, baseline, found[arm.side.name])
        lines += [f"{arm.side.name}:", said]
    return "\n".join([*lines, chance_note(found)])


def write_experiment(
    experiment: Experiment,
    folder: Path = REPOSITORY / "runs",
    found: dict[str, Compared] | None = None,
) -> Path:
    path = folder / f"{experiment.name}.html"
    replace_text(path, experiment_page(experiment, datetime.now(UTC), found))
    return path


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("what", type=Path, nargs="+", help="run folders, or experiment files")
    parser.add_argument("--save-baseline", metavar="ABOUT")
    options = parser.parse_args(arguments)
    try:
        if options.save_baseline:
            print(write_baseline(read_side(options.what), options.save_baseline))
            return
        for what in options.what:
            if what.suffix == ".json":
                experiment = read_experiment(what)
                found = compare_all(experiment)
                print(experiment_text(experiment, found))
                print(write_experiment(experiment, found=found))
                continue
            print(as_text(read_run(what), datetime.now(UTC)))
            text, said = _report(what)
            if said:
                print(said)
            replace_text(what / "report.html", text)
            print(what / "report.html")
    except ResultError as error:
        raise SystemExit(str(error)) from error


if __name__ == "__main__":
    main()
