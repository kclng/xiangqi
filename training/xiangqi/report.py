"""A page about a training run, always in the same form: `python -m xiangqi.report runs/first`.

It is `report.html` in the folder of the run, one file without anything from the internet.
Training writes it again at every checkpoint. With several runs, `comparison.html` in the first
folder compares them: `python -m xiangqi.report runs/first runs/second`.
"""

from __future__ import annotations

import json
import math
import sys
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from html import escape
from pathlib import Path
from typing import Any, NamedTuple

# As many as there are colors in `report.css`.
MAX_RUNS = 8


@dataclass(frozen=True)
class RunLog:
    name: str
    about: dict[str, Any]
    # One for every checkpoint, in order.
    log: list[dict[str, Any]]

    @property
    def last(self) -> dict[str, Any]:
        return self.log[-1]

    def values(self, part: str, measure: str) -> list[float | None]:
        return [entry[part].get(measure) for entry in self.log]


def read_run(folder: Path) -> RunLog:
    about = json.loads((folder / "run.json").read_text("utf-8"))
    log = [json.loads(line) for line in (folder / "log.jsonl").read_text("utf-8").splitlines()]
    if not log:
        raise ValueError(f"{folder}: no checkpoint yet")
    return RunLog(folder.resolve().name, about, log)


class Finding(NamedTuple):
    good: bool
    text: str


def findings(run: RunLog) -> list[Finding]:
    """What to look at, by the same rules for every run. Problems come first.

    The limits are rules of thumb. They are in the text, to judge them as well.
    """
    found = []
    training, seen, unseen = (run.last[part] for part in ("training", "seen", "unseen"))
    for name, measure, simple, limit, known in (
        ("Moves", "policy", "uniform", 0.10, "playing any legal move"),
        ("Results", "value", "guess", 0.02, "always giving the same chances"),
    ):
        if unseen[measure] is None or seen[measure] is None:
            continue
        better = 1 - unseen[measure] / unseen[simple]
        learned = better > limit
        side = "lower" if better >= 0 else "higher"
        text = f"{name}: the loss is {abs(better):.1%} {side} than that of {known}. "
        text += "So it has learned something." if learned else f"Expected: over {limit:.0%} lower."
        found.append(Finding(learned, text))

        losses = zip(run.values("unseen", measure), run.log, strict=True)
        lowest, step = min((loss, entry["step"]) for loss, entry in losses if loss is not None)
        worse = unseen[measure] / lowest - 1
        if worse > 0.02:
            text = f"{name}: on new games, the loss is {worse:.0%} higher than at step {step:,}. "
            text += "It may be learning its games by heart."
        else:
            text = f"{name}: about as good on new games as it ever was."
        found.append(Finding(worse <= 0.02, text))

        gap = seen[measure] / training[measure] - 1
        if gap > 0.1:
            text = f"{name}: as in play, the loss is {gap:.0%} higher than in training, for the "
            text += "same games. Batch normalization may be off."
            found.append(Finding(False, text))
    return sorted(found)


def status(run: RunLog, now: datetime) -> str:
    step, steps = run.last["step"], run.about["settings"]["steps"]
    spent = sum(entry["seconds"] for entry in run.log)
    if step >= steps:
        return f"Finished: {steps:,} steps in {_duration(spent)} of training."
    quiet = (now - datetime.fromisoformat(run.last["time"])).total_seconds()
    text = f"Step {step:,} of {steps:,} ({step / steps:.0%}), after {_duration(spent)} of training."
    # Measuring takes time as well, which `seconds` leaves out.
    if quiet > 60 + 5 * run.last["seconds"]:
        return f"{text} Stopped, or nothing new for {_duration(quiet)}."
    return f"{text} About {_duration(spent / step * (steps - step))} to go."


def _duration(seconds: float) -> str:
    minutes = round(seconds / 60)
    if minutes < 1:
        return f"{seconds:.0f} s"
    if minutes < 120:
        return f"{minutes} min"
    return f"{minutes / 60:.1f} h" if minutes < 48 * 60 else f"{minutes / 60 / 24:.1f} days"


def as_text(run: RunLog, now: datetime) -> str:
    """The short form, for a message."""
    unseen = run.last["unseen"]
    lines = [f"{run.name}: {status(run, now)}"]
    if unseen["policy"] is not None:
        lines.append(
            f"On games it has not seen: best move {unseen['best']:.1%}, policy loss "
            f"{unseen['policy']:.3f} (any move {unseen['uniform']:.3f})"
        )
    if unseen["value"] is not None:
        lines[-1] += f", value loss {unseen['value']:.3f} (always the same {unseen['guess']:.3f})"
    lines += [f"{'ok  ' if finding.good else 'LOOK'} {finding.text}" for finding in findings(run)]
    return "\n".join(lines)


# The charts. ------------------------------------------------------------------------------------


class Line(NamedTuple):
    name: str
    # Steps and values, without those that nobody measured.
    points: list[tuple[int, float]]
    # The same for the same thing in every chart.
    color: int


class Limit(NamedTuple):
    """What the lines are compared with, and never changes."""

    name: str
    value: float


_WIDTH, _HEIGHT = 360, 210
_LEFT, _RIGHT, _TOP, _BOTTOM = 44, _WIDTH - 10, 10, _HEIGHT - 24


def _ticks(low: float, high: float) -> list[float]:
    """A few round numbers from below `low` to above `high`."""
    rough = (high - low) / 4 or 1.0
    size = 10 ** math.floor(math.log10(rough))
    step = next(size * factor for factor in (1, 2, 5, 10) if size * factor >= rough)
    first, last = math.floor(low / step), math.ceil(high / step)
    return [round(i * step, 10) for i in range(first, max(last, first + 1) + 1)]


def _decimals(value: float) -> str:
    return f"{value:.3f}"


def _percent(value: float) -> str:
    return f"{value:.1%}"


def _whole(value: float) -> str:
    return f"{value:,.0f}"


def _chart(
    title: str,
    note: str,
    lines: list[Line],
    form: Callable[[float], str] = _decimals,
    limit: Limit | None = None,
) -> str:
    """One chart over the steps, or nothing without any measurement."""
    if not any(line.points for line in lines):
        return ""
    values = [value for line in lines for _, value in line.points]
    values += [limit.value] if limit else []
    # Losses are never near 0. The others are shares and amounts, which begin there.
    values += [] if form is _decimals else [0.0]
    steps = sorted({step for line in lines for step, _ in line.points})
    ticks = _ticks(min(values), max(values))

    def x(step: float) -> float:
        return round(_LEFT + (_RIGHT - _LEFT) * step / steps[-1], 1)

    def y(value: float) -> float:
        return round(_BOTTOM - (_BOTTOM - _TOP) * (value - ticks[0]) / (ticks[-1] - ticks[0]), 1)

    def across(kind: str, height: float) -> str:
        return f'<line class="{kind}" x1="{_LEFT}" x2="{_RIGHT}" y1="{height}" y2="{height}"/>'

    def text(left: float, height: float, anchor: str, content: str) -> str:
        where = f'x="{left}" y="{height}" text-anchor="{anchor}"'
        return f"<text {where}>{escape(content)}</text>"

    parts = []
    for tick in ticks:
        name = f"{tick:g}" if form is _decimals else form(tick).replace(".0%", "%")
        parts += [across("grid", y(tick)), text(_LEFT - 6, y(tick) + 4, "end", name)]
    for tick in _ticks(0, steps[-1]):
        if tick <= steps[-1]:
            anchor = "end" if x(tick) > _RIGHT - 20 else "middle"
            parts.append(text(x(tick), _HEIGHT - 6, anchor, _whole(tick)))
    shown = []
    for line in lines:
        known = dict(line.points)
        shown.append(
            [line.name, f"c{line.color}", *(form(known[s]) if s in known else "–" for s in steps)]
        )
        if line.points:
            path = " ".join(f"{x(step)},{y(value)}" for step, value in line.points)
            end_step, end = line.points[-1]
            parts.append(f'<polyline class="c{line.color}" points="{path}"/>')
            parts.append(f'<circle class="c{line.color}" cx="{x(end_step)}" cy="{y(end)}" r="4"/>')
    if limit:
        shown.append([limit.name, "", *[form(limit.value)] * len(steps)])
        height = y(limit.value)
        # Its name above it, or below if there is no room.
        name_height = height - 5 if height > _TOP + 14 else height + 14
        parts.append(across("limit", height))
        parts.append(text(_RIGHT, name_height, "end", f"{limit.name} {form(limit.value)}"))

    # For `report.js`: what to show at which step.
    data = json.dumps({"steps": steps, "x": [x(step) for step in steps], "lines": shown})
    legend = "".join(f'<li><i class="c{line.color}"></i>{escape(line.name)}</li>' for line in lines)
    return (
        f"<figure><figcaption><h3>{escape(title)}</h3><p>{escape(note)}</p></figcaption>"
        + (f'<ul class="legend">{legend}</ul>' if len(lines) > 1 else "")
        + f'<div class="plot" data-chart="{escape(data)}">'
        f'<svg viewBox="0 0 {_WIDTH} {_HEIGHT}" role="img" aria-label="{escape(title)}, by step">'
        f"{''.join(parts)}"
        f'<line class="cross" y1="{_TOP}" y2="{_BOTTOM}"/></svg>'
        '<div class="tip" hidden></div></div></figure>'
    )


def _points(run: RunLog, part: str, measure: str) -> list[tuple[int, float]]:
    values = zip(run.log, run.values(part, measure), strict=True)
    return [(entry["step"], value) for entry, value in values if value is not None]


# The pages. -------------------------------------------------------------------------------------


def _or_dash(value: float | None, form: Callable[[float], str] = _decimals) -> str:
    return "–" if value is None else form(value)


def _table(head: list[str], rows: list[list[str]]) -> str:
    def cells(row: list[str], tag: str) -> str:
        return "".join(f"<{tag}>{escape(cell)}</{tag}>" for cell in row)

    body = "".join(f"<tr>{cells(row, 'td')}</tr>" for row in rows)
    top = f"<thead><tr>{cells(head, 'th')}</tr></thead>" if head else ""
    return f'<div class="wide"><table>{top}<tbody>{body}</tbody></table></div>'


def _tile(label: str, value: str, note: str) -> str:
    return (
        f'<div class="tile"><span>{escape(label)}</span><b>{escape(value)}</b>'
        f"<small>{escape(note)}</small></div>"
    )


def _notes(found: list[Finding]) -> str:
    items = "".join(
        f'<li class="{"good" if good else "look"}"><b>{"✓ Fine" if good else "! Look"}</b> '
        f"{escape(text)}</li>"
        for good, text in found
    )
    return f'<ul class="notes">{items}</ul>' if found else ""


# In training, the network changes all the time and normalizes each batch by itself. The other
# two are measured as it would play.
_PARTS = (
    ("In training", "training"),
    ("Same games, as in play", "seen"),
    ("New games, as in play", "unseen"),
)


def _one(run: RunLog, now: datetime) -> str:
    unseen, first = run.last["unseen"], run.log[0]
    uniform, guess = unseen["uniform"], unseen["guess"]
    tiles = (
        _tile(
            "Finds the move",
            _or_dash(unseen["best"], _percent),
            f"{_or_dash(first['unseen']['best'], _percent)} at step {first['step']:,}",
        ),
        _tile("Policy loss", _or_dash(unseen["policy"]), f"any move: {_or_dash(uniform)}"),
        _tile("Value loss", _or_dash(unseen["value"]), f"always the same: {_or_dash(guess)}"),
        _tile("Speed", _whole(run.last["positions_per_second"]), "positions a second"),
    )

    def lines(measure: str) -> list[Line]:
        return [
            Line(name, _points(run, part, measure), color)
            for color, (name, part) in enumerate(_PARTS)
        ]

    charts = (
        _chart(
            "Policy loss",
            "How surprised it is by the moves that were played. Lower is better.",
            lines("policy"),
            limit=Limit("any move", uniform) if uniform else None,
        ),
        _chart(
            "Value loss",
            "How surprised it is by how the games ended. Lower is better.",
            lines("value"),
            limit=Limit("always the same", guess) if guess else None,
        ),
        _chart(
            "Finds the move",
            "How often its first choice is the move that was played. Higher is better.",
            lines("best")[1:],
            _percent,
        ),
        _chart(
            "Speed",
            "Positions a second, without measuring and saving.",
            [Line("Speed", [(e["step"], e["positions_per_second"]) for e in run.log], 0)],
            _whole,
        ),
    )
    head = ["Step", "Learning rate", "Policy: training", "same games", "new games"]
    head += ["Value: training", "same games", "new games", "Finds the move", "Positions/s"]
    rows = []
    for entry in reversed(run.log):
        row = [_whole(entry["step"]), f"{entry['learning_rate']:.2g}"]
        for measure in ("policy", "value"):
            row += [_or_dash(entry[part][measure]) for _, part in _PARTS]
        row += [_or_dash(entry["unseen"]["best"], _percent), _whole(entry["positions_per_second"])]
        rows.append(row)
    return (
        f"<h1>Training run: {escape(run.name)}</h1><p>{escape(status(run, now))}</p>"
        f'<h2>On games it has not seen</h2><section class="tiles">{"".join(tiles)}</section>'
        f"<h2>What to look at</h2>{_notes(findings(run))}"
        f'<h2>Progress</h2><section class="charts">{"".join(charts)}</section>'
        f"<details><summary>All measurements</summary>{_table(head, rows)}</details>"
        "<details><summary>Settings, data and machine</summary>"
        f"{_table([], _details(run))}</details>"
    )


def _details(run: RunLog) -> list[list[str]]:
    about, settings, data = run.about, run.about["settings"], run.about["data"]
    positions = f"{data['training']:,} to train with, {data['held_back']:,} held back"
    times = run.last["step"] * settings["batch"] / data["training"]
    return [
        ["Network", f"{settings['blocks']}x{settings['channels']}, {about['weights']:,} weights"],
        ["Positions", f"{positions}, of {data['games']:,} games"],
        ["Times through the data", f"{times:.1f}"],
        *(["Source", json.dumps(source)] for source in data["sources"][:10]),
        *([_title(name), str(value)] for name, value in settings.items()),
        *([_title(name), str(value)] for name, value in about["environment"].items()),
        ["Code", str(about["code"])],
        ["Data digest", data["digest"][:16]],
    ]


def _title(name: str) -> str:
    return name.replace("_", " ").capitalize()


def _several(runs: list[RunLog]) -> str:
    def chart(title: str, better: str, measure: str) -> str:
        lines = [Line(run.name, _points(run, "unseen", measure), i) for i, run in enumerate(runs)]
        note = f"On games they have not seen. {better} is better."
        return _chart(title, note, lines, _percent if measure == "best" else _decimals)

    charts = (
        chart("Policy loss", "Lower", "policy"),
        chart("Value loss", "Lower", "value"),
        chart("Finds the move", "Higher", "best"),
    )
    head = ["Run", "Step", "Policy loss", "Value loss", "Finds the move", "Training", "Positions/s"]
    rows = [
        [
            run.name,
            _whole(run.last["step"]),
            _or_dash(run.last["unseen"]["policy"]),
            _or_dash(run.last["unseen"]["value"]),
            _or_dash(run.last["unseen"]["best"], _percent),
            _duration(sum(entry["seconds"] for entry in run.log)),
            _whole(run.last["positions_per_second"]),
        ]
        for run in runs
    ]
    # Only what is not the same everywhere: that is what they compare.
    settings = [
        [_title(name), *(str(run.about["settings"].get(name, "–")) for run in runs)]
        for name in runs[0].about["settings"]
        if len({str(run.about["settings"].get(name)) for run in runs}) > 1
    ]
    warnings = []
    if len({run.about["data"]["digest"] for run in runs}) > 1:
        text = "They had different data, so their losses do not compare."
        warnings.append(Finding(False, text))
    if len({run.last["step"] for run in runs}) > 1:
        warnings.append(Finding(False, "They are not equally far."))
    different = _table(["Setting", *(run.name for run in runs)], settings)
    return (
        f"<h1>{len(runs)} training runs</h1>{_notes(warnings)}{_table(head, rows)}"
        f'<h2>Progress</h2><section class="charts">{"".join(charts)}</section>'
        f"<h2>What is different</h2>{different if settings else '<p>No setting.</p>'}"
    )


def page(runs: list[RunLog], now: datetime) -> str:
    if len(runs) > MAX_RUNS:
        raise ValueError(f"at most {MAX_RUNS} runs on one page")
    style, script = (
        Path(__file__).with_name(name).read_text("utf-8") for name in ("report.css", "report.js")
    )
    title = runs[0].name if len(runs) == 1 else f"{len(runs)} runs"
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>Training: {escape(title)}</title><style>{style}</style></head><body>"
        f"{_one(runs[0], now) if len(runs) == 1 else _several(runs)}"
        f"<footer>Made {now:%Y-%m-%d %H:%M} UTC by <code>python -m xiangqi.report</code>. "
        "A lower loss does not have to mean stronger play: that takes matches.</footer>"
        f"<script>{script}</script></body></html>\n"
    )


def write_report(folders: list[Path]) -> Path:
    path = folders[0] / ("report.html" if len(folders) == 1 else "comparison.html")
    path.write_text(page([read_run(folder) for folder in folders], datetime.now(UTC)), "utf-8")
    return path


def main() -> None:
    folders = [Path(name) for name in sys.argv[1:]]
    if not folders:
        raise SystemExit(__doc__)
    for folder in folders:
        print(as_text(read_run(folder), datetime.now(UTC)))
    print(write_report(folders))


if __name__ == "__main__":
    main()
