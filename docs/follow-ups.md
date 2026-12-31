# Follow-ups

Review notes and deferred items, by the PR or milestone that should pick them
up. Each is either folded into that PR or deferred again there, with the
reason. Remove an item once it is done.

## Milestone 2 (web app)

From PR 2b:

- **Transposition table and Zobrist hash**, only if the search turns out too slow on the
  iPhone. Plain alpha-beta reaches depth 6 in about 2 s on a server. Repetition does not
  need a hash: it uses the exact `positionKey`.

From Milestone 2, PR 3:

- **Measure Hard on the iPhone.** The app shows how long each move took, below the moves
  (on short screens, once the game is over). Depth 5 is a guess from the server. Choose by
  the slowest moves, not the typical ones. A level is only equally strong on every device if
  the 60 s cap never cuts it short. If the iPhone is 2 to 4 times slower than the server,
  depth 6 could take up to about 50 s, so depth 5 is the likelier top level.
- **Allocations in the search** (`placementKey` builds a string for every move), only if the
  iPhone turns out too slow.

From Milestone 2, PR 1:

- **To check in Safari on the iPhone,** once PR 4 is deployed. So far only Chromium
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
  - A bot answers; the page stays usable while Hard thinks. Lock the phone or switch apps
    while it thinks: it carries on afterwards.
  - The new game dialog fits in both orientations, and undo takes back a full round.
- **Licenses of code in the worker** are missing from `licenses.txt`: Vite lists only what
  the page's own script bundles. Today the worker holds nothing but our engine. Solve it
  before ONNX Runtime goes in (Milestone 3), and check it in `scripts/smoke-dist.mjs`.
- **Marking movable pieces before selection:** decide after the iPhone test. Marking
  every own piece would mislead for blocked ones.
- **Browser test gaps:** declining to open a link or to resign, moving around the board by
  keyboard, and the browser events that open links and keep tabs in step (what they call
  is tested).
- **A link cut inside its last number** opens with a wrong move number. That changes little:
  only the numbering of the moves.
- **After the iPhone test, decide:**
  - whether Easy is easy enough for a casual player. Even at depth 1 with temperature 100, the
    search beat Greedy 200 to 0, so a gentler level needs another idea, such as playing
    Greedy's or a random move now and then;
  - whether a linked position can be played against a bot (it always opens as a game
    between two people now);
  - whether to show how far a bot has got while it thinks (`search` would need a callback
    after each depth);
  - drag to move and stronger tap feedback. Selection is the only confirmation of a tap.
- **Android home screen:** no `maskable` icon, so the launcher may trim the disc's rim, and
  the splash screen is light even in dark mode. Low priority, iPhone first.
- **Forced-colors mode** (Windows high contrast) is not handled. Low priority.

## Milestone 2, PR 5 (bot descriptions and small fixes)

- **Describe each bot in the app** (Kevin, 2026-12-31), so that a player does not have to
  guess from its name. Each gets a plain explanation of how it plays and a short, funny
  description in italics. Notes:
  - The new game dialog has one short line per bot now, and just fits a small phone. So
    perhaps show the longer text only for the bot that is chosen.
  - The words belong next to the names in `web/src/bots.ts`.
  - First drafts, for Kevin to change:
    - Random: _Has read the rules. Has not read anything else._
    - Greedy: _Never turns down a free lunch. Never asks why it is free._
    - Easy: _Thinks before it moves. Briefly._
    - Medium: _Saw that coming. Did not see what came after._
    - Hard: _Knows what you are about to do, and is a little disappointed._
    - Person: _Unpredictable. May need snacks._
- **Muse's notes from the re-review of PR 4,** none blocking:
  1. If a silent worker is replaced, the thinking time shown counts only the last attempt.
  2. In the browser test, letting go of held-back answers after an undo can bring a killed
     worker back as the waiting one, so the next move waits 10 s. This cannot happen in a
     real browser. Have `onmessage` in `worker-bots.ts` ignore a request that has ended.
  3. In short landscape, the dialog's padding is 8 px but the sticky answers are offset by
     the portrait value of 14 px, so they may sit 6 px off.
  4. If a tab could not read a game in a newer format and then can, its own unsaved moves
     are replaced, but the notice only says "updated in another tab". It should say that
     the board was replaced, as the other notice does.
  5. If storage stops being readable just while an unreadable game is set aside at the
     start, the "not being saved" warning waits for the next sync.
  6. A worker's answer of `{ id, alive: false }` counts as a sign of life. Check the value.

## Milestone 2, PR 6 (game analysis)

- **Analyze a finished game in the app** (Kevin, 2026-12-31). Step through the moves of a
  played game and see what the computer thinks the score was after each one. Notes for
  whoever picks it up:
  - Most of it exists: the saved game holds every move, and `search` returns a score and
    the line it expects. It would run in the worker, one position after another.
  - Only once the game is over. During a game it would be a hint (decision 5 of Milestone 2,
    PR 4).
  - Scores are for the side to move, so turn them all to one side, and show forced wins
    (`isForced`) as such rather than as a number.
  - To decide: how deep to search, since a long game has over a hundred positions; whether
    to draw a graph, point out the biggest mistakes, or show the better move; and whether
    it works for games between two people as well.
  - Later the network could give a chance of winning, which says more than hundredths of a
    soldier.

## Milestone 3 and later (training)

- **The network bot behind `ChooseMove`** needs a few things the current bots do not: which
  checkpoint to use, loading and warm-up before the first move, and progress for the
  download. Cancelling kills the worker, which would throw away a loaded model. So it will
  want a cancel message that the search checks, and killing only as the last resort.
- **Who played** (bot, settings, seed) is saved next to the game record, not in its
  `provenance`. Put it there once records leave the browser, for example as training data.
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
