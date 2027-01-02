"""How runs with different data do on the same new games:

    python training/experiments/cross_eval.py data/practice-1.npz runs/a1-1 runs/a2-1 ...

The held-back games of practice-1 are held back in every dataset that contains them, since that only
depends on the game. So every run here is measured on the same 56 games, with the move that was
played as the one to learn, as the baseline was. Prints one JSON line for each run, also for the
moves that take a piece, those that do not, and positions with at most 12 pieces.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import torch

from xiangqi.dataset import load
from xiangqi.train import Run, Settings, make_repeatable


def main() -> None:
    make_repeatable()
    data, *folders = map(Path, sys.argv[1:])
    positions = load(data)
    for folder in folders:
        saved = torch.load(folder / "checkpoint.pt", map_location="cpu", weights_only=True)
        settings = Settings(**saved["settings"])
        if saved["step"] != settings.steps:
            print(json.dumps({"run": str(folder), "unfinished": saved["step"]}))
            continue
        run = Run(settings, positions, torch.device("cpu"))
        run.network.load_state_dict(saved["network"])
        # Only positions with a move to learn: the others count for nothing.
        rows = run.held_back.numpy()
        rows = rows[
            np.add.reduceat(positions.chances.astype(np.float32), positions.first[:-1])[rows] > 0
        ]
        found = run.measure(torch.from_numpy(rows))
        captures = positions.board[rows, positions.played[rows] // 90] != 0
        few = (positions.board[rows] != 0).sum(1) <= 12
        parts = {
            name: run.measure(torch.from_numpy(rows[chosen]))
            for name, chosen in (("captures", captures), ("quiet", ~captures), ("endgame", few))
        }
        split = {
            f"{name}_{key}": part[key] for name, part in parts.items() for key in ("policy", "best")
        }
        print(json.dumps({"run": str(folder), "positions": len(rows), **found, **split}))


if __name__ == "__main__":
    main()
