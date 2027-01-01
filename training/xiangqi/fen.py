"""Reading and writing FEN (contract §3)."""

from __future__ import annotations

import re
from collections import Counter
from typing import NamedTuple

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
    make_piece,
    own_rank,
    piece_type,
)

INITIAL_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"

_ALIASES = {"E": "B", "e": "b", "H": "N", "h": "n"}
# At the start of a game, by piece type.
_MOST = {GENERAL: 1, SOLDIER: 5}
_MOST_OTHERS = 2


class FenError(ValueError):
    """The text is not a position that this mode accepts."""


class Normalization(NamedTuple):
    """Something that permissive parsing put right (contract §3.3)."""

    # Part of the contract, as is the order.
    kind: str
    # For people, never to be compared.
    detail: str


class ParsedFen(NamedTuple):
    position: Position
    normalizations: tuple[Normalization, ...]


def format_fen(position: Position) -> str:
    ranks = []
    for rank in reversed(range(RANKS)):
        row = position.board[rank * FILES : (rank + 1) * FILES]
        text = "".join(LETTERS[piece] for piece in row)
        ranks.append(re.sub(r"\.+", lambda empty: str(len(empty[0])), text))
    side = "w" if position.side == RED else "b"
    return f"{'/'.join(ranks)} {side} - - {position.halfmove} {position.fullmove}"


def parse_fen(text: str, *, permissive: bool = False) -> ParsedFen:
    """Raises FenError if the text is not accepted."""
    notes: list[Normalization] = []
    line = text.strip(" \t\r\n")
    fields = re.split(r"[ \t]+", line)
    if " ".join(fields) != text:
        notes.append(Normalization("whitespace", "stripped or collapsed whitespace"))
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
        notes.append(Normalization("filled_counters", 'no counters; filled in "0 1"'))

    _check_playable(board, side)
    if not permissive:
        if notes:
            raise FenError(f"not canonical: {', '.join(note.detail for note in notes)}")
        _check_realistic(board)
    return ParsedFen(Position(board, side, halfmove, fullmove), tuple(notes))


def _parse_board(text: str, notes: list[Normalization]) -> bytes:
    ranks = text.split("/")
    if len(ranks) != RANKS:
        raise FenError(f"{len(ranks)} ranks")
    board = bytearray(SQUARES)
    for rank, row in zip(reversed(range(RANKS)), ranks, strict=True):
        file = 0
        for token in re.findall(r"[0-9]+|[^0-9]", row, re.DOTALL):
            if token[0] in "0123456789":
                if "0" in token:
                    raise FenError("digit 0")
                empty = sum(int(digit) for digit in token)
                if len(token) > 1:
                    detail = f'rank {rank}: "{token}" merged to {empty}'
                    notes.append(Normalization("merged_digits", detail))
                file += empty
                continue
            letter = _ALIASES.get(token, token)
            if letter != token:
                detail = f'rank {rank}: "{token}" read as "{letter}"'
                notes.append(Normalization("alias_piece", detail))
            if letter == "." or letter not in LETTERS:
                raise FenError(f"piece {token!r}")
            if file < FILES:
                board[rank * FILES + file] = LETTERS.index(letter)
            file += 1
        if file != FILES:
            raise FenError(f"rank {rank} is {file} wide")
    return bytes(board)


def _parse_side(text: str | None, notes: list[Normalization]) -> int:
    if text is None:
        notes.append(Normalization("filled_side", 'no side to move; filled in "w" (Red)'))
        return RED
    if text == "r":
        notes.append(Normalization("alias_side", 'side "r" read as "w" (Red)'))
        return RED
    if text not in ("w", "b"):
        raise FenError(f"side {text!r}")
    return RED if text == "w" else BLACK


def _check_playable(board: bytes, side: int) -> None:
    for color in (RED, BLACK):
        if board.count(make_piece(GENERAL, color)) != 1:
            raise FenError("not exactly one general a side")
    for square, piece in enumerate(board):
        if piece == EMPTY:
            continue
        kind, color = piece_type(piece), color_of(piece)
        file, rank = square % FILES, own_rank(square, color)
        if kind == GENERAL and not in_palace(square, color):
            raise FenError("general outside its palace")
        # The middle and the corners of the palace.
        if kind == ADVISOR and not (in_palace(square, color) and (file + rank) % 2 == 1):
            raise FenError("advisor off its points")
        # Every second point of every second rank on its own side.
        if kind == ELEPHANT and not (rank in (0, 2, 4) and file % 4 == (0 if rank == 2 else 2)):
            raise FenError("elephant off its points")
    if general_attacked(board, 1 - side):
        raise FenError("the side not to move is in check")


def _check_realistic(board: bytes) -> None:
    for piece, count in Counter(piece for piece in board if piece != EMPTY).items():
        if count > _MOST.get(piece_type(piece), _MOST_OTHERS):
            raise FenError(f"{count} of piece {LETTERS[piece]}")
    for square, piece in enumerate(board):
        if piece_type(piece) != SOLDIER:
            continue
        rank = own_rank(square, color_of(piece))
        if rank < 3 or (rank < 5 and square % FILES % 2 == 1):
            raise FenError("soldier where none can be")


def initial_position() -> Position:
    return parse_fen(INITIAL_FEN).position
