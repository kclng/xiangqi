"""How a game becomes the input of a network, and its output moves and results (contract §7).

Everything is seen by the side to move: for Black, the board is turned around and the colors
are swapped.
"""

from __future__ import annotations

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
from .game import DRAW, ONGOING, RED_WIN, Game

# Recorded with every network and all training data.
ENCODING = "planes-v1"

PLANES = 16
# Every pair of squares: to, then from.
POLICY_SIZE = SQUARES * SQUARES

# The other side's pieces come after the seven of the side to move.
_TYPES = 7
_REPEATED = 14
_HALFMOVE = 15

WIN, DREW, LOST = range(3)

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


def encode_position(position: Position, repeated: bool) -> Planes:
    """`repeated`: whether the position has come up before in its game."""
    board = np.frombuffer(position.board, np.uint8)
    planes = np.zeros((PLANES, SQUARES), np.float32)
    squares = np.flatnonzero(board)
    planes[_PLANE[position.side, board[squares]], _SEEN[position.side, squares]] = 1
    planes[_REPEATED] = repeated
    planes[_HALFMOVE] = position.halfmove / MAX_HALFMOVE
    return planes.reshape(PLANES, RANKS, FILES)


def encode(game: Game) -> Planes:
    """The current position, by plane, rank and file."""
    if game.is_over:
        raise ValueError("the game is over: the rules know its value")
    return encode_position(game.position, game.occurrences > 1)


def mirror_planes(planes: Planes) -> Planes:
    """The mirrored position. Also for several at once. Its moves are in MIRRORED_POLICY."""
    return planes[..., ::-1]


def policy_index(move: Move, side: int) -> int:
    """Where the network's policy has the move, for the side that plays it."""
    start, to = move if side == RED else swap_move(move)
    return to * SQUARES + start


def policy_move(index: int, side: int) -> Move:
    """The move at `index`. Most of them are never legal."""
    if not 0 <= index < POLICY_SIZE:
        raise ValueError(f"not a policy index: {index}")
    to, start = divmod(index, SQUARES)
    return (start, to) if side == RED else swap_move((start, to))


def value_index(result: str, side: int) -> int:
    """Where the network's value has the result of a game: WIN, DREW or LOST for `side`."""
    if result == ONGOING:
        raise ValueError("the game is not over")
    if result == DRAW:
        return DREW
    return WIN if (result == RED_WIN) == (side == RED) else LOST
