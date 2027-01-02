# @xiangqi/chess

TypeScript rules of international chess, next to Xiangqi's in `engine/`. The rules are in
[`docs/chess-contract.md`](../docs/chess-contract.md), and the plan in [`docs/chess-plan.md`](../docs/chess-plan.md).

**Status:** PR 1, the rules. Squares, UCI moves, FEN, legal moves in a fixed order, check, attacks and perft. The game state and
records come with PR 2, search and bots with PR 3.

```ts
import { formatFen, initialPosition, legalMoves, parseUciMove, playMove } from '@xiangqi/chess';

let position = initialPosition();
position = playMove(position, parseUciMove('e2e4'));
legalMoves(position).length; // 20
formatFen(position); // 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
```

## Copied from `engine/`, not shared

Chess does not import the Xiangqi engine: the two differ in their innermost parts, and a change in one must not move Xiangqi's
ratings or fixtures (see `docs/chess-decisions.md`). So whoever fixes a bug in one file looks at the matching one here, and says in
the PR "also there" or "not there, because …".

| `chess/`                             | `engine/`                   | Meant to differ                                                          |
| ------------------------------------ | --------------------------- | ------------------------------------------------------------------------ |
| `src/index.ts`                       | `src/index.ts`              | only the rules so far                                                    |
| `src/coords.ts`                      | `src/coords.ts`             | 8 by 8, a1 = 0; UCI moves with a promotion in place of ICCS              |
| `src/pieces.ts`                      | `src/pieces.ts`             | white and black, six kinds; no `pieceName` yet                           |
| `src/internal/codes.ts`              | `src/internal/codes.ts`     | also the codes of promotions and the castling bits, each in one place    |
| `src/internal/geometry.ts`           | `src/internal/geometry.ts`  | rays, knight, king and pawn captures; no palace or river                 |
| `src/internal/board.ts`              | `src/internal/board.ts`     | 15-bit moves; its own undo stack; piece counts; castling, en passant     |
| `src/internal/validate.ts`           | `src/internal/validate.ts`  | one level, not strict and permissive                                     |
| `src/internal/placement.ts`          | `src/internal/placement.ts` | castling and en passant fields                                           |
| `src/fen.ts`                         | `src/fen.ts`                | one strict form: nothing filled in, no report of changes                 |
| `src/position.ts`                    | `src/position.ts`           | `kingSquare`, `castling`, `enPassant`, `capturedBy`; the order of §3     |
| `src/perft.ts`                       | `src/perft.ts`              | `perftDivide` in the order of legal moves, not of the texts (promotions) |
| `test/reference.ts`                  | `test/reference.ts`         | the chess rules; shares no code with `src/`, as there                    |
| `test/cases/*.json`                  | `shared/fixtures/*.json`    | the same header and provenance; FEN cases without `mode` or `canonical`  |
| `test/fixtures.ts`                   | `test/fixtures.ts`          | reads `test/cases/`, not `shared/fixtures/`, and checks each case        |
| `test/random-playout.test.ts`        | same name                   | six starts; make and unmake of every legal move; special moves counted   |
| the other `test/*.test.ts`           | same names                  | chess cases                                                              |
| `test/rng.ts`                        | `test/rng.ts`               | none: same text                                                          |
| `tsconfig*.json`, `vitest.config.ts` | same names                  | none: same text                                                          |
| `package.json`                       | `package.json`              | the name and the description                                             |

Not here: mirror and color swap (`transforms.ts`, `transforms.test.ts`), as a mirror is wrong while castling is possible, and the
network encoding. The game, records, search and bots, and their tests, come with PRs 2 and 3.

## Tests

- **Perft** to depth 4 for six published positions, in `test/cases/perft.json` with their source.
- **Random games** from the same six against `test/reference.ts`, a slow generator of its own: the same legal moves in the same
  order, the same check, the FEN read back, and make and unmake of every legal move restoring everything, piece counts included.
  Half of the time a game plays a special move if there is one, and the test fails unless castling, en passant and both kinds of
  promotion were among the legal moves more than 20 times each, and each was played.
- **By hand:** castling, en passant, promotion, the order of moves, and FEN refused with their reasons. The positions of
  `test/cases/movegen.json` were checked with the python-chess library outside the repository, as the plan allows.

The cases stay in `test/cases/` until there is a Python version; then they move to `shared/fixtures/`.
