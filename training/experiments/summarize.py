"""The results of all arms, for docs/pretraining-results.md:

    python training/experiments/summarize.py > training/experiments/pretraining-arms-results.json

For every arm: the rating of every seed, the comparison with the baseline (and A3 with A1), and the
losses on the held-back games of practice-1 and weak-1 from `cross_eval.py`, if its lines are in
`runs/cross-eval-practice-1.jsonl` and `runs/cross-eval-weak-1.jsonl`, against the runs of the
baseline made again as `runs/baseline-1` to `-5`. It also writes every comparison page into
`runs/comparisons/`.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from xiangqi.compare import compare, page, verdict
from xiangqi.files import replace_text
from xiangqi.results import baseline_for, read_baseline, read_side
from xiangqi.significance import between_seeds

BASELINE = Path("training/baselines/practice-baseline.json")
ARMS = {
    "c2": "More updates: batch 256 x 2,000 steps",
    "a1": "More games: practice-1 + practice-2",
    "b2": "Board bias: a number for every square and every move",
    "a3": "Weak opponents: practice-1 + weak-1, code-medium's moves only",
    "a2": "Teacher: half the move played, half softmax(score/20)",
    "a2a3p": "A2 and A3: the teacher on practice-1 only, weak-1 as in A3",
    "a2a3": "A2 and A3: the teacher on both, the move played alone where 10 soldiers up",
}
# Ours, theirs: the arms against each other, besides against the baseline.
PAIRS = [("a3", "a1"), ("a2a3p", "a3"), ("a2a3", "a3"), ("a2a3", "a2a3p")]


def cross(path: Path) -> dict[str, dict[str, float]]:
    if not path.exists():
        return {}
    lines = [json.loads(line) for line in path.read_text("utf-8").splitlines()]
    return {Path(line["run"]).name: line for line in lines if "policy" in line}


def main() -> None:
    baseline = read_baseline(BASELINE)
    xp1, xweak = (
        cross(Path("runs/cross-eval-practice-1.jsonl")),
        cross(Path("runs/cross-eval-weak-1.jsonl")),
    )
    folder = Path("runs/comparisons")
    folder.mkdir(parents=True, exist_ok=True)
    results: dict[str, object] = {
        "baseline": {
            "ratings": [run.strength["rating"] for run in baseline.runs if run.strength],
            "cross_eval_practice_1": mean_of(xp1, [f"baseline-{seed}" for seed in range(1, 6)]),
            "cross_eval_weak_1": mean_of(xweak, [f"baseline-{seed}" for seed in range(1, 6)]),
        }
    }
    sides = {}
    for arm, about in ARMS.items():
        runs = [Path(f"runs/{arm}-{seed}") for seed in range(1, 6)]
        if not all((run / "strength.json").exists() for run in runs):
            results[arm] = {
                "about": about,
                "finished": sum((r / "strength.json").exists() for r in runs),
            }
            continue
        side = read_side(runs)
        sides[arm] = side
        theirs = baseline_for(side.data["digest"]) or baseline
        found = compare(side, theirs)
        replace_text(folder / f"{arm}-vs-baseline.html", page(side, theirs, datetime.now(UTC)))
        rating = next(each for each in found.measures if each.measure.name == "Rating")
        results[arm] = {
            "about": about,
            "ratings": [run.strength["rating"] for run in side.runs if run.strength],
            "verdict": verdict(side, theirs, found),
            "rating_difference": rating.other_games.value,
            "other_games": [rating.other_games.low, rating.other_games.high],
            "other_seeds": [rating.other_seeds.low, rating.other_seeds.high]
            if rating.other_seeds
            else None,
            "p": rating.p,
            "cross_eval_practice_1": mean_of(xp1, [run.name for run in runs]),
            "cross_eval_weak_1": mean_of(xweak, [run.name for run in runs]),
            "cross_eval_against_baseline": {
                f"{where} {key}": seeds_test(found, [r.name for r in runs], key)
                for where, found in (("practice-1", xp1), ("weak-1", xweak))
                for key in ("policy", "best", "captures_best", "quiet_best")
            },
        }
    for ours, theirs in PAIRS:
        if ours not in sides or theirs not in sides:
            continue
        found = compare(sides[ours], sides[theirs])
        replace_text(
            folder / f"{ours}-vs-{theirs}.html", page(sides[ours], sides[theirs], datetime.now(UTC))
        )
        rating = next(each for each in found.measures if each.measure.name == "Rating")
        results[f"{ours}_vs_{theirs}"] = {
            "verdict": verdict(sides[ours], sides[theirs], found),
            "rating_difference": rating.other_games.value,
            "other_seeds": [rating.other_seeds.low, rating.other_seeds.high]
            if rating.other_seeds
            else None,
            "p": rating.p,
        }
    print(json.dumps(results, indent=2))


def seeds_test(found: dict[str, dict[str, float]], names: list[str], key: str) -> object:
    """Ours minus the five baseline runs, with the range and p of an exact permutation test."""
    baseline = [f"baseline-{seed}" for seed in range(1, 6)]
    if not all(name in found for name in [*names, *baseline]):
        return None
    test = between_seeds([found[n][key] for n in names], [found[n][key] for n in baseline])
    difference = test.difference
    return {
        "difference": round(difference.value, 4),
        "range": [round(difference.low, 4), round(difference.high, 4)],
        "p": round(test.p, 4),
    }


def mean_of(found: dict[str, dict[str, float]], names: list[str]) -> dict[str, float] | None:
    rows = [found[name] for name in names if name in found]
    if not rows:
        return None
    keys = [key for key, value in rows[0].items() if isinstance(value, float)]
    return {key: round(float(np.mean([row[key] for row in rows])), 4) for key in keys} | {
        "runs": len(rows)
    }


if __name__ == "__main__":
    main()
