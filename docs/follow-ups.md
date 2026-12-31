# Follow-ups

Review notes and deferred items, by the PR or milestone that should pick them
up. Each is either folded into that PR or deferred again there, with the
reason. Remove an item once it is done.

## Milestone 2 (web app)

From PR 2b:

- **Search API for the bot worker.** Decided in PR 2b: search drives one mutable
  `Track` (`engine/src/internal/track.ts`, make/unmake with full adjudication),
  not `GameState` or `legalMoves`/`playMove`. `Track` is internal for now. Export
  a thin wrapper together with the alpha-beta bot that uses it, so its shape
  (move ordering, when to skip the mate test at leaves) comes from a real caller.
  `Track.make` judges every node in full (mate test, position key, repetition
  scan), so expect to split it: search needs a `make` that skips the mate test
  where it already generates moves. The measured 4 µs per node is on a server
  CPU; measure on the iPhone before setting search budgets.
- **`GameState` conveniences**, once the UI shows what it needs: a `ply` getter
  (`moves` builds a new array on each access), and whether the method
  `game.legalMoves()` and the function `legalMoves(position)` are too easy to mix up
  (the function ignores the end of the game).
- **Zobrist hash**, only if alpha-beta gets a transposition table. Repetition does
  not need one: it uses the exact `positionKey`.

From the PR 1 review, deferred at the time:

- Dependabot for npm and GitHub Actions, grouped, so the pinned action SHAs and
  caret ranges do not go stale.

From Milestone 2, PR 1:

- **Automated browser tests.** The UI was driven by a throwaway Playwright script.
  Decide with the bots, whose cancellation and worker behavior unit tests cannot
  cover, whether a committed browser test is worth the dependency and CI time.

  Gaps today: cancelling the confirm dialogs, and moving around the board by
  keyboard.

- **For PR 2:** file letters and rank digits along the edges of the board (decided by
  Kevin), since the move list cannot be followed without them; a link to `licenses.md` in the app; `theme-color`, a description, a
  home-screen icon and manifest in `index.html`; and saved games stored with
  `toGameRecord`, not as the session's list of `GameState`s.
- **To check in Safari on the iPhone (PR 2):** pinch and double-tap on the board, the
  status line and a long move list; the board clear of the notch and the home
  indicator in both orientations; characters centered in their discs; and that
  dragging does not bounce or reload the page. So far only Chromium was tested.
- **From Muse's follow-up review of #4 (at `f09e179`), for PR 2:**
  1. Name the square in the selection announcement ("Red soldier on a3 selected, 1
     legal move"). Going from one soldier straight to another with as many moves
     leaves the text unchanged, so it is not read out again.
  2. After the iPhone test, look again at allowing pinch-zoom from the margins, and at
     marking movable pieces before selection (marking every own piece would mislead
     for blocked ones).
  3. Add markup tests for the selection live region, Flip's `aria-pressed`, the board's
     group label, and the move list's `start` and "…" cell.
  4. The web build check in `scripts/smoke-dist.mjs` only sees double-quoted `src` and
     `href`, does not check that the files exist, and would reject a legitimate
     external link. It checks license headings, not the full text.
  5. In portrait layout only the top and bottom insets are subtracted. A landscape
     window under 560px wide with a notch at the side would use that layout.
  6. At large text sizes, a drag that starts on the move list never scrolls the page
     (`pan-y` with `overscroll-behavior: contain`). The status line and margins still
     do. Accepted for now, like the board; check it on the iPhone.
- **Bots PR:** consider drag to move and stronger tap feedback. Selection is the only
  confirmation of a tap today.
- **Forced-colors mode** (Windows high contrast) is not handled. Low priority.

## Milestone 3 and later (training)

- **No learned resignation** (Kevin, `docs/decisions.md`, PR 2b decision 3). Keep
  resigning out of the policy encoding and the training targets when the
  encoding is frozen in Milestone 3.
- **No resign cutoff in self-play for now** (same decision). Spec §5, Milestone 5
  lists "resign/adjudication thresholds"; leave the resign threshold disabled, so
  self-play games are played until the rules or the ply cap end them. Revisit
  with Kevin only if self-play throughput makes it worth it.
- **Transforming whole games.** The engine has no `mirrorGame`/`colorSwapGame`; the
  game fixture tests do it move by move (contract §2.4). Add them if data
  augmentation needs whole games rather than positions.
- **Self-play speed: starting point for Milestone 3** (agreed with Kevin; the
  choice itself waits for the benchmark at the spec §3.1 decision gate).
  Simulation and inference are coupled, so design them together:
  1. Fix a batched interface first: many games run in parallel, search hands over
     positions and gets evaluations back, and nothing else knows what is behind it.
  2. Write plain Python first. It has to pass the shared fixtures, and it is the
     check for any faster version.
  3. Measure move generation, search, encoding and GPU time separately, then
     choose. Leaning C++ for the whole self-play loop (it could also compile to
     WebAssembly for the web app); Numba if only move generation or encoding is
     slow.
  4. For supervised training, look at data loading, encoding and mirroring, then
     mixed precision and `torch.compile`; the training step is already compiled
     GPU code.
