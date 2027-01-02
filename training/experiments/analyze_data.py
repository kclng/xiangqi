"""What is in a dataset, for docs/pretraining-data.md:

    python training/experiments/analyze_data.py data/practice-1.npz \
        [--scores data/practice-1-scores.jsonl --games data/practice-1.jsonl]

Games, results, lengths, how often the same position comes back, how many positions of the held-back
games were also in training, and, with the teacher's scores, how often the move played was the
teacher's best and how close the others were.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

import numpy as np

from xiangqi.dataset import load


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, nargs="+")
    parser.add_argument("--scores", type=Path, help="from evaluation/src/label.ts, for one file")
    parser.add_argument("--games", type=Path, help="the .jsonl the scores are of")
    options = parser.parse_args()
    found: dict[str, object] = {}
    for path in options.data:
        found[path.name] = describe(path)
    if options.scores:
        found["teacher"] = teacher(options.scores, options.games)
    print(json.dumps(found, indent=2))


def describe(path: Path) -> dict[str, object]:
    data = load(path)
    games = len(data.keys)
    lengths = np.bincount(data.game, minlength=games)
    legal = np.diff(data.first)
    learned = np.add.reduceat(data.chances.astype(np.float32), data.first[:-1]) > 0
    held = data.held_back()
    value = data.value.astype(np.float32)
    # Results from Red's side: the first position of each game is Red's or Black's.
    first = np.searchsorted(data.game, np.arange(games))
    black_first = (data.flags[first] & 8) != 0
    result = value[first].argmax(1)
    known = value[first].sum(1) > 0
    red_result = np.where(black_first, 2 - result, result)
    results = Counter(
        {0: "red wins", 1: "draw", 2: "black wins"}[int(r)] if k else "no result"
        for r, k in zip(red_result, known, strict=True)
    )
    pieces = (data.board != 0).sum(1)
    boards = [
        bytes(row) + bytes([flags & 8]) for row, flags in zip(data.board, data.flags, strict=True)
    ]
    counts = Counter(boards)
    training = {b for b, h in zip(boards, held, strict=True) if not h}
    unseen = [b for b, h in zip(boards, held, strict=True) if h]
    plies = data.ply
    return {
        "games": games,
        "positions": len(data),
        "positions_with_a_move_to_learn": int(learned.sum()),
        "plies_per_game": summary(lengths),
        "results": dict(results),
        "legal_moves": summary(legal),
        "pieces_on_board": summary(pieces),
        "phase_by_ply": {
            "0-19": float((plies < 20).mean()),
            "20-59": float(((plies >= 20) & (plies < 60)).mean()),
            "60-119": float(((plies >= 60) & (plies < 120)).mean()),
            "120+": float((plies >= 120).mean()),
        },
        "capture_share": float(
            np.mean(
                [data.board[i][data.played[i] // 90] != 0 for i in range(len(data)) if learned[i]]
            )
        ),
        "repeated_flag": float(((data.flags & 1) != 0).mean()),
        "in_long_check_flags": float(((data.flags & 6) != 0).mean()),
        "distinct_positions": len(counts),
        "positions_seen_more_than_once": float(
            sum(c for c in counts.values() if c > 1) / len(data)
        ),
        "held_back_positions": int(held.sum()),
        "held_back_positions_also_in_training": float(
            np.mean([b in training for b in unseen]) if unseen else 0.0
        ),
        "held_back_after_ply_20_also_in_training": float(
            np.mean([b in training for b, p in zip(unseen, plies[held], strict=True) if p >= 20])
        ),
    }


def teacher(scores_path: Path, games_path: Path | None) -> dict[str, object]:
    best_share, gaps, ties, played_loss, spread = [], [], [], [], []
    games = games_path.read_text("utf-8").splitlines() if games_path else None
    for number, line in enumerate(scores_path.read_text("utf-8").splitlines()):
        positions = json.loads(line)
        moves = json.loads(games[number])["moves_iccs"] if games else [None] * len(positions)
        for scores, move in zip(positions, moves, strict=True):
            if not scores:  # labelled with `--only`, for another player
                continue
            values = np.array(sorted(scores.values(), reverse=True), np.float64)
            top = values[0]
            ties.append(int((values >= top - 10).sum()))
            spread.append(float(values[0] - np.median(values)))
            if len(values) > 1:
                gaps.append(float(values[0] - values[1]))
            if move is not None:
                best_share.append(scores[move] >= top)
                played_loss.append(float(top - scores[move]))
    soft = []
    for temperature in (10, 20, 40):
        entropy = []
        for line in scores_path.read_text("utf-8").splitlines()[:200]:
            for scores in json.loads(line):
                if not scores:
                    continue
                x = np.array(list(scores.values()), np.float64) / temperature
                p = np.exp(x - x.max())
                p /= p.sum()
                entropy.append(float(-(p * np.log(np.maximum(p, 1e-12))).sum()))
        soft.append({"temperature": temperature, "mean_entropy_nats": float(np.mean(entropy))})
    return {
        "positions": len(ties),
        "played_is_a_teacher_best": float(np.mean(best_share)) if best_share else None,
        "played_within_10_of_best": float(np.mean(np.array(played_loss) <= 10))
        if played_loss
        else None,
        "points_lost_by_played_move": summary(np.array(played_loss)) if played_loss else None,
        "moves_within_10_of_best": summary(np.array(ties)),
        "gap_best_to_second": summary(np.array(gaps)),
        "best_minus_median": summary(np.array(spread)),
        "soft_target_entropy": soft,
    }


def summary(values: np.ndarray) -> dict[str, float]:
    values = np.asarray(values, np.float64)
    return {
        "mean": round(float(values.mean()), 2),
        "p10": round(float(np.percentile(values, 10)), 2),
        "median": round(float(np.median(values)), 2),
        "p90": round(float(np.percentile(values, 90)), 2),
        "max": round(float(values.max()), 2),
    }


if __name__ == "__main__":
    main()
