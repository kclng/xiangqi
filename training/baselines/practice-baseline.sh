#!/bin/bash
# Makes practice-baseline.json again, from the root of the repository. It takes about two hours on
# four cores. With another machine or another number of threads, the last digits can be different.
set -euo pipefail
export OMP_NUM_THREADS=2

if [ -e training/baselines/practice-baseline.json ]; then
  echo "practice-baseline.json is there, and a baseline never changes. To compare, move it away."
  exit 1
fi
npm run build -w @xiangqi/engine
node evaluation/src/make-dataset.ts practice-1
python -m xiangqi.dataset data/practice-1.npz data/practice-1.jsonl
runs=()
for seed in 1 2 3 4 5; do
  run="runs/practice-baseline-$seed"
  # Every setting, so that other defaults later do not change it.
  python -m xiangqi.train "$run" data/practice-1.npz --seed "$seed" --device cpu \
    --blocks 6 --channels 64 --steps 1000 --batch 512 \
    --learning-rate 0.002 --warm-up 100 --weight-decay 0.01 --value-weight 0 \
    --every 50 --sample 8192
  node evaluation/src/rate.ts "$run/network.onnx"
  runs+=("$run")
done
python -m xiangqi.compare "${runs[@]}" \
  --save-baseline "Only moves, 6x64, on 959 games of code-medium against itself. To try out the reports."
