# training

Python + PyTorch pipeline: dataset loading, model definition, training, ONNX export, self-play
and evaluation. See §3.1, §3.3, §3.5 and §3.6 of the
[spec](../docs/claude-spec-handoff-v4.md).

**Status:** the rules are complete. Encoding, network and training come next (Milestone 3).

```sh
python3 -m venv .venv && source .venv/bin/activate   # once; Python 3.12 or later
pip install -e 'training[dev]'                       # once; from the repository root
npm run build -w @xiangqi/engine                     # for the comparison with TypeScript
npm run check:python                                 # format, lint and tests
```

## Files

- `xiangqi/board.py`: squares, moves, positions, legal moves, mirror and color swap.
- `xiangqi/fen.py`: reading and writing FEN, strict and permissive.
- `xiangqi/game.py`: a game under `house-v1`, and how it ends. `push` and `pop` moves.
- `xiangqi/record.py`: game records as JSON.
- `xiangqi/playouts.py`: random games to compare with the TypeScript engine.

## How the rules are checked

They are written from [`docs/contract.md`](../docs/contract.md), not translated from the
TypeScript engine, so that the two check each other:

- every case in [`shared/fixtures/`](../shared/fixtures/README.md), also mirrored and with the
  colors swapped;
- random games: both play the same ones, and after every move the FEN, check, repetition count,
  result and all legal moves must be the same. CI compares about 30,000 positions.
  `PLAYOUT_ROUNDS=25 pytest` compares about 190,000.

## Speed

On one core of a cloud server, about 12,000 random moves a second, with everything that decides
a game. The TypeScript engine does about 40,000 there.
