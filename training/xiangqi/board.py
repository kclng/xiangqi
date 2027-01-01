"""Squares, pieces, moves and positions (contract §1 and §2, spec §4.2).

A position knows the moves that are legal on its board. Whether the game is over is up to
`game.py`.
"""

from __future__ import annotations

from functools import cached_property

FILES = 9
RANKS = 10
SQUARES = FILES * RANKS

RED = 0
BLACK = 1

# A piece is its type, plus 8 if it is Black. An empty point is 0.
EMPTY = 0
GENERAL, ADVISOR, ELEPHANT, HORSE, CHARIOT, CANNON, SOLDIER = range(1, 8)
LETTERS = ".KABNRCP.kabnrcp"

# The halfmove counter at which the game is drawn (contract §5.2).
MAX_HALFMOVE = 120
# What six digits can hold (contract §3.1).
MAX_FULLMOVE = 999_999

# From and to, as square indices: rank * 9 + file.
Move = tuple[int, int]


def piece_type(piece: int) -> int:
    return piece & 7


def color_of(piece: int) -> int:
    """RED or BLACK. Only for a piece, not for an empty point."""
    return piece >> 3


def square_name(square: int) -> str:
    return f"{'abcdefghi'[square % FILES]}{square // FILES}"


def parse_square(name: str) -> int:
    if len(name) != 2 or name[0] not in "abcdefghi" or name[1] not in "0123456789":
        raise ValueError(f"not a square: {name!r}")
    return int(name[1]) * FILES + ord(name[0]) - ord("a")


def format_move(move: Move) -> str:
    """In ICCS, like h2e2 (contract §2.2)."""
    return square_name(move[0]) + square_name(move[1])


def parse_move(text: str) -> Move:
    move = (parse_square(text[:2]), parse_square(text[2:]))
    if move[0] == move[1]:
        raise ValueError(f"a move that goes nowhere: {text!r}")
    return move


# Where pieces can go on an empty board, worked out once for every square. ---------------------


def _step(square: int, files: int, ranks: int) -> int | None:
    """The square that many files and ranks away, or None if that is off the board."""
    file, rank = square % FILES + files, square // FILES + ranks
    return rank * FILES + file if 0 <= file < FILES and 0 <= rank < RANKS else None


def in_palace(square: int, color: int) -> bool:
    file, rank = square % FILES, square // FILES
    return 3 <= file <= 5 and (rank <= 2 if color == RED else rank >= 7)


def on_own_side(square: int, color: int) -> bool:
    return (square // FILES <= 4) == (color == RED)


_STRAIGHT = ((0, 1), (1, 0), (0, -1), (-1, 0))
_SLANTED = ((1, 1), (1, -1), (-1, -1), (-1, 1))


def _ray(square: int, files: int, ranks: int) -> tuple[int, ...]:
    ray = []
    at = _step(square, files, ranks)
    while at is not None:
        ray.append(at)
        at = _step(at, files, ranks)
    return tuple(ray)


def _horse(square: int) -> tuple[tuple[int, int], ...]:
    """(leg, to): one step straight, then one slanted further out. A piece on the leg blocks."""
    moves = []
    for files, ranks in _STRAIGHT:
        for side in (1, -1):
            to = _step(square, 2 * files + side * ranks, 2 * ranks + side * files)
            if to is not None:
                leg = _step(square, files, ranks)
                assert leg is not None
                moves.append((leg, to))
    return tuple(moves)


def _elephant(square: int, color: int) -> tuple[tuple[int, int], ...]:
    """(eye, to): two steps slanted, on its own side of the river. A piece on the eye blocks."""
    moves = []
    for files, ranks in _SLANTED:
        to = _step(square, 2 * files, 2 * ranks)
        if to is not None and on_own_side(to, color):
            eye = _step(square, files, ranks)
            assert eye is not None
            moves.append((eye, to))
    return tuple(moves)


def _palace_steps(square: int, color: int, directions: tuple[tuple[int, int], ...]):
    steps = (_step(square, *direction) for direction in directions)
    return tuple(to for to in steps if to is not None and in_palace(to, color))


def _soldier(square: int, color: int) -> tuple[int, ...]:
    """Forward, and also sideways once across the river."""
    steps = [_step(square, 0, 1 if color == RED else -1)]
    if not on_own_side(square, color):
        steps += [_step(square, 1, 0), _step(square, -1, 0)]
    return tuple(to for to in steps if to is not None)


RAYS = tuple(tuple(_ray(square, *way) for way in _STRAIGHT) for square in range(SQUARES))
HORSE_MOVES = tuple(_horse(square) for square in range(SQUARES))
ELEPHANT_MOVES = tuple(tuple(_elephant(s, color) for s in range(SQUARES)) for color in (RED, BLACK))
# By piece type and color, for the pieces that only take single steps.
STEPS = {
    GENERAL: tuple(
        tuple(_palace_steps(s, color, _STRAIGHT) for s in range(SQUARES)) for color in (RED, BLACK)
    ),
    ADVISOR: tuple(
        tuple(_palace_steps(s, color, _SLANTED) for s in range(SQUARES)) for color in (RED, BLACK)
    ),
    SOLDIER: tuple(tuple(_soldier(s, color) for s in range(SQUARES)) for color in (RED, BLACK)),
}

# The other way around, to see whether a square is attacked.
_HORSE_FROM = tuple(
    tuple((leg, s) for s in range(SQUARES) for leg, to in HORSE_MOVES[s] if to == square)
    for square in range(SQUARES)
)
_SOLDIER_FROM = tuple(
    tuple(
        tuple(s for s in range(SQUARES) if square in STEPS[SOLDIER][color][s])
        for square in range(SQUARES)
    )
    for color in (RED, BLACK)
)


# A board is a sequence of 90 pieces, by square index. -------------------------------------------


def general_attacked(board: list[int] | tuple[int, ...], color: int) -> bool:
    """Whether the general of `color` is in check, or faces the other one on an open file.

    Advisors and elephants never get to the other palace, so they do not matter here.
    """
    square = board.index(GENERAL + 8 * color)
    enemy = 8 * (1 - color)
    chariot, cannon, general = CHARIOT + enemy, CANNON + enemy, GENERAL + enemy
    for ray in RAYS[square]:
        screened = False
        for at in ray:
            piece = board[at]
            if piece == EMPTY:
                continue
            if screened:
                if piece == cannon:
                    return True
                break
            # The palaces share no rank, so the other general can only be met along a file.
            if piece in (chariot, general):
                return True
            screened = True
    horse, soldier = HORSE + enemy, SOLDIER + enemy
    for leg, at in _HORSE_FROM[square]:
        if board[at] == horse and board[leg] == EMPTY:
            return True
    return any(board[at] == soldier for at in _SOLDIER_FROM[1 - color][square])


def _moves(board: list[int], color: int) -> list[Move]:
    """All moves by the way the pieces go, also those that leave the general attacked."""
    moves: list[Move] = []
    for square, piece in enumerate(board):
        if piece == EMPTY or piece >> 3 != color:
            continue
        kind = piece & 7
        if kind in (CHARIOT, CANNON):
            for ray in RAYS[square]:
                blocked = False
                for to in ray:
                    target = board[to]
                    if target == EMPTY:
                        if not blocked:
                            moves.append((square, to))
                    elif kind == CANNON and not blocked:
                        blocked = True  # the screen; it may take the next piece behind it
                    else:
                        if target >> 3 != color:
                            moves.append((square, to))
                        break
        elif kind in STEPS:
            for to in STEPS[kind][color][square]:
                if board[to] == EMPTY or board[to] >> 3 != color:
                    moves.append((square, to))
        else:
            ways = HORSE_MOVES[square] if kind == HORSE else ELEPHANT_MOVES[color][square]
            for between, to in ways:
                if board[between] == EMPTY and (board[to] == EMPTY or board[to] >> 3 != color):
                    moves.append((square, to))
    return moves


class Position:
    """A board, whose turn it is, and the two counters. Never changes."""

    def __init__(self, board: tuple[int, ...], side: int, halfmove: int = 0, fullmove: int = 1):
        self.board = board
        self.side = side
        self.halfmove = halfmove
        self.fullmove = fullmove

    @cached_property
    def key(self) -> tuple[tuple[int, ...], int]:
        """What makes two positions the same for repetition: no counters (contract §5.1)."""
        return (self.board, self.side)

    @cached_property
    def in_check(self) -> bool:
        return general_attacked(self.board, self.side)

    @cached_property
    def legal_moves(self) -> tuple[Move, ...]:
        """In no particular order. Also on a board where the game is drawn."""
        board, legal = list(self.board), []
        for move in _moves(board, self.side):
            start, to = move
            taken = board[to]
            board[to], board[start] = board[start], EMPTY
            if not general_attacked(board, self.side):
                legal.append(move)
            board[start], board[to] = board[to], taken
        return tuple(legal)

    def play(self, move: Move) -> Position:
        """The position after `move`, which must be legal. This does not check it."""
        start, to = move
        board = list(self.board)
        taken = board[to] != EMPTY
        board[to], board[start] = board[start], EMPTY
        return Position(
            tuple(board),
            1 - self.side,
            0 if taken else self.halfmove + 1,
            self.fullmove + self.side,
        )

    def __eq__(self, other: object) -> bool:
        return (
            isinstance(other, Position)
            and self.key == other.key
            and (self.halfmove, self.fullmove) == (other.halfmove, other.fullmove)
        )

    def __hash__(self) -> int:
        return hash((self.key, self.halfmove, self.fullmove))


# Transforms (contract §2.4). --------------------------------------------------------------------


def mirror_square(square: int) -> int:
    return square + FILES - 1 - 2 * (square % FILES)


def swap_square(square: int) -> int:
    return (RANKS - 1 - square // FILES) * FILES + square % FILES


def mirror(position: Position) -> Position:
    """Left and right exchanged."""
    board = tuple(position.board[mirror_square(square)] for square in range(SQUARES))
    return Position(board, position.side, position.halfmove, position.fullmove)


def color_swap(position: Position) -> Position:
    """Red and Black exchanged, with the board turned so that each is at its own end."""
    pieces = (position.board[swap_square(square)] for square in range(SQUARES))
    board = tuple(piece ^ 8 if piece else EMPTY for piece in pieces)
    return Position(board, 1 - position.side, position.halfmove, position.fullmove)


def perft(position: Position, depth: int) -> int:
    """How many ways there are to play `depth` plies. Does not know about draws."""
    if depth == 0:
        return 1
    if depth == 1:
        return len(position.legal_moves)
    return sum(perft(position.play(move), depth - 1) for move in position.legal_moves)
