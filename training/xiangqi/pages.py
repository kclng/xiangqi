"""The parts of the pages: charts, tables, and the page around them."""

from __future__ import annotations

import json
import math
from collections.abc import Callable
from datetime import datetime
from html import escape
from pathlib import Path
from typing import NamedTuple

TERMS = Path(__file__).with_name("terms.md")


class Line(NamedTuple):
    name: str
    # Steps and values, without those that nobody measured.
    points: list[tuple[int, float]]
    # The same for the same thing in every chart. There are 8 in `report.css`.
    color: int
    # One of several like it: thin, and without a name.
    faint: bool = False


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


def decimals(value: float) -> str:
    return f"{value:.3f}"


def percent(value: float) -> str:
    return f"{value:.1%}"


def whole(value: float) -> str:
    return f"{value:,.0f}".replace("-", "−")


def signed(value: float, form: Callable[[float], str]) -> str:
    """A difference, always with a sign, but never -0."""
    if math.isinf(value):
        return "no end"
    text = form(abs(value))
    if not text.strip("0.%"):
        return text
    return f"{'+' if value > 0 else '−'}{text}"


def chart(
    title: str,
    note: str,
    lines: list[Line],
    form: Callable[[float], str] = decimals,
    limit: Limit | None = None,
) -> str:
    """One chart over the steps, or nothing without any measurement."""
    if not any(line.points for line in lines):
        return ""
    values = [value for line in lines for _, value in line.points]
    values += [limit.value] if limit else []
    # Losses are never near 0. The others are shares and amounts, which begin there.
    values += [] if form is decimals else [0.0]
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
        name = f"{tick:g}" if form is decimals else form(tick).replace(".0%", "%")
        parts += [across("grid", y(tick)), text(_LEFT - 6, y(tick) + 4, "end", name)]
    for tick in _ticks(0, steps[-1]):
        if tick <= steps[-1]:
            anchor = "end" if x(tick) > _RIGHT - 20 else "middle"
            parts.append(text(x(tick), _HEIGHT - 6, anchor, whole(tick)))
    shown = []
    for line in sorted(lines, key=lambda line: not line.faint):
        if line.faint:
            path = " ".join(f"{x(step)},{y(value)}" for step, value in line.points)
            parts.append(f'<polyline class="c{line.color} faint" points="{path}"/>')
            continue
        known = dict(line.points)
        shown.append(
            [line.name, f"c{line.color}", *(form(known[s]) if s in known else "–" for s in steps)]
        )
        if line.points:
            path = " ".join(f"{x(step)},{y(value)}" for step, value in line.points)
            end_step, end = line.points[-1]
            parts.append(f'<polyline class="c{line.color}" points="{path}"/>')
            parts.append(f'<circle class="c{line.color}" cx="{x(end_step)}" cy="{y(end)}" r="3"/>')
    if limit:
        shown.append([limit.name, "", *[form(limit.value)] * len(steps)])
        height = y(limit.value)
        # Its name above it, or below if there is no room.
        name_height = height - 5 if height > _TOP + 14 else height + 14
        parts.append(across("limit", height))
        parts.append(text(_RIGHT, name_height, "end", f"{limit.name} {form(limit.value)}"))

    # For `report.js`: what to show at which step.
    data = json.dumps({"steps": steps, "x": [x(step) for step in steps], "lines": shown})
    named = [line for line in lines if not line.faint]
    legend = "".join(f'<li><i class="c{line.color}"></i>{escape(line.name)}</li>' for line in named)
    return (
        f"<figure><figcaption><h3>{escape(title)}</h3><p>{escape(note)}</p></figcaption>"
        + (f'<ul class="legend">{legend}</ul>' if len(named) > 1 else "")
        + f'<div class="plot" data-chart="{escape(data)}">'
        f'<svg viewBox="0 0 {_WIDTH} {_HEIGHT}" role="img" aria-label="{escape(title)}, by step">'
        f"{''.join(parts)}"
        f'<line class="cross" y1="{_TOP}" y2="{_BOTTOM}"/></svg>'
        '<div class="tip" hidden></div></div></figure>'
    )


def or_dash(value: float | None, form: Callable[[float], str] = decimals) -> str:
    return "–" if value is None else form(value)


def table(head: list[str], rows: list[list[str]]) -> str:
    def cells(row: list[str], tag: str) -> str:
        return "".join(f"<{tag}>{escape(cell)}</{tag}>" for cell in row)

    body = "".join(f"<tr>{cells(row, 'td')}</tr>" for row in rows)
    top = f"<thead><tr>{cells(head, 'th')}</tr></thead>" if head else ""
    # Without a head, it is a list of facts: those break their lines instead of going on sideways.
    kind = "wide" if head else "facts"
    return f'<div class="{kind}"><table>{top}<tbody>{body}</tbody></table></div>'


def tile(label: str, value: str, note: str) -> str:
    return (
        f'<div class="tile"><span>{escape(label)}</span><b>{escape(value)}</b>'
        f"<small>{escape(note)}</small></div>"
    )


def duration(seconds: float) -> str:
    minutes = round(seconds / 60)
    if minutes < 1:
        return f"{seconds:.0f} s"
    if minutes < 120:
        return f"{minutes} min"
    return f"{minutes / 60:.1f} h" if minutes < 48 * 60 else f"{minutes / 60 / 24:.1f} days"


def terms() -> str:
    """`terms.md`, which only has headings and paragraphs."""
    shown = []
    for part in TERMS.read_text("utf-8").split("\n## ")[1:]:
        name, _, text = part.partition("\n")
        shown.append(f"<dt>{escape(name)}</dt><dd>{escape(text.strip())}</dd>")
    return f"<details><summary>What the words mean</summary><dl>{''.join(shown)}</dl></details>"


def whole_page(title: str, content: str, now: datetime) -> str:
    style, script = (
        Path(__file__).with_name(name).read_text("utf-8") for name in ("report.css", "report.js")
    )
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>{escape(title)}</title><style>{style}</style></head><body>"
        f"{content}{terms()}<footer>Made {now:%Y-%m-%d %H:%M} UTC.</footer>"
        f"<script>{script}</script></body></html>\n"
    )
