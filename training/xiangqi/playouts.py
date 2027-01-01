"""Random games, written out move by move, to compare with the TypeScript engine (spec §3.1).

`scripts/playouts.mjs` plays the same games and must write exactly the same lines. Change the
two together.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from hashlib import sha1
from pathlib import Path

import numpy as np

from .board import Position, format_move, parse_move
from .encoding import encode, policy_index
from .fen import format_fen, initial_position, parse_fen
from .game import Game

FIXTURES = Path(__file__).resolve().parents[2] / "shared" / "fixtures"
PLY_CAP = 300
# Full games take longer than most of the others, and say more.
INITIAL_TIMES = 10
# How many of the legal moves, in alphabetical order, to choose from. With few, pieces go back
# and forth, which brings repetitions and perpetual checks. 0 is for all.
WIDTHS = (0, 0, 4, 2, 1)


def starts() -> list[Position]:
    """The initial position first, then every position that the fixtures start from."""
    fens: dict[str, None] = {}
    for name, field in (("movegen", "fen"), ("game", "initial_fen")):
        for case in json.loads((FIXTURES / f"{name}.json").read_text("utf-8"))["cases"]:
            fens[case[field]] = None
    positions = [parse_fen(fen, permissive=True).position for fen in fens]
    assert positions[0] == initial_position()
    return positions


def _encoded(game: Game, moves: list[str]) -> str:
    """A short hash of the planes and the policy indices of the moves.

    Of 32-bit numbers, little-endian: what JavaScript has on every machine we use.
    """
    if game.is_over:
        return "-"
    side = game.position.side
    indices = [policy_index(parse_move(move), side) for move in moves]
    data = encode(game).astype("<f4").tobytes() + np.array(indices, "<f4").tobytes()
    return sha1(data).hexdigest()[:12]


def _line(number: int, game: Game, moves: list[str]) -> str:
    last = format_move(game.moves[-1]) if game.moves else "-"
    result, reason = game.status
    check = "check" if game.position.in_check else "-"
    fen = format_fen(game.position)
    legal = ",".join(moves)
    encoded = _encoded(game, moves)
    status = f"{check} {game.occurrences} {result} {reason or '-'}"
    return f"{number} {last} {fen} {encoded} {status} {legal}"


def playouts(rounds: int) -> Iterator[str]:
    """`rounds` games from every start and for every width, and more from the initial position."""
    number = 0
    for i, position in enumerate(starts()):
        for width in WIDTHS * rounds * (INITIAL_TIMES if i == 0 else 1):
            number += 1
            # A small generator that is the same in both languages.
            state = number
            game = Game(position, PLY_CAP)
            while True:
                moves = sorted(format_move(move) for move in game.legal_moves)
                yield _line(number, game, moves)
                if game.is_over:
                    break
                state = (state * 1664525 + 1013904223) % 2**32
                choices = moves[:width] if width else moves
                game.push(parse_move(choices[(state >> 16) % len(choices)]))


if __name__ == "__main__":
    import sys

    for line in playouts(int(sys.argv[1]) if len(sys.argv) > 1 else 1):
        print(line)
