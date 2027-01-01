"""How a game becomes the input of a network, and its output moves and results (contract §7).

Everything is seen by the side to move: for Black, the board is turned around and the colors
are swapped.
"""

from __future__ import annotations

from enum import IntEnum

import numpy as np
from numpy.typing import NDArray

from .board import (
    BLACK,
    FILES,
    MAX_HALFMOVE,
    RANKS,
    RED,
    SQUARES,
    Move,
    Position,
    make_piece,
    mirror_square,
    swap_move,
    swap_square,
)
from .game import BLACK_WIN, DRAW, ONGOING, RED_WIN, Game, GameStatus

# Recorded with every network and all training data.
ENCODING = "planes-v1"

PLANES = 18
# The last ones have one value for the whole board.
CONSTANT_PLANES = 4
# Every pair of squares: to, then from.
POLICY_SIZE = SQUARES * SQUARES

# The other side's pieces come after the seven of the side to move.
_TYPES = 7
_REPEATED = 14
_OWN_CHECKS = 15
_THEIR_CHECKS = 16
_HALFMOVE = 17


class Value(IntEnum):
    """The three numbers of a network's value, for the side to move."""

    WIN = 0
    DRAW = 1
    LOSS = 2


Planes = NDArray[np.float32]

# By side to move: the plane of every piece (not used for an empty point), and where each
# square goes.
_PLANE = np.zeros((2, 16), np.intp)
for _side in (RED, BLACK):
    for _color in (RED, BLACK):
        for _kind in range(1, _TYPES + 1):
            _plane = _kind - 1 if _color == _side else _TYPES + _kind - 1
            _PLANE[_side, make_piece(_kind, _color)] = _plane
_SEEN = np.array([range(SQUARES), [swap_square(square) for square in range(SQUARES)]], np.intp)

# For every policy index, the one of the same move on the mirrored board.
MIRRORED_POLICY = np.array(
    [
        mirror_square(to) * SQUARES + mirror_square(start)
        for to in range(SQUARES)
        for start in range(SQUARES)
    ],
    np.intp,
)


def seen_board(position: Position) -> NDArray[np.uint8]:
    """What is on each square, as the side to move sees it: 0 for nothing, or the plane + 1.

    The same as the first 14 planes, but small enough to store (`dataset.py`).
    """
    side = position.side
    board = np.frombuffer(position.board, np.uint8)
    squares = np.flatnonzero(board)
    seen = np.zeros(SQUARES, np.uint8)
    seen[_SEEN[side, squares]] = _PLANE[side, board[squares]] + 1
    return seen


def encode(game: Game) -> Planes:
    """The current position, by plane, rank and file."""
    if game.is_over:
        raise ValueError("the game is over: the rules know its value")
    position = game.position
    side = position.side
    board = np.frombuffer(position.board, np.uint8)
    squares = np.flatnonzero(board)
    planes = np.zeros((PLANES, SQUARES), np.float32)
    planes[_PLANE[side, board[squares]], _SEEN[side, squares]] = 1
    checked = game.always_checked
    planes[_REPEATED] = game.occurrences > 1
    planes[_OWN_CHECKS] = checked[side]
    planes[_THEIR_CHECKS] = checked[1 - side]
    planes[_HALFMOVE] = position.halfmove / MAX_HALFMOVE
    return planes.reshape(PLANES, RANKS, FILES)


def mirror_planes(planes: Planes) -> Planes:
    """A mirrored copy, of one position or of several. Its moves are in MIRRORED_POLICY."""
    if planes.shape[-3:] != (PLANES, RANKS, FILES):
        raise ValueError(f"not encoded positions: {planes.shape}")
    # A copy, since PyTorch does not take an array that runs backwards.
    return planes[..., ::-1].copy()


def policy_index(move: Move, side: int) -> int:
    """Where the network's policy has the move, for the side that plays it."""
    if not all(0 <= square < SQUARES for square in move):
        raise ValueError(f"not a move: {move}")
    start, to = move if side == RED else swap_move(move)
    return to * SQUARES + start


def policy_move(index: int, side: int) -> Move:
    """The move at `index`. Most of them are never legal."""
    if not 0 <= index < POLICY_SIZE:
        raise ValueError(f"not a policy index: {index}")
    to, start = divmod(index, SQUARES)
    return (start, to) if side == RED else swap_move((start, to))


def value_index(result: str, side: int) -> Value:
    """What the result of a game is for `side`."""
    if result == DRAW:
        return Value.DRAW
    if result not in (RED_WIN, BLACK_WIN):
        raise ValueError(f"not the result of a finished game: {result}")
    return Value.WIN if (result == RED_WIN) == (side == RED) else Value.LOSS


def value_target(status: GameStatus, side: int) -> Value | None:
    """What a network should learn from the end of a game, or None if the rules did not end it.

    That is so for a game that goes on, was resigned, agreed to be a draw, or cut off by the ply
    cap (contract §7.4).
    """
    if status.result == ONGOING or status.reason in ("resignation", "agreement", "ply_cap"):
        return None
    return value_index(status.result, side)
