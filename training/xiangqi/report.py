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
    table,
    tile,
    whole,
    whole_page,
)
from .results import Side, baseline_for, read_json, read_log, read_side, read_strength, source_text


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


class Finding(NamedTuple):
    kind: Kind
    text: str


def findings(run: RunLog) -> list[Finding]:
    """What to look at, by the same rules for every run. Problems come first.

    The limits are rules of thumb. They are in the text, to judge them as well. In the first tenth
    of a run, a network cannot be expected to know anything yet.
    """
    found = []
    early = run.last["step"] < run.about["settings"]["steps"] / 10
    problem = Kind.EARLY if early else Kind.LOOK
    games = run.about["measuring"]["unseen_games"]
    chance = f" With only {games} new games, it can be chance." if games < 100 else ""
    training, seen, unseen = (run.last[part] for part in ("training", "seen", "unseen"))
    for name, measure, simple, limit, known in (
        ("Moves", "policy", "uniform", 0.10, "for choosing any move"),
        ("Results", "value", "guess", 0.02, "for always giving the same chances"),
    ):
        if measure == "value" and not run.learns_value:
            continue
        if unseen[measure] is None or seen[measure] is None:
            text = f"{name}: nothing to measure this with in the {'new' if seen[measure] else ''} "
            found.append(Finding(Kind.LOOK, f"{' '.join(text.split())} games."))
            continue
        if unseen[simple] == 0:
            text = (
                f"{name}: in the new games, only one answer is possible. So the loss says nothing."
            )
            found.append(Finding(Kind.LOOK, text))
            continue
        better = 1 - unseen[measure] / unseen[simple]
        text = f"Its loss on new games is {_more(-better)} {known}."
        if better > limit:
            found.append(Finding(Kind.FINE, f"{name}: it has learned something. {text}"))
        elif early:
            found.append(Finding(Kind.EARLY, f"{name}: it has only just begun. {text}"))
        else:
            text += f" Expected: over {limit:.0%} lower.{chance}"
            found.append(Finding(Kind.LOOK, f"{name}: it has hardly learned anything. {text}"))

        since, worse = _rise(run, measure)
        # Without a loss, there is nothing to divide by, and nothing left to learn there.
        gap = unseen[measure] / seen[measure] - 1 if seen[measure] > 0 else math.inf
        there = f"{_more(gap)} on training games"
        if worse <= 0.02 and gap <= 0.25:
            text = f"{name}: what it learned also holds for new games. The loss there is {there}, "
            found.append(Finding(Kind.FINE, f"{text}and not rising."))
        elif worse <= 0.02:
            text = f"{name}: it may begin to learn its games by heart. On new games the loss is "
            found.append(Finding(Kind.LOOK, f"{text}{there}, but not rising yet.{chance}"))
        elif gap > 0.1:
            text = f"{name}: it is learning its games by heart. On new games, the loss has risen "
            text += f"by {worse:.0%} since about step {since:,}, and is {there}.{chance}"
            found.append(Finding(Kind.LOOK, text))
        else:
            text = f"{name}: training may have become unstable. The loss has risen by {worse:.0%} "
            text += f"since about step {since:,}, and not only on new games.{chance}"
            found.append(Finding(problem, text))

        if training[measure] and seen[measure] / training[measure] > 1.1:
            gap = seen[measure] / training[measure] - 1
            text = f"{name}: batch normalization may be off. On training games, the loss is "
            text += f"{_more(gap)} while training."
            found.append(Finding(problem, text))
    return sorted(found)


def _more(share: float) -> str:
    if math.isinf(share):
        return "far higher than"
    if round(abs(share), 2) == 0:
        return "about the same as"
    if share >= 1:
        return f"{1 + share:.1f} times as high as"
    return f"{abs(share):.0%} {'higher' if share > 0 else 'lower'} than"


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


def status(run: RunLog, now: datetime) -> str:
    step, steps = run.last["step"], run.about["settings"]["steps"]
    spent = sum(entry["seconds"] for entry in run.log)
    if step >= steps:
        return f"Finished: {steps:,} steps in {duration(spent)} of training."
    quiet = (now - datetime.fromisoformat(run.last["time"])).total_seconds()
    text = f"Step {step:,} of {steps:,} ({step / steps:.0%}), after {duration(spent)} of training."
    # Measuring takes time as well, which `seconds` leaves out.
    if quiet > 60 + 5 * run.last["seconds"]:
        return f"{text} Stopped, or nothing new for {duration(quiet)}."
    return f"{text} About {duration(spent / step * (steps - step))} to go."


def as_text(run: RunLog, now: datetime) -> str:
    """The short form, for a message."""
    marks = ("LOOK", "soon", "ok")
    lines = [f"{run.name}: {status(run, now)}", summary(run)]
    lines += [f"{marks[kind]:4} {text}" for kind, text in findings(run)]
    return "\n".join(lines)


def summary(run: RunLog) -> str:
    """One or two sentences on how it is going."""
    unseen, strength = run.last["unseen"], run.strength
    parts = []
    if strength:
        low, high = (signed_rating(strength[name]) for name in ("low", "high"))
        edge = (
            " It won or lost everything, so this is only a limit." if strength["atTheEdge"] else ""
        )
        rating = signed_rating(strength["rating"])
        parts.append(f"It plays at a rating of {rating} (95%: {low} to {high}).{edge}")
    if unseen["best"] is not None:
        parts.append(f"In new games, it finds {unseen['best']:.0%} of the moves.")
    return " ".join(parts) or "Nothing to measure it with."


def signed_rating(value: float) -> str:
    return whole(value).replace("-", "−")


def _points(run: RunLog, part: str, measure: str) -> list[tuple[int, float]]:
    values = zip(run.log, run.values(part, measure), strict=True)
    return [(entry["step"], value) for entry, value in values if value is not None]


# The page. --------------------------------------------------------------------------------------


def _notes(found: list[Finding]) -> str:
    names = {Kind.LOOK: "! Look", Kind.EARLY: "… Early", Kind.FINE: "✓ Fine"}
    items = "".join(
        f'<li class="{kind.name.lower()}"><b>{names[kind]}</b> {escape(text)}</li>'
        for kind, text in found
    )
    return f'<ul class="notes">{items}</ul>' if found else ""


_PARTS = (("While training", "training"), ("Training games", "seen"), ("New games", "unseen"))


def _tiles(run: RunLog) -> str:
    unseen, first, strength = run.last["unseen"], run.log[0], run.strength
    tiles = []
    if strength:
        low, high = (signed_rating(strength[name]) for name in ("low", "high"))
        tiles.append(tile("Rating", signed_rating(strength["rating"]), f"95%: {low} to {high}"))
    else:
        tiles.append(tile("Rating", "–", "none yet: needs evaluation/src/rate.ts"))
    before = or_dash(first["unseen"]["best"], percent)
    note = f"{before} after step {first['step']:,}"
    tiles.append(tile("Finds the move", or_dash(unseen["best"], percent), note))
    note = f"any move: {or_dash(unseen['uniform'])}"
    tiles.append(tile("Policy loss", or_dash(unseen["policy"]), note))
    if run.learns_value:
        note = f"always the same: {or_dash(unseen['guess'])}"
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
    settings = {name: x for name, x in run.about["settings"].items() if name != "seed"}
    return Side(run.name, settings, run.about["data"], [])


def _on_the_way(run: RunLog, baseline: Side) -> str:
    """Before the end of a run, there is only what was measured at the same step."""
    step, ours = run.last["step"], run.last["unseen"]["policy"]
    theirs = [
        entry["policy"] for each in baseline.runs for entry in each.curve if entry["step"] == step
    ]
    if ours is None or len(theirs) < len(baseline.runs) or None in theirs:
        return "<p>The comparison comes at the end: the baseline has nothing at this step.</p>"
    low, high = min(theirs), max(theirs)
    place = "lower" if ours < low else "higher" if ours > high else "within that"
    return (
        f"<p>After step {step:,}, its policy loss is {ours:.3f}. That of the baseline's "
        f"{len(theirs)} seeds was {low:.3f} to {high:.3f} then, so it is {place}. "
        "The full comparison comes at the end.</p>"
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
            "How surprised it is by the moves that were played. Lower is better.",
            lines("policy"),
            limit=Limit("any move", uniform) if uniform else None,
        ),
        chart(
            "Finds the move",
            "How often its first choice is the move that was played. Higher is better.",
            lines("best"),
            percent,
        ),
    ]
    if run.learns_value:
        charts.append(
            chart(
                "Value loss",
                "How surprised it is by how the games ended. Lower is better.",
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


def _details(run: RunLog) -> list[list[str]]:
    about, settings, data = run.about, run.about["settings"], run.about["data"]
    parts = about["parts"]
    times = run.last["step"] * settings["batch"] / data["training"]
    speed = f"{whole(run.last['positions_per_second'])} positions a second"
    return [
        ["Network", f"{settings['blocks']}x{settings['channels']}, {about['weights']:,} weights"],
        ["Times through the data", f"{times:.1f}"],
        ["Speed", f"{speed}, without measuring"],
        *([title(name), str(value)] for name, value in settings.items()),
        *([title(name), str(value)] for name, value in parts[-1]["environment"].items()),
        # Before January 2027, it was next to the sample.
        ["Measured every", f"{parts[-1].get('every') or about['measuring']['every']:,} steps"],
        ["Commit", str(parts[-1]["commit"])],
        *(["Went on after step", f"{part['from']:,}, {part['time']}"] for part in parts[1:]),
    ]


def page(run: RunLog, now: datetime, side: Side | None, baseline: Side | None) -> str:
    """`side` is the same run for the comparison, once it is finished."""
    return whole_page(
        f"Training: {run.name}",
        f"<h1>Training run: {escape(run.name)}</h1><p>{escape(status(run, now))}</p>"
        f'<p class="verdict">{escape(summary(run))}</p>{_tiles(run)}'
        f"<h2>Compared with the baseline</h2>{_with_baseline(run, side, baseline)}"
        f"<h2>What to look at</h2>{_notes(findings(run))}"
        f"<h2>Progress</h2>{_charts(run, baseline)}"
        f"<h2>Measured with</h2>{table([], _measured_with(run, baseline))}"
        f"<details><summary>All measurements</summary>{_measurements(run)}</details>"
        f"<details><summary>Settings and machine</summary>{table([], _details(run))}</details>",
        now,
    )


def _sides(folder: Path, run: RunLog) -> tuple[Side | None, Side | None]:
    finished = (folder / "unseen.json").exists()
    return read_side([folder]) if finished else None, baseline_for(run.about["data"]["digest"])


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
