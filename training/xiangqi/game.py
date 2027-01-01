"""A game under ruleset `house-v1`: what has been played, and how it ends (contract §4, §5)."""

from __future__ import annotations

from typing import NamedTuple

from .board import BLACK, MAX_FULLMOVE, MAX_HALFMOVE, RED, Move, Position, format_move
from .fen import initial_position

RULESET = "house-v1"

ONGOING = "ongoing"
RED_WIN = "red_win"
BLACK_WIN = "black_win"
DRAW = "draw"

WINS = ("checkmate", "stalemate", "perpetual_check", "resignation")
DRAWS = ("repetition", "no_capture", "ply_cap", "agreement")


class Status(NamedTuple):
    result: str
    # None as long as the game goes on.
    reason: str | None


PLAYING = Status(ONGOING, None)


def win_for(color: int, reason: str) -> Status:
    return Status(RED_WIN if color == RED else BLACK_WIN, reason)


class Game:
    """Moves are played with `push` and taken back with `pop`, so a search can share one game."""

    def __init__(self, position: Position | None = None, ply_cap: int | None = None):
        if ply_cap is not None and ply_cap < 1:
            raise ValueError(f"ply cap {ply_cap}")
        self.ply_cap = ply_cap
        self.moves: list[Move] = []
        # After 0, 1, 2, ... moves.
        self.positions = [position or initial_position()]
        self._times = {self.position.key: 1}
        self._statuses = [self._judge()]

    @property
    def position(self) -> Position:
        return self.positions[-1]

    @property
    def status(self) -> Status:
        return self._statuses[-1]

    @property
    def is_over(self) -> bool:
        return self.status is not PLAYING

    @property
    def occurrences(self) -> int:
        """How often the current position has come up so far."""
        return self._times[self.position.key]

    @property
    def legal_moves(self) -> tuple[Move, ...]:
        """None once the game is over."""
        return () if self.is_over else self.position.legal_moves

    def push(self, move: Move) -> None:
        if move not in self.legal_moves:
            raise ValueError(f"illegal move: {format_move(move)}")
        position = self.position.play(move)
        if position.fullmove > MAX_FULLMOVE:
            raise ValueError("no FEN can hold this move number")
        self.moves.append(move)
        self.positions.append(position)
        self._times[position.key] = self._times.get(position.key, 0) + 1
        self._statuses.append(self._judge())

    def pop(self) -> Move:
        if not self.moves:
            raise IndexError("no move to take back")
        key = self.positions.pop().key
        self._times[key] -= 1
        if self._times[key] == 0:
            del self._times[key]
        self._statuses.pop()
        return self.moves.pop()

    def _judge(self) -> Status:
        """In order of precedence (contract §5.3 and §5.4)."""
        position = self.position
        if not position.legal_moves:
            reason = "checkmate" if position.in_check else "stalemate"
            return win_for(1 - position.side, reason)
        if self.occurrences >= 3:
            return self._judge_repetition()
        if position.halfmove >= MAX_HALFMOVE:
            return Status(DRAW, "no_capture")
        if self.ply_cap is not None and len(self.moves) >= self.ply_cap:
            return Status(DRAW, "ply_cap")
        return PLAYING

    def _judge_repetition(self) -> Status:
        """Who gave check all the time since the position came up for the second time (§5.1)?"""
        key = self.position.key
        second = [i for i, position in enumerate(self.positions) if position.key == key][1]
        # A move gave check if the side to move after it is in check.
        since = self.positions[second + 1 :]
        always = [
            all(position.in_check for position in since if position.side != color)
            for color in (RED, BLACK)
        ]
        if always[RED] == always[BLACK]:
            return Status(DRAW, "repetition")
        return win_for(BLACK if always[RED] else RED, "perpetual_check")
