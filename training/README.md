# training

Python + PyTorch pipeline: dataset loading, model definition, training, ONNX export, self-play
and evaluation. See §3.1, §3.3, §3.5 and §3.6 of the
[spec](../docs/claude-spec-handoff-v4.md).

**Status:** the rules, the encoding, the network and training are there. Matches and
ratings are in [`evaluation/`](../evaluation/README.md). Self-play comes later.

```sh
python3 -m venv .venv && source .venv/bin/activate   # once; Python 3.12 or 3.13
pip install -e 'training[dev,train]' -c training/constraints.txt   # once; from the root
npm run build -w @xiangqi/engine                     # for the comparison with TypeScript
npm run check:python                                 # format, lint, types and tests
```

On Linux, PyTorch brings several gigabytes for graphics cards. Without one, first install a much
smaller one, as [CI](../.github/workflows/ci.yml) does:
`pip install --no-deps --index-url https://download.pytorch.org/whl/cpu torch==2.16.0`.

`constraints.txt` has the exact versions of what our packages need themselves. A test says when it
is out of date, and `tests/constraints.py` makes it again.

## Training a network

```sh
npm run build -w @xiangqi/engine
node evaluation/src/make-dataset.ts practice-1       # code-medium against itself
python -m xiangqi.dataset data/practice-1.npz data/practice-1.jsonl
python -m xiangqi.train runs/first data/practice-1.npz --steps 2000
node evaluation/src/rate.ts runs/first/network.onnx  # how strong it is
python -m xiangqi.report runs/first                  # the report, now with the rating
```

Ctrl+C saves and stops. The same command goes on from there, and the weights at the end are
exactly those of a run that never stopped. `data/` and `runs/` are not in git.

**What it calculates in** is chosen for the device (`--precision auto`, the default): 32 bits on
a processor, bf16 on graphics cards that have it (compute capability 8 and up, such as the RTX 30
to 50 series), and fp16 on older ones, such as the T4. The weights always stay in 32 bits.
`--precision 32`, `bf16` or `fp16` (or `--bf16`, `--fp16`) choose by hand, and a run that goes on
keeps what it began with. fp16 scales the loss up, so that small gradients stay, and leaves out a
step whose gradients do not fit; the log and the report say how many. On a processor without
instructions for 16 bits, as the server's, both are much slower than 32 bits.

A run has in its folder:

- `report.html`: how it is going, next to the baseline. Written again at every checkpoint;
- `run.json` and `log.jsonl`: the settings, the data and all measurements, from which
  `python -m xiangqi.report runs/first` makes the report;
- `checkpoint.pt`: everything needed to go on, and `previous-checkpoint.pt`, the one before;
- `network.onnx`: the finished network, for the web app;
- `unseen.json`: what the finished network got in each of the new games, for comparisons;
- `strength.json`: its rating, from `evaluation/src/rate.ts`.

## Comparing

A run's report compares it with the baseline for its data. To compare several ways to train, write
an experiment: a file in [`experiments/`](experiments), with one arm for each way, each of runs that
only differ in the seed, and which of them is the baseline. Then

```sh
python -m xiangqi.report training/experiments/formats.json
```

writes `runs/formats.html`: every arm in one table against the baseline, a chart of all of them, and
the full details of each, one at a time. What counts is the rating, and the losses help to
understand it. One network against another only says which of these two is better: the next seed
can turn it round. To choose between two ideas takes four seeds of each, or up to three against a
baseline of three or more (`xiangqi/terms.md`, "With other seeds"); with fewer, the page says "too
few seeds". Arms with different data are refused.

[`xiangqi/terms.md`](xiangqi/terms.md) defines every word and loss in the reports, and how each
range is calculated.

**The baseline** is in [`baselines/`](baselines), one file for each dataset: settings, data, and the
results of every seed. Next to it is the script that makes it again. It never changes; a better
one gets a new name.

The practice games are all from one bot, and few: after some passes through them, a network knows
them by heart and not how to play. They show whether training works, and not how good it can get.

## Files

- `xiangqi/board.py`: squares, moves, positions, legal moves, mirror and color swap.
- `xiangqi/fen.py`: reading and writing FEN, strict and permissive.
- `xiangqi/game.py`: a game under `house-v1`, and how it ends. `push` and `pop` moves.
- `xiangqi/record.py`: game records as JSON.
- `xiangqi/encoding.py`: what a network sees, and what its answers mean.
- `xiangqi/model.py`: the network, in any size.
- `xiangqi/dataset.py`: training data, from game records to one file.
- `xiangqi/files.py`: writing files so that there is never half of one.
- `xiangqi/batches.py`: from training data to what the network sees.
- `xiangqi/train.py`: the training loop.
- `xiangqi/report.py`: the pages: of a run, and of an experiment. Also makes baselines.
- `xiangqi/experiment.py`: what comparisons find, and reading experiments.
- `xiangqi/significance.py`: how sure a difference is.
- `xiangqi/results.py`: reading what came out of runs, and baselines.
- `xiangqi/pages.py`, `report.css` and `report.js`: charts, tables and the style of both pages.
- `xiangqi/terms.md`: what the words in them mean. It is part of each page.
- `xiangqi/export.py`: from PyTorch to ONNX, which the web app runs.
- `xiangqi/speed_networks.py`: makes the networks of the web app's speed test page. Run it again
  after a change to the network.
- `xiangqi/playouts.py`: random games to compare with the TypeScript engine.
- `xiangqi/benchmark.py`: how fast the rules and the encoding are.
- `xiangqi/training_benchmark.py`: how fast training is.

## How the rules are checked

They are written from [`docs/contract.md`](../docs/contract.md), not translated from the
TypeScript engine, so that the two check each other:

- every case in [`shared/fixtures/`](../shared/fixtures/README.md), also mirrored and with the
  colors swapped;
- random games: both play the same ones, and after every move the FEN, check, repetition count,
  result, all legal moves and the encoding must be the same. CI compares about 60,000 positions.
  `PLAYOUT_ROUNDS=25 pytest` compares about 380,000.

## Speed

`python -m xiangqi.benchmark` plays 200 random games from the initial position, always the same,
and checks after every move whether the game is over. On one core of the development server that
is about 14,000 moves a second. The TypeScript engine did about 40,000 in similar games there.
Encoding is fast in comparison, at about 110,000 positions a second.
