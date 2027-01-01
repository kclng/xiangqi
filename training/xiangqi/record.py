"""Game records as JSON (contract §6)."""

from __future__ import annotations

import copy
import json
from typing import Any, NamedTuple

from .board import format_move, parse_move
from .fen import FenError, format_fen, parse_fen
from .game import (
    BLACK_WIN,
    DRAW,
    DRAWS,
    MAX_PLY_CAP,
    ONGOING,
    PLAYING,
    RED_WIN,
    RULESET,
    WINS,
    Game,
    GameStatus,
)

CONTRACT_VERSION = 1
# Nothing about games has changed since version 0, so its records are still read.
_READABLE = (0, CONTRACT_VERSION)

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


class GameRecord(NamedTuple):
    # Without a resignation or an agreed draw, which are not moves.
    game: Game
    status: GameStatus
    provenance: dict[str, Any]


def _integer(value: object) -> int | None:
    """300 and 300.0 are both 300, but true is not 1 (contract §6)."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    if isinstance(value, float) and not value.is_integer():
        return None
    return int(value)


def to_record(
    game: Game, provenance: dict[str, Any], status: GameStatus | None = None
) -> dict[str, Any]:
    """`status` is for a resignation or an agreed draw, which the rules do not know about.

    Raises ValueError for anything that could not be read again.
    """
    result, reason = _check_status(status or game.status, game.status)
    if not isinstance(provenance, dict):
        raise RecordError("provenance", "not an object")
    return {
        "contract_version": CONTRACT_VERSION,
        "ruleset": RULESET,
        "initial_fen": format_fen(game.positions[0]),
        "moves_iccs": [format_move(move) for move in game.moves],
        "ply_cap": game.ply_cap,
        "result": result,
        "reason": reason,
        # A copy, and only what JSON can hold.
        "provenance": json.loads(json.dumps(provenance, allow_nan=False)),
    }


def parse_record(text: str) -> GameRecord:
    def refuse(name: str) -> None:
        raise RecordError(None, f"{name} is not JSON")

    return read_record(json.loads(text, parse_constant=refuse))


def read_record(record: object) -> GameRecord:
    """Checks everything, by playing the game again. Raises RecordError."""
    if not isinstance(record, dict):
        raise RecordError(None, "not an object")
    for field in sorted(_FIELDS - record.keys()):
        raise RecordError(field, "missing")
    for field in sorted(record.keys() - _FIELDS, key=str):
        raise RecordError(str(field), "unknown field")
    if _integer(record["contract_version"]) not in _READABLE:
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

    status = _check_status((record["result"], record["reason"]), game.status)
    return GameRecord(game, status, copy.deepcopy(provenance))


def _check_status(claimed: tuple[Any, Any], played: GameStatus) -> GameStatus:
    """Whether a game can have ended like that, given how it stands after its moves."""
    result, reason = claimed
    if result not in (ONGOING, RED_WIN, BLACK_WIN, DRAW):
        raise RecordError("result", "unknown result")
    reasons = {ONGOING: (None,), DRAW: DRAWS}.get(result, WINS)
    if reason not in reasons:
        raise RecordError("result", f"{result} does not go with reason {reason!r}")
    status = GameStatus(result, reason)
    # Players can end a game only as long as the rules have not.
    if reason in ("resignation", "agreement") and played == PLAYING:
        return status
    if status != played:
        raise RecordError("result", f"playing the moves gives {played.result} {played.reason}")
    return status
