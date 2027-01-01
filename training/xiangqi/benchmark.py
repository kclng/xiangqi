"""How fast the rules and the encoding are on one core: `python -m xiangqi.benchmark`."""

import platform
import random
from time import perf_counter

from .board import perft
from .encoding import encode
from .fen import initial_position
from .game import Game

GAMES = 200
PLY_CAP = 300


def main() -> None:
    start = perf_counter()
    leaves = perft(initial_position(), 3)
    print(f"Python {platform.python_version()}, {platform.machine()}")
    print(f"perft 3: {leaves:,} moves in {perf_counter() - start:.2f} s")

    # Always the same games: from the initial position, any legal move, by the rules to the end.
    choose = random.Random(1).choice
    plies = 0
    start = perf_counter()
    for _ in range(GAMES):
        game = Game(ply_cap=PLY_CAP)
        while not game.is_over:
            game.push(choose(game.legal_moves))
            plies += 1
    took = perf_counter() - start
    print(f"random games: {GAMES} games, {plies:,} plies, {plies / took:,.0f} plies/s")

    opening = Game()
    start = perf_counter()
    for _ in range(20_000):
        encode(opening)
    print(f"encoding: {20_000 / (perf_counter() - start):,.0f} positions/s")


if __name__ == "__main__":
    main()
