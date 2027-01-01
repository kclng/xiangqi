# @xiangqi/engine

TypeScript Xiangqi rules core, shared by the web app and used as the
reference for the training pipeline's own implementation.

**Status:** Milestone 1 complete. Board, FEN (strict and permissive), legal
move generation, check and attack detection, mirror/color-swap transforms,
perft, game state with `house-v1` adjudication (repetition, perpetual check,
no-capture, ply cap), and game records. Milestone 2 adds an alpha-beta search and two
simple bots.

## Playing a game

`GameState` is the API the web app and bots use to play moves. It is immutable:
every change returns a new game.

```ts
let game = GameState.start(); // or GameState.start(position, { plyCap: 300 })
game = game.applyMove(parseIccsMove('h2e2'));
game.legalMoves(); // [] once the game is over
game.status; // { result: 'ongoing', reason: null }

const json = JSON.stringify(toGameRecord(game, { source: 'web-app' }));
game = readGameRecord(JSON.parse(json)); // validates and replays
```

| Member of `GameState`                     | What it does                                                         |
| ----------------------------------------- | -------------------------------------------------------------------- |
| `GameState.start(position?, { plyCap? })` | a new game; it may already be over (contract §5.3)                   |
| `applyMove(move)`                         | the next game; throws `RangeError` if illegal or the game is over    |
| `legalMoves()`                            | the moves that may be played now; empty once the game is over        |
| `resign(color)`, `agreeDraw()`            | end the game by resignation (either side, any turn) or agreement     |
| `status`, `result`, `reason`, `isOver`    | the outcome (contract §4); `status` is typed as the valid pairings   |
| `position`, `initialPosition`, `moves`    | the current and starting `Position`, and the moves between them      |
| `inCheck`, `occurrences`, `plyCap`        | check; how often the current position has occurred; the cap in force |

| Records (contract §6)            | What it does                                                               |
| -------------------------------- | -------------------------------------------------------------------------- |
| `toGameRecord(game, provenance)` | the record as a plain object, ready for `JSON.stringify`                   |
| `readGameRecord(value)`          | the `GameState` a parsed record describes; throws `GameRecordError` if bad |

A `GameState` does not hold provenance, so `readGameRecord` does not return it:
when loading and saving a game, keep `record.provenance` and pass it to
`toGameRecord` again. `toGameRecord` copies it one level deep, so nested objects
stay shared.

To undo a move, keep the earlier `GameState`, or replay fewer moves.

## Search and bots

```ts
const { move, score, line } = search(game, { depth: 4 });
search(game, { depth: 6, shouldStop: () => performance.now() > deadline });
search(game, { depth: 4, temperature: 5, random: randomFor(game, seed) });
```

| Function                               | What it does                                                       |
| -------------------------------------- | ------------------------------------------------------------------ |
| `search(game, { depth, shouldStop? })` | the best move `depth` plies ahead, with its score and line of play |
| `greedyMove(game, random)`             | a move that wins at once, or takes the most valuable piece         |
| `randomMove(game, random)`             | any legal move                                                     |

- **Scores** are for the side to move, in hundredths of a soldier. A forced win in n
  plies is `WIN_SCORE - n`, a forced loss `n - WIN_SCORE`, a draw 0. `isForced(score)`
  tells forced results from evaluations.
- **Repeatable.** Without a stop, the same game and depth give the same result on any
  device. All randomness comes from the caller. `randomFor(game, seed)` gives numbers that
  depend only on the seed and the position with its move counters, so a game can be
  replayed, or resumed after a reload or an undo, with the same choices. A position link
  keeps the numbers too, but not the earlier moves that count for repetition.
- **Temperature** makes the search vary its moves. At the default 0 it plays the best move.
  Above that, a move is chosen with a probability proportional to
  `exp(score / temperature)`: at 5, a move that is 5 hundredths of a soldier worse is
  chosen about a third as often. A forced win is never passed up, and a forced loss is
  chosen only when nothing else is left. `score` is always the chosen move's real score.
- **The game so far counts.** A search from a `GameState` sees repetition, perpetual check
  and the no-capture draw coming, with the same code that decides real games.
- **Stopping.** `search` blocks until it is done, so the web app runs it in a worker.
  `shouldStop` is for time limits: the search ends with the last depth finished. If even
  depth 1 was not, which takes a made-up position, it plays the greedy bot's move and
  reports depth 0. Killing the worker is how to cancel.

How it works (`src/internal/alphabeta.ts`): iterative deepening to a fixed depth. Then only
captures are followed, or every move when in check, so that no exchange is cut off half
way. The best line so far, captures, killer moves and the history heuristic decide which
moves to try first. The evaluation (`src/internal/evaluate.ts`) is material plus a bonus
for each piece's square, in numbers written for this project. A stalemate is not seen once
only captures are followed.

There is no transposition table, so no Zobrist hash either. Time per move on the
development server, three processes at once, in positions 10 to 60 plies into games played
at depth 3 from random openings:

| Depth | Median | Slowest | Positions |
| ----- | ------ | ------- | --------- |
| 5     | 0.2 s  | 1.6 s   | 57        |
| 6     | 1.9 s  | 12.9 s  | 46        |

A temperature needs no extra searches: every first move gets a random bonus from the Gumbel
distribution, scaled by the temperature, and one search finds the highest sum. That chooses
exactly as described above. It visits about 3% more positions at 5 to 25, and fewer at very
high temperatures. What it costs in strength, at depth 3 against the same bot at
temperature 0:

| Temperature | Points won | Games | Different first 6 plies, from 40 seeds |
| ----------- | ---------- | ----- | -------------------------------------- |
| 3           | 47%        | 57    | 29                                     |
| 5           | 48%        | 111   | 36                                     |
| 10          | 34%        | 112   | 39                                     |
| 25          | 20%        | 65    | 40                                     |

Give or take 5 points for 110 games, 6 for 60.

## Positions

| Function                                 | What it does                                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `parseFen(text, { mode })`               | `{ position, normalizations }`; throws `FenError` (contract §3)                                    |
| `formatFen(position)`                    | canonical FEN                                                                                      |
| `initialPosition()`                      | the starting position                                                                              |
| `legalMoves(position, color?)`           | board-legal moves for the side to move, or for `color` as if it were its turn, sorted by ICCS text |
| `isLegalMove(position, move)`            | true if `move` is in `legalMoves`                                                                  |
| `playMove(position, move)`               | the next position; throws `RangeError` if illegal                                                  |
| `sortMoves(moves)`                       | sort in place into canonical (ICCS text) order; validates                                          |
| `positionKey(position)`                  | repetition identity: equal keys mean the same board and side                                       |
| `isCapture(position, move)`              | true if the mover's piece lands on an opponent piece                                               |
| `isInCheck(position, color?)`            | check, including facing generals                                                                   |
| `isSquareAttacked(position, square, by)` | whether `by` could capture on `square`                                                             |
| `mirrorPosition`, `colorSwapPosition`    | contract §2.4 transforms (also `mirrorMove`, `colorSwapMove`)                                      |
| `perft(position, depth)`, `perftDivide`  | leaf counts for move-generation checks                                                             |

`Position` is immutable: `sideToMove`, `halfmove`, `fullmove`, `pieceAt(square)`,
`pieces()`, `generalSquare(color)`, `equals(other)` (full equality, counters
included; not repetition identity, which is `positionKey`), and `Position.fromPieces` for building one
directly. Every `Position` is _playable_: `fromPieces` runs the same checks as
permissive FEN parsing, so movement is always defined.

A `Position` knows the board rules only, so its functions are **board-legal**.
Whether a game is over by repetition or the no-capture rule is the game
state's job. `playMove` refuses only what a FEN could not represent: a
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

`src/internal/track.ts` holds the adjudication: a mutable board plus the history
`house-v1` needs, with `make`/`unmake`. `GameState` wraps one and never changes
it. Applying a move copies the history, which is cheap at human speed but not
per search node; search and record replay drive a single `Track` instead. Search uses
`tryMake`, which skips the test for a legal reply, and asks `judgeHistory` itself. Repetition compares exact position keys, not hashes, so a collision
can never decide a game.

### Tests

- `shared/fixtures/*.json`: perft counts (published), FEN accept/reject cases,
  legal-move and check cases, transforms, whole games and game records. Shared
  with the Python implementation.
- `test/random-playout.test.ts`: 120 seeded random games in which the engine
  must agree, at every ply, with an independent slow reference generator
  (`test/reference.ts`) on legal moves and check.
- `test/game-playout.test.ts`: 400 seeded games, half of them biased towards checks and
  repetition, in which the status must match a naive reference adjudicator after
  every ply, and `unmake` must restore the game exactly.
- `test/search.test.ts`: scores must equal those of a plain minimax without pruning, in
  chosen positions (repetition, perpetual check, the no-capture draw) and in random ones.
  The minimax plays on the public API but shares the evaluation and the rule for where to
  stop looking, so it proves the search, not that those two are wise. The evaluation has
  its own tests. Also forced wins, stopping, repeatability and the temperature formula.
- `test/bots-match.test.ts`: seeded matches in which each bot must clearly beat the one
  below it.

## Neural network

What a network sees and answers, as in contract §7. The training code has its own version.

- `encode(game)` gives the current position as a `Float32Array`. With an array and an offset, it
  writes there, so that several positions can go to the network at once.
- `policyIndex(move, side)` and `policyMove(index, side)` go from moves to policy numbers and back.
- `valueIndex(result, side)` says which of win, draw and loss a result is for `side`.

## Error convention

Functions that take untrusted input validate it and throw a built-in error.
The error class follows the **kind of input**, not the kind of problem:

- input given as **text** (a square name, an ICCS move, a FEN): any
  problem throws `SyntaxError`;
- input given as **numbers or objects** (a file or rank, a square index, a
  `Move`): any problem throws `RangeError`.

So the same problem can raise either class. A move with identical from and to
squares throws `SyntaxError` from `parseIccsMove('e0e0')`, and `RangeError`
from `formatIccsMove({ from: 4, to: 4 })`. Tests check both.

The FEN parser keeps this split: it throws `FenError`, a `SyntaxError`
subclass with a `code` saying which check failed, so `instanceof SyntaxError`
checks keep working. `readGameRecord` takes an already-parsed object, so it
throws `GameRecordError`, a `RangeError` subclass whose `field` names the field at
fault (a convenience, like `FenError.code`); `JSON.parse` itself throws
`SyntaxError`. Acting on a finished game also throws `RangeError`. Internal hot paths (move
generation, perft, search) may use unchecked variants on trusted data.

```sh
npm test -w @xiangqi/engine
npm run build -w @xiangqi/engine
```
