#!/bin/bash
# The five arms of the pretraining experiment (docs/pretraining-ideas.md), from the root of the
# repository. Each arm is five seeds with the settings of practice-baseline.sh, except for what the
# arm changes. Two runs at a time, two threads each, as the baseline was made.
#
#   training/experiments/pretraining-arms.sh c2 a1 b2     # some arms, in this order
#
# Every run is trained, then rated. A finished step is skipped when the script runs again.
set -euo pipefail
export OMP_NUM_THREADS=2

BASE=(--device cpu --blocks 6 --channels 64 --steps 1000 --batch 512 --learning-rate 0.002
  --warm-up 100 --weight-decay 0.01 --value-weight 0 --every 50 --sample 8192)

one() { # folder seed data... -- flags...
  local run=$1 seed=$2 data=() flags=()
  shift 2
  while [ $# -gt 0 ] && [ "$1" != "--" ]; do data+=("$1"); shift; done
  [ $# -gt 0 ] && shift
  flags=("$@")
  mkdir -p "$run"
  if [ ! -e "$run/network.onnx" ]; then
    python -m xiangqi.train "$run" "${data[@]}" --seed "$seed" "${BASE[@]}" "${flags[@]}" \
      >"$run/train.log" 2>&1
  fi
  if [ ! -e "$run/strength.json" ]; then
    node evaluation/src/rate.ts "$run/network.onnx" >"$run/rate.log" 2>&1
    python -m xiangqi.report "$run" >/dev/null
  fi
  echo "$run: $(python -c 'import json, sys; print(json.load(open(sys.argv[1]))["rating"])' "$run/strength.json")"
}
export -f one
export BASE_STRING="${BASE[*]}"

arm() { # name data... -- flags...
  local name=$1
  shift
  for seed in 1 2 3 4 5; do echo "runs/$name-$seed $seed $*"; done
}

mkdir -p runs
for name in "$@"; do
  case "$name" in
    # More updates with the same compute: half the batch, twice the steps.
    c2) arm c2 data/practice-1.npz -- --batch 256 --steps 2000 --warm-up 200 --learning-rate 0.0014 ;;
    # Four times the games of the same kind.
    a1) arm a1 data/practice-1.npz data/practice-2.npz -- ;;
    # Where on the board: a learned number for every square and channel, and one for every move.
    b2) arm b2 data/practice-1.npz -- --board-bias ;;
    # Positions after the mistakes of weak players, with code-medium's moves to learn.
    a3) arm a3 data/practice-1.npz data/weak-1.npz -- ;;
    # The teacher's scores of all moves, half and half with the move it played.
    a2) arm a2 data/practice-1-soft.npz -- ;;
    # A2 and A3 together, the teacher's scores on practice-1 only: weak-1 needs none to try this.
    a2a3p) arm a2a3p data/practice-1-soft.npz data/weak-1.npz -- ;;
    # A2 and A3 together, the teacher's scores on both, the move played alone in won positions:
    #   python -m xiangqi.dataset data/weak-1-soft-won.npz data/weak-1.jsonl --learn-from code-medium \
    #     --teacher data/weak-1-scores.jsonl --won 1000      (label.ts --only code-medium first)
    # and practice-1-soft-won.npz the same way, from practice-1 and its scores, without --learn-from.
    a2a3) arm a2a3 data/practice-1-soft-won.npz data/weak-1-soft-won.npz -- ;;
    *) echo "no such arm: $name" >&2; exit 1 ;;
  esac
done > "runs/.arm-jobs.$$"
# Arrays do not reach the child shells, so each makes BASE again from the string.
xargs -P 2 -L 1 bash -c 'BASE=($BASE_STRING); one "$@"' _ < "runs/.arm-jobs.$$"
rm -f "runs/.arm-jobs.$$"
