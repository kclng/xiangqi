"""Reading and writing FEN (contract §3)."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass

from .board import (
    ADVISOR,
    BLACK,
    ELEPHANT,
    EMPTY,
    FILES,
    GENERAL,
    LETTERS,
    MAX_HALFMOVE,
    RANKS,
    RED,
    SOLDIER,
    SQUARES,
    Position,
    color_of,
    general_attacked,
    in_palace,
    on_own_side,
    piece_type,
)

INITIAL_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"

_ALIASES = {"E": "B", "e": "b", "H": "N", "h": "n"}
# At the start of a game, by piece type.
_MOST = {GENERAL: 1, SOLDIER: 5}
_MOST_OTHERS = 2


class FenError(ValueError):
    """The text is not a position that this mode accepts."""


@dataclass(frozen=True)
class Parsed:
    position: Position
    # What was put right, by the kinds and in the order of contract §3.3.
    normalizations: tuple[str, ...]


def format_fen(position: Position) -> str:
    ranks = []
    for rank in reversed(range(RANKS)):
        row = position.board[rank * FILES : (rank + 1) * FILES]
        text = "".join(LETTERS[piece] for piece in row)
        ranks.append(re.sub(r"\.+", lambda empty: str(len(empty[0])), text))
    side = "w" if position.side == RED else "b"
    return f"{'/'.join(ranks)} {side} - - {position.halfmove} {position.fullmove}"


def parse_fen(text: str, permissive: bool = False) -> Parsed:
    """Raises FenError if the text is not accepted."""
    notes: list[str] = []
    line = text.strip(" \t\r\n")
    fields = re.split(r"[ \t]+", line)
    if " ".join(fields) != text:
        notes.append("whitespace")
    if len(fields) not in (1, 2, 6):
        raise FenError(f"{len(fields)} fields")

    board = _parse_board(fields[0], notes)
    side = _parse_side(fields[1] if len(fields) > 1 else None, notes)
    halfmove, fullmove = 0, 1
    if len(fields) == 6:
        if fields[2:4] != ["-", "-"]:
            raise FenError("fields 3 and 4 must be -")
        # No longer than they can be, since int() refuses very long numbers.
        if not re.fullmatch(r"0|[1-9][0-9]{0,2}", fields[4]) or int(fields[4]) > MAX_HALFMOVE:
            raise FenError("halfmove counter")
        if not re.fullmatch(r"[1-9][0-9]{0,5}", fields[5]):
            raise FenError("fullmove number")
        halfmove, fullmove = int(fields[4]), int(fields[5])
    else:
        notes.append("filled_counters")

    _check_playable(board, side)
    if not permissive:
        if notes:
            raise FenError(f"not canonical: {', '.join(notes)}")
        _check_realistic(board)
    return Parsed(Position(board, side, halfmove, fullmove), tuple(notes))


def _parse_board(text: str, notes: list[str]) -> tuple[int, ...]:
    ranks = text.split("/")
    if len(ranks) != RANKS:
        raise FenError(f"{len(ranks)} ranks")
    board = [EMPTY] * SQUARES
    for rank, row in zip(reversed(range(RANKS)), ranks, strict=True):
        file = 0
        for token in re.findall(r"[0-9]+|[^0-9]", row, re.DOTALL):
            if token[0] in "0123456789":
                if "0" in token:
                    raise FenError("digit 0")
                if len(token) > 1:
                    notes.append("merged_digits")
                file += sum(int(digit) for digit in token)
                continue
            letter = _ALIASES.get(token, token)
            if letter != token:
                notes.append("alias_piece")
            if letter == "." or letter not in LETTERS:
                raise FenError(f"piece {token!r}")
            if file < FILES:
                board[rank * FILES + file] = LETTERS.index(letter)
            file += 1
        if file != FILES:
            raise FenError(f"rank {rank} is {file} wide")
    return tuple(board)


def _parse_side(text: str | None, notes: list[str]) -> int:
    if text is None:
        notes.append("filled_side")
        return RED
    if text == "r":
        notes.append("alias_side")
        return RED
    if text not in ("w", "b"):
        raise FenError(f"side {text!r}")
    return RED if text == "w" else BLACK


def _check_playable(board: tuple[int, ...], side: int) -> None:
    for color in (RED, BLACK):
        if board.count(GENERAL + 8 * color) != 1:
            raise FenError("not exactly one general a side")
    for square, piece in enumerate(board):
        if piece == EMPTY:
            continue
        kind, color = piece_type(piece), color_of(piece)
        file, rank = square % FILES, square // FILES
        # Counted from the back rank of its own side.
        rank = rank if color == RED else RANKS - 1 - rank
        if kind == GENERAL and not in_palace(square, color):
            raise FenError("general outside its palace")
        # The middle and the corners of the palace.
        if kind == ADVISOR and not (in_palace(square, color) and (file + rank) % 2 == 1):
            raise FenError("advisor off its points")
        # Every second point of every second rank on its own side.
        if kind == ELEPHANT and not (
            on_own_side(square, color) and rank % 2 == 0 and file % 4 == (2 if rank % 4 == 0 else 0)
        ):
            raise FenError("elephant off its points")
    if general_attacked(board, 1 - side):
        raise FenError("the side not to move is in check")


def _check_realistic(board: tuple[int, ...]) -> None:
    for piece, count in Counter(piece for piece in board if piece != EMPTY).items():
        if count > _MOST.get(piece_type(piece), _MOST_OTHERS):
            raise FenError(f"{count} of piece {LETTERS[piece]}")
    for square, piece in enumerate(board):
        if piece == EMPTY or piece_type(piece) != SOLDIER or not on_own_side(square, piece >> 3):
            continue
        rank = square // FILES if color_of(piece) == RED else RANKS - 1 - square // FILES
        if rank < 3 or square % FILES % 2 == 1:
            raise FenError("soldier where none can be")


def initial_position() -> Position:
    return parse_fen(INITIAL_FEN).position
