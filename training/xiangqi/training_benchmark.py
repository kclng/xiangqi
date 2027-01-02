"""How fast training data and training are: `python -m xiangqi.training_benchmark [device]`.

For the numbers in `docs/follow-ups.md`. On an empty machine, or they mean little.
"""

from __future__ import annotations

import platform
import random
import sys
from collections.abc import Callable
from dataclasses import replace
from time import perf_counter

import torch

from .dataset import Positions, from_games
from .game import Game
from .record import GameRecord
from .train import Run, Settings, make_repeatable

GAMES = 200
SECONDS = 8


def random_games() -> Positions:
    choose = random.Random(1).choice
    games = []
    for _ in range(GAMES):
        game = Game(ply_cap=100)
        while not game.is_over:
            game.push(choose(game.legal_moves))
        games.append(GameRecord(game, game.status, {}))
    start = perf_counter()
    positions = from_games(games)
    took = perf_counter() - start
    size = sum(array.nbytes for array in positions.arrays().values()) / len(positions)
    speed = f"{len(positions) / took:,.0f} positions/s, {size:.0f} bytes each"
    print(f"stored from games, without playing or checking them: {speed}")
    return positions


def measure(name: str, positions: int, work: Callable[[], object], device: torch.device) -> None:
    def wait() -> None:
        if device.type == "cuda":
            torch.cuda.synchronize(device)

    for _ in range(3):
        work()
    wait()
    times, start = 0, perf_counter()
    while perf_counter() - start < SECONDS:
        work()
        times += 1
        if times % 10 == 0:
            wait()
    wait()
    print(f"{name}: {times * positions / (perf_counter() - start):,.0f} positions/s", flush=True)


def main() -> None:
    device = torch.device(sys.argv[1] if len(sys.argv) > 1 else "cpu")
    print(f"PyTorch {torch.__version__}, {platform.machine()}, {device}, ", end="")
    print(f"{torch.get_num_threads()} threads")
    positions = random_games()
    settings = Settings()
    run = Run(settings, positions, device)
    rows = run.rows(0)
    mirrored = torch.rand(len(rows), device=device) < 0.5
    size = f"{settings.blocks}x{settings.channels}, batches of {settings.batch}"
    # Real data is larger than the cache of a processor, so this is the best case.
    measure("batches alone", len(rows), lambda: run.data.batch(rows, mirrored), device)
    measure(f"training, {size}", len(rows), run.train_step, device)
    # Only now: it cannot be taken back for a graphics card.
    make_repeatable()
    measure("the same, repeatable as in a real run", len(rows), run.train_step, device)
    run = Run(replace(settings, bf16=True), positions, device)
    measure("the same, in bf16", len(rows), run.train_step, device)
    run = Run(replace(settings, fp16=True), positions, device)
    measure("the same, in fp16", len(rows), run.train_step, device)


if __name__ == "__main__":
    main()
