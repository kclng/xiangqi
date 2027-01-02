"""One page with the ratings and training curves of all arms, for docs/pretraining-results/:

    python training/experiments/overview.py > docs/pretraining-results/overview.html

From `runs/`: each arm's five runs, the baseline trained again as `runs/baseline-1` to `-5`, and
`runs/cross-eval-weak-1.jsonl`. The ratings of the baseline are those of its file, which are the
same networks. The page needs no internet.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

BASELINE = Path("training/baselines/practice-baseline.json")
# In the order of their colors, which never change.
ARMS = [
    (
        "a2a3p",
        "A2+A3, teacher on practice-1",
        "practice-1 with the teacher's scores + weak-1 as in A3",
        False,
    ),
    (
        "a2a3",
        "A2+A3, teacher on both",
        "both with the teacher's scores, won positions the move played",
        False,
    ),
    ("a3", "A3 weak opponents", "practice-1 + weak-1, code-medium's moves only", False),
    ("a2", "A2 teacher's scores", "½ the move played + ½ softmax(score/20)", False),
    ("c2", "C2 more updates", "batch 256 × 2,000 steps, same positions seen", True),
    ("b2", "B2 board bias", "a learned number for every square and move", True),
    ("a1", "A1 four times the games", "practice-1 + practice-2", False),
]
OWN_GAMES = {
    "a2a3p": "its new games are those of practice-1 and weak-1, part with soft targets",
    "a2a3": "its new games are those of practice-1 and weak-1, with soft targets",
    "a3": "its new games are those of practice-1 and weak-1",
    "a2": "measured against its own soft targets, so the loss is higher by their spread",
    "a1": "its new games are those of practice-1 and practice-2",
}


def curve(folder: Path) -> list[list[float]]:
    batch = json.loads((folder / "run.json").read_text("utf-8"))["settings"]["batch"]
    points = []
    for line in (folder / "log.jsonl").read_text("utf-8").splitlines():
        entry = json.loads(line)
        points.append(
            [
                entry["step"] * batch,
                entry["unseen"]["policy"],
                entry["unseen"]["best"],
                entry["seen"]["policy"],
                entry["seen"]["best"],
            ]
        )
    return points


def mean_curve(curves: list[list[list[float]]]) -> list[list[float]]:
    return np.mean(np.array(curves), axis=0).round(5).tolist()


def main() -> None:
    weak = {
        Path(row["run"]).name: row
        for row in map(json.loads, Path("runs/cross-eval-weak-1.jsonl").read_text().splitlines())
    }
    baseline = json.loads(BASELINE.read_text("utf-8"))
    names = [f"baseline-{seed}" for seed in range(1, 6)]
    curves = [curve(Path("runs") / name) for name in names]
    sides = [
        {
            "id": "baseline",
            "name": "Baseline",
            "about": "practice-1, 1,000 steps of 512, policy only",
            "same": True,
            "ratings": [
                {"seed": r["seed"], **{k: r["strength"][k] for k in ("rating", "low", "high")}}
                for r in baseline["runs"]
            ],
            "captures": [weak[name]["captures_best"] for name in names],
            "seeds": curves,
            "mean": mean_curve(curves),
        }
    ]
    for arm, name, about, same in ARMS:
        folders = [Path(f"runs/{arm}-{seed}") for seed in range(1, 6)]
        curves = [curve(folder) for folder in folders]
        strengths = [json.loads((f / "strength.json").read_text("utf-8")) for f in folders]
        sides.append(
            {
                "id": arm,
                "name": name,
                "about": about,
                "same": same,
                "own": OWN_GAMES.get(arm, ""),
                "ratings": [
                    {"seed": seed, **{k: s[k] for k in ("rating", "low", "high")}}
                    for seed, s in enumerate(strengths, 1)
                ],
                "captures": [weak[f.name]["captures_best"] for f in folders],
                "seeds": curves,
                "mean": mean_curve(curves),
            }
        )
    template = (Path(__file__).parent / "overview.html").read_text("utf-8")
    print(template.replace("/*DATA*/ null", json.dumps(sides, separators=(",", ":"))), end="")


if __name__ == "__main__":
    main()
