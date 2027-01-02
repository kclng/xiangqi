# Chess decisions

Decisions about chess that `docs/chess-plan.md` does not settle, newest last. Kevin ratifies them, often softly: then they can still
change. Open points from review are here too. Xiangqi's decisions stay in `docs/decisions.md`.

## The trial, 2027-01-01

Soft-ratified by Kevin, 2027-01-02: what the trial found for PRs 5 and 6. None of it changes how Xiangqi looks or
plays.

1. **The ratings move into each game's `#game`.** `bots.ts` stays where it is, and takes them from there, so `evaluation/` compares
   them as before. Chess has none yet, and the dialog then also leaves out "(rating: +100 wins 64%)".
2. **The stopwatch moves from `brain.ts` into a shared file.** The worker needs it for both games, and `brain.ts` is Xiangqi's.
   `brain.ts` exports it as well, so no test changes.
3. **The board's sizes become variables in `style.css`:** the number of files and ranks, and from them the shape of the board and
   the grid of buttons. The chess page only sets the variables. In the trial, its own styles came before `style.css` and lost, so
   they needed more specific selectors.
4. **`Board.tsx` and `#view` share the board's geometry through a small file of its own** (`CELL`, `center`, `Ring`). In the trial,
   the drawings imported it from `Board.tsx`, which imports them: that works, but is a loop.
5. **`mistakeText` gets the position before the move,** to name the better move: `Nf3` needs it. Without one it writes the UCI text,
   so the old test stays as it is.
6. **The session gets `choices`:** the moves with the same squares, of which the player has to choose one, and an action `choose`.
   Xiangqi never has more than one. The real question for a promotion comes with PR 7.
7. **The chess page needs its own `licenses.txt`:** its footer links to one.
8. **The box says what became of the pawn** after a promotion: in the trial it said "Knight a7 → a8". For PR 7.

## Review of the design, 2027-01-02

Three agents reviewed the trial and the plan for what chess and Xiangqi share. Agreed by Kevin, 2027-01-02, and written into the plan:

1. **The order of legal moves** is by the from square, then the to square, each by its name as text (file, then rank), then promotion
   to queen, rook, bishop, knight. That is Xiangqi's ICCS order, and not the order of Xiangqi's links, which go by square number.
   Chess links use the order of the legal moves.
2. **PR 1 is smaller:** the generator of captures and the hash move to PR 3, the only one that needs them. Repetition compares exact
   keys, as in Xiangqi.
3. **A match between two levels stops early** once one bot has 65 points, or can no longer reach them.
4. **Smaller points in the plan:** an opening is 8 plies, with the first four fields of the FEN as the key for repeats, and not
   mirrored; `playMove` refuses every move at a counter of 100; the names to export are listed once.

Also from the review, and agreed:

5. **Rules and search are copied, not shared.** Importing from `engine/` would bring all of it into the chess build, and a common
   package would serve only chess until after PR 9. `random.ts` and the checks of records are copied word for word. The parts of the
   search that any game has go into a file of their own, marked "same text" in `chess/README.md`, so that one core can come later.
6. **Ratings for chess** make `evaluation/` take the game as a setting, rather than copying it.

Open points for PRs 5 and 6, from the same review:

- One table per game for how a game ends (`ENDS: Record<GameReason, …>`), in place of `DRAWS`, `winText` and `CHINESE_ENDS`, so
  that a missing reason fails the type check.
- `captured` becomes shared code again, from `capturedBy` on each move, with the order of value as each game's data.
- The graph of the analysis still says "Red" and "Black" (`Review.tsx:294`), and some comments say soldier.
- The board and `targets` learn what a move captures, so that en passant shows as a capture (PR 7 has it already).
- Chess's stubs for learning mode shrink to what the shared code uses; `RATINGS` has the same type in both games; `pieceName` is
  shared.

## Scripts, 2027-01-02

Decided by Kevin, 2027-01-02, during PR 1:

1. **Chess may change `scripts/`** where chess needs it. `scripts/smoke-dist.mjs` now also loads the built chess package, and the new
   `scripts/same-page.mjs` (`npm run same-page`) builds `main` and the branch and compares every file of `web/dist` outside
   `web/dist/chess/`. It fails if one differs; with `--list` it only lists them, for PRs 5 and 6. `scripts/browser-test.mjs` stays
   Xiangqi's until PR 4, as the plan says.

## From Muse's review of PR 1, 2027-01-02

Ratified by Kevin in chat on 2027-01-02, as Muse's re-review of PR 1 reports:

1. **The refusals of a FEN are a complete list** (`docs/chess-contract.md` §4.2): every other FEN in the right form is accepted, also
   when no game could reach it, such as a triple check or two bishops on one color with all 8 pawns. That is how Xiangqi's
   contract does it (§3.2). Stricter checks could refuse such positions, but whether a position can be reached has no simple rules,
   and the rules of play are defined for all of them. Test cases show such positions accepted.

## Muse's review of PR 2, 2027-01-02

Merge go, no blocking findings (Muse, at `500bc4b`). The minor notes, folded into the first commit of PR 3:

1. **`tryMake` and `judgeHistory` before search:** `tryMake` now refuses once the game is over, and `judgeHistory` says that it
   is only for a side with a legal move, so that search judges mate and stalemate first.
2. **Tests that were missing:** a Track copied and then taken back past the copy; a stalemate that also has too few pieces (it is
   a stalemate); each rule of the game against the ply cap on the same move.
3. **Contract wording:** the exception to versioning is said once and closed; at a counter of 100 the first rule of §5.2 decides,
   so a mate there is a mate; `+` and `#` go by the board alone, and a draw adds or removes nothing.
4. **Smaller:** no history of checks in the Track, as there is no perpetual check; README rows for the new tests; ESLint refuses
   a dynamic import of `chess/dist` too; move names take the promotion letters from the one table in `codes.ts`.
