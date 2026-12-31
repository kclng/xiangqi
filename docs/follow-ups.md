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

- **Measure code-hard on the iPhone.** Kevin's first test (2026-12-31): code-easy answers
  without a noticeable wait. No times for code-medium and code-hard yet. The app shows how long each move took, next to
  the bot's name. Depth 5 is a guess from the server. Choose by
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
  - A bot answers; the page stays usable while code-hard thinks. Lock the phone or switch apps
    while it thinks: it carries on afterwards.
  - Dragging through the graph of the analysis, and tapping its marks, works and does not
    scroll the page. Note how long the analysis of a long game takes.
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
  - whether code-easy is easy enough for a casual player. Even at depth 1 with temperature 100, the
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

## Ideas and later plans

- **Known limits of the analysis:** resigning a won game is not pointed out. At 320×454
  (the smallest iPhone, with Safari's bars) the page scrolls by 34 px during an analysis.
- **More for the analysis:** the play the search expects after the better move, a chance of
  winning once there is a network, and its opinion next to that of the search.
- **International chess as a second game** (Kevin, 2026-12-31). To be planned, then built,
  while the first real training run is going: after the training setup and the first test
  runs. With limited resources that run will take a while. Until then, this is a rough look,
  not a plan:
  - Stays, with changes in the details: workers, saving, tabs, links, the time limit, seeds and
    temperature, deployment, and the shape of the search, the dialog and game records. Even
    there, colors, coordinates, piece characters and results are different.
  - New: the rules, which are over half of the engine. An 8 by 8 board, all the pieces,
    castling, en passant, promotion, stalemate as a draw, the 50-move rule and too few pieces
    to win. Also its own FEN, piece values and perft tests, whose known counts are public.
  - In the app: a board with squares instead of points, other pieces, a choice when a pawn
    promotes, and the game's name in saves and links.
  - About three PRs for playing against `code-` bots: rules, search, app. The training side
    would need its own encoding, contract and network, but could share the training loop.
  - Better as a second engine next to this one than as one engine for both, so that the
    xiangqi rules and their fixtures stay untouched.
  - The rules, search and app for chess need no training, so they fit in that gap. Its network
    waits until the training has proven itself on xiangqi.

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
