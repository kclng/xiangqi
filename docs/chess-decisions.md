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
