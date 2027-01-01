#!/bin/bash
# Makes practice-baseline.json again, from the root of the repository. It takes about two hours on
# four cores. The file must not be there, since a baseline never changes. With another machine or
# another number of threads, the last digits can be different.
set -euo pipefail
export OMP_NUM_THREADS=2

npm run build -w @xiangqi/engine
node evaluation/src/make-dataset.ts practice-1
python -m xiangqi.dataset data/practice-1.npz data/practice-1.jsonl
runs=()
for seed in 1 2 3 4 5; do
  run="runs/practice-baseline-$seed"
  python -m xiangqi.train "$run" data/practice-1.npz --seed "$seed" \
    --steps 1000 --batch 512 --value-weight 0 --every 50 --sample 8192
  node evaluation/src/rate.ts "$run/network.onnx"
  runs+=("$run")
done
python -m xiangqi.compare "${runs[@]}" \
  --save-baseline "Only moves, 6x64, on 959 games of code-medium against itself. To try out the reports."
