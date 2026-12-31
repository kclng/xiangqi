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

From Milestone 2, PR 1:

- **Automated browser tests.** The UI was driven by a throwaway Playwright script.
  Decide with the bots, whose cancellation and worker behavior unit tests cannot
  cover, whether a committed browser test is worth the dependency and CI time.
  Gaps today: cancelling the confirm dialogs, moving around the board by keyboard,
  and the browser events that open links and keep tabs in step (what they call is
  tested).
- **To check in Safari on the iPhone,** once PR 2 is deployed. So far only Chromium
  was tested.
  - Pinch and double-tap on the board, the status line and a long move list. Then
    look again at allowing pinch-zoom from the margins.
  - The board and the messages clear of the notch and the home indicator, in both
    orientations; characters centered in their discs.
  - Dragging does not bounce or reload the page. At large text sizes a drag that
    starts on the move list never scrolls the page (`pan-y` with
    `overscroll-behavior: contain`); decide whether that feels right.
  - Share opens the share sheet, and the link opens the same position from Messages.
  - Licenses, opened from the home-screen app, has a way back.
  - Closing and reopening Safari keeps the game; so does the home-screen app.
- **Marking movable pieces before selection:** decide after the iPhone test. Marking
  every own piece would mislead for blocked ones.
- **From Muse's re-review of #5 (at `7460c52`), for the bots PR.** The first two are gaps
  in a rule we promise, so fix them first:
  1. A declined link can still open: if another tab saves a fresh or finished game while
     the question is open, `Controller.openLink` goes round again and no longer asks.
     Ask again only after a yes. Test decline, then change.
  2. `Controller` treats a failed read of storage like an empty one, so it could overwrite
     a game it never saw. Tell them apart, and do not write after a failed read.
  3. Notices around links: a "not being saved" notice survives a save that worked, and
     "updated in another tab" is lost when the sync happens while a link opens.
  4. Sync before Share and before the resign and new-game questions, which can describe
     an old board. Say so when a flip, resignation or new game was dropped.
  5. The "not being saved" notice goes away at the next tap, and saving is only tried
     again at the next change. Consider a lasting notice and a retry.
  6. Re-running only the failed `deploy` job works for one day, as long as its artifact is
     kept. Document it.
  7. Small: the licenses link is 30px high, and hidden on short portrait screens even
     after the game; a link cut inside its last number opens with a wrong move number;
     `shareLink` recognizes a closed share sheet only by `DOMException`;
     `formatSession` runs outside the `try` in `#save`, which matters once provenance has
     content; startup reads and writes storage further apart than the README's "few
     milliseconds"; decision 4 does not mention that each tab keeps its own orientation.
- **Bots PR:** consider drag to move and stronger tap feedback. Selection is the only
  confirmation of a tap today.
- **Android home screen:** no `maskable` icon, so the launcher may trim the disc's rim, and
  the splash screen is light even in dark mode. Low priority, iPhone first.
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
