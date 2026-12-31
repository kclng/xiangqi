# @xiangqi/engine

TypeScript Xiangqi rules core, shared by the web app and used as the
reference for the training pipeline's own implementation.

**Status:** Milestone 1, PR 2a. Board, FEN (strict and permissive), legal
move generation, check and attack detection, mirror/color-swap transforms and
perft. Game state and adjudication (repetition, perpetual check, no-capture,
ply cap) arrive in PR 2b.

## API

| Function                                 | What it does                                                    |
| ---------------------------------------- | --------------------------------------------------------------- |
| `parseFen(text, { mode })`               | `{ position, normalizations }`; throws `FenError` (contract §3) |
| `formatFen(position)`                    | canonical FEN                                                   |
| `initialPosition()`                      | the starting position                                           |
| `legalMoves(position)`                   | board-legal moves for the side to move, sorted by ICCS text     |
| `isLegalMove(position, move)`            | true if `move` is in `legalMoves`                               |
| `playMove(position, move)`               | the next position; throws `RangeError` if illegal               |
| `sortMoves(moves)`                       | sort in place into canonical (ICCS text) order                  |
| `isCapture(position, move)`              | true if the mover's piece lands on an opponent piece            |
| `isInCheck(position, color?)`            | check, including facing generals                                |
| `isSquareAttacked(position, square, by)` | whether `by` could capture on `square`                          |
| `mirrorPosition`, `colorSwapPosition`    | contract §2.4 transforms (also `mirrorMove`, `colorSwapMove`)   |
| `perft(position, depth)`, `perftDivide`  | leaf counts for move-generation checks                          |

`Position` is immutable: `sideToMove`, `halfmove`, `fullmove`, `pieceAt(square)`,
`pieces()`, `generalSquare(color)`, `equals(other)` (full equality, counters
included; not repetition identity), and `Position.fromPieces` for building one
directly. Every `Position` is _playable_: `fromPieces` runs the same checks as
permissive FEN parsing, so movement is always defined.

A `Position` knows the board rules only, so its functions are **board-legal**.
Whether a game is over by repetition or the no-capture rule is the game
state's job (PR 2b), and the game state is the API the web app and bots should
use to play moves. `playMove` refuses only what a FEN could not represent: a
move after a halfmove counter of 120, or a Black move at fullmove 999,999.

Two more behaviors worth knowing (ratified in
[`docs/decisions.md`](../docs/decisions.md)):

- `isSquareAttacked` counts the flying general only when the square holds the
  other side's general; a general does not attack empty squares up the file.
- `FenError.code` names why a FEN was rejected (for example `check` or
  `palace`). It is for messages and engine tests; the contract fixes only
  accept or reject, so fixtures do not compare it.

### Internals

Move generation runs on an internal mutable board (`src/internal/`) with a flat
90-square `Int8Array`, precomputed step and ray tables, packed-integer moves and
make/unmake. Legality is "make the move, then test whether the mover's general
is attacked". The public functions copy the board, so a `Position` never
changes. The Python implementation (Milestone 3) only has to match the
behavior, not this structure.

### Tests

- `shared/fixtures/*.json`: perft counts (published), FEN accept/reject cases,
  legal-move and check cases, transforms. Shared with the Python
  implementation.
- `test/random-playout.test.ts`: 120 seeded random games in which the engine
  must agree, at every ply, with an independent slow reference generator
  (`test/reference.ts`) on legal moves and check.

## Error convention

Functions that take untrusted input validate it and throw a built-in error.
The error class follows the **kind of input**, not the kind of problem:

- input given as **text** (a square name, an ICCS move, later a FEN): any
  problem throws `SyntaxError`;
- input given as **numbers or objects** (a file or rank, a square index, a
  `Move`): any problem throws `RangeError`.

So the same problem can raise either class. A move with identical from and to
squares throws `SyntaxError` from `parseIccsMove('e0e0')`, and `RangeError`
from `formatIccsMove({ from: 4, to: 4 })`. Tests check both.

The FEN parser keeps this split: it throws `FenError`, a `SyntaxError`
subclass with a `code` saying which check failed, so `instanceof SyntaxError`
checks keep working. Internal hot paths (move
generation, perft, search) may use unchecked variants on trusted data.

```sh
npm test -w @xiangqi/engine
npm run build -w @xiangqi/engine
```
