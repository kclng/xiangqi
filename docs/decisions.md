# Decisions log

Decisions Kevin has ratified, newest last. Rules decisions are also written
into [`contract.md`](contract.md); this log records when and where each was
made. The spec's own log (§8 of
[`claude-spec-handoff-v4.md`](claude-spec-handoff-v4.md)) covers decisions
made before implementation started.

## Milestone 1, PR 1 (#1), 2026-12-31

- Node 26 (Active LTS), pinned by major version in `.nvmrc`; `engines` is
  `>=26 <27`.
- ESLint + Prettier with recommended configs only.
- No-capture counter resets on captures only; a third repetition takes
  precedence over the 120-ply draw; FEN halfmove above 120 is rejected and 120
  is a finished game (contract §5.2).
- Permissive FEN skips realism checks but never accepts an unplayable
  position; a board-only FEN gets `w 0 1`, reported (contract §3).

## Milestone 1, PR 2a (#2), 2026-12-31

1. **`playMove` refuses any move once the halfmove counter is 120.** The game
   is already drawn by the no-capture rule, and no FEN can hold 121.
   `legalMoves` still lists the board moves there, so checkmate and stalemate
   detection and perft are unaffected. Declaring the draw is the game state's
   job (PR 2b).
2. **The flying general in `isSquareAttacked`** counts only when the square
   holds the other side's general. A general does not attack empty squares
   along an open file, because it cannot move there.
3. **`FenError.code`** names the reason a FEN was rejected (for example
   `check` or `palace`). It is an engine convenience, not part of the contract,
   which fixes only accept or reject; fixtures do not compare it.
4. **Fixtures for move generation, FEN, perft and transforms** ship with the
   code that implements them (PR 2a). Game-state fixtures ship with PR 2b.
