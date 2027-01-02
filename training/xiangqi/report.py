"""A page about a training run, always in the same form: `python -m xiangqi.report runs/first`.

It is `report.html` in the folder of the run, one file without anything from the internet.
Training writes it again at every checkpoint. After `node evaluation/src/rate.ts`, run this once
more, and it has the rating as well. It compares the run with the baseline for the same data.
`compare.py` compares any other two.
"""

from __future__ import annotations

import math
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import IntEnum
from html import escape
from pathlib import Path
from typing import Any, NamedTuple

from .compare import as_text as comparison_text
from .compare import cards, compare, different_settings, mean_curve, title, verdict
from .files import replace_text
from .pages import (
    Limit,
    Line,
    chart,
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


def _with_baseline(run: RunLog, side: Side | None, baseline: Side | None) -> str:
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
    if any(each.games == side.runs[0].games for each in baseline.runs):
        return f"<p>It is one of the {len(baseline.runs)} runs of {escape(baseline.name)}.</p>"
    found = compare(side, baseline)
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


def page(run: RunLog, now: datetime, side: Side | None, baseline: Side | None) -> str:
    """`side` is the same run for the comparison, once it is finished."""
    curves = baseline if baseline and _as_side(run).compares_on_the_way(baseline) else None
    return whole_page(
        f"Training: {run.name}",
        f"<h1>Training run: {escape(run.name)}</h1><p>{escape(status(run, now))}</p>"
        f"{_tiles(run, curves)}"
        f"<h2>Compared with the baseline</h2>{_with_baseline(run, side, baseline)}"
        f"<h2>Checks</h2>{_checks(run)}"
        f"<h2>Progress</h2>{_charts(run, curves)}"
        f"<details><summary>Measured with</summary>{table([], _measured_with(run, baseline))}"
        "</details>"
        f"<details><summary>All measurements</summary>{_measurements(run)}</details>"
        f"<details><summary>Settings and machine</summary>{table([], _details(run))}</details>",
        now,
    )


def _sides(folder: Path, run: RunLog) -> tuple[Side | None, Side | None]:
    digest = run.about["data"]["digest"]
    finished = read_unseen(folder, digest) is not None
    return read_side([folder]) if finished else None, baseline_for(digest)


def write_report(folder: Path) -> Path:
    run = read_run(folder)
    path = folder / "report.html"
    replace_text(path, page(run, datetime.now(UTC), *_sides(folder, run)))
    return path


def main() -> None:
    folders = [Path(name) for name in sys.argv[1:]]
    if not folders:
        raise SystemExit(__doc__)
    for folder in folders:
        run = read_run(folder)
        print(as_text(run, datetime.now(UTC)))
        side, baseline = _sides(folder, run)
        if side and baseline:
            print(comparison_text(side, baseline))
        print(write_report(folder))


if __name__ == "__main__":
    main()
