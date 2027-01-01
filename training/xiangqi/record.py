"""Game records as JSON (contract §6)."""

from __future__ import annotations

import json
from typing import Any, NamedTuple

from .board import format_move, parse_move
from .fen import FenError, format_fen, parse_fen
from .game import BLACK_WIN, DRAW, DRAWS, ONGOING, PLAYING, RED_WIN, RULESET, WINS, Game, Status

CONTRACT_VERSION = 0
# 2^53 - 1, the largest integer that every common JSON reader holds exactly.
MAX_PLY_CAP = 9_007_199_254_740_991

_FIELDS = {
    "contract_version",
    "ruleset",
    "initial_fen",
    "moves_iccs",
    "ply_cap",
    "result",
    "reason",
    "provenance",
}


class RecordError(ValueError):
    def __init__(self, field: str | None, message: str):
        super().__init__(f"{field or 'record'}: {message}")
        # The one at fault, or None if the record is not an object.
        self.field = field


class Record(NamedTuple):
    # Without a resignation or an agreed draw, which are not moves.
    game: Game
    status: Status
    provenance: dict[str, Any]


def _integer(value: object) -> int | None:
    """300 and 300.0 are both 300, but true is not 1 (contract §6)."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    if isinstance(value, float) and not value.is_integer():
        return None
    return int(value)


def to_record(
    game: Game, provenance: dict[str, Any], status: Status | None = None
) -> dict[str, Any]:
    """`status` is for how the game ended if the rules did not end it."""
    result, reason = status or game.status
    return {
        "contract_version": CONTRACT_VERSION,
        "ruleset": RULESET,
        "initial_fen": format_fen(game.positions[0]),
        "moves_iccs": [format_move(move) for move in game.moves],
        "ply_cap": game.ply_cap,
        "result": result,
        "reason": reason,
        "provenance": provenance,
    }


def parse_record(text: str) -> Record:
    def refuse(name: str) -> None:
        raise RecordError(None, f"{name} is not JSON")

    return read_record(json.loads(text, parse_constant=refuse))


def read_record(record: object) -> Record:
    """Checks everything, by playing the game again. Raises RecordError."""
    if not isinstance(record, dict):
        raise RecordError(None, "not an object")
    for field in sorted(_FIELDS - record.keys()):
        raise RecordError(field, "missing")
    for field in sorted(record.keys() - _FIELDS, key=str):
        raise RecordError(str(field), "unknown field")
    if _integer(record["contract_version"]) != CONTRACT_VERSION:
        raise RecordError("contract_version", "unknown version")
    if record["ruleset"] != RULESET:
        raise RecordError("ruleset", "unknown ruleset")
    provenance = record["provenance"]
    if not isinstance(provenance, dict):
        raise RecordError("provenance", "not an object")

    ply_cap = None
    if record["ply_cap"] is not None:
        ply_cap = _integer(record["ply_cap"])
        if ply_cap is None or not 1 <= ply_cap <= MAX_PLY_CAP:
            raise RecordError("ply_cap", "not null or an integer of at least 1")

    fen = record["initial_fen"]
    if not isinstance(fen, str):
        raise RecordError("initial_fen", "not a text")
    try:
        parsed = parse_fen(fen, permissive=True)
    except FenError as error:
        raise RecordError("initial_fen", str(error)) from error
    if parsed.normalizations:
        raise RecordError("initial_fen", "not canonical")

    game = Game(parsed.position, ply_cap)
    moves = record["moves_iccs"]
    if not isinstance(moves, list):
        raise RecordError("moves_iccs", "not a list")
    for i, text in enumerate(moves):
        try:
            if not isinstance(text, str):
                raise ValueError("not a text")
            game.push(parse_move(text))
        except ValueError as error:
            raise RecordError("moves_iccs", f"move {i + 1}: {error}") from error

    return Record(game, _read_status(record, game.status), provenance)


def _read_status(record: dict[str, Any], played: Status) -> Status:
    result, reason = record["result"], record["reason"]
    if result not in (ONGOING, RED_WIN, BLACK_WIN, DRAW):
        raise RecordError("result", "unknown result")
    reasons = {ONGOING: (None,), DRAW: DRAWS}.get(result, WINS)
    if reason not in reasons:
        raise RecordError("result", f"{result} does not go with reason {reason!r}")
    status = Status(result, reason)
    # Players can end a game only as long as the rules have not.
    if reason in ("resignation", "agreement") and played == PLAYING:
        return status
    if status != played:
        raise RecordError("result", f"playing the moves gives {played.result} {played.reason}")
    return status
