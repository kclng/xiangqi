# Follow-ups

Review notes and deferred items, by the PR or milestone that should pick them
up. Each is either folded into that PR or deferred again there, with the
reason. Remove an item once it is done.

## Milestone 2 (web app)

From PR 2b:

- **Transposition table and Zobrist hash**, only for looking deeper than 6 plies. The iPhone is
  fast enough without. Repetition does not need a hash: it uses the exact `positionKey`.

From Milestone 2, PR 3:

- **Measure code-veryhard on the iPhone.** Depth 7 takes 1 to 25 s a move on the server, and
  once more than 35 s. code-hard (depth 5) was usually under 0.2 s on the iPhone (Kevin,
  2027-01-01), 2 to 3 times faster than the server. On a slow phone the 60 s cap may cut a
  search short, and then code-veryhard plays the best move of depth 6.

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
  - Tapping the other side's pieces shows where they can go, clearly different from one's own
    moves. The box with the last move is easy to read in both languages.
  - Learning mode: the bar moves smoothly, hints come quickly, choosing another bot does not
    zoom the page, and the purple marks are easy to tell from the others.
  - The new game dialog fits in both orientations, and undo takes back a full round.
- **Marking movable pieces before selection:** decide after the iPhone test. Marking
  every own piece would mislead for blocked ones.
- **Browser test gaps:** declining to open a link or to resign, moving around the board by
  keyboard, and the browser events that open links and keep tabs in step (what they call
  is tested).
- **A link cut inside its last number** opens with a wrong move number. That changes little:
  only the numbering of the moves.
- **After the iPhone test, decide:**
  - whether code-beginner is easy enough for a casual player. If not, raise `HURRY` in
    `web/src/brain.ts`;
  - whether a linked position can be played against a bot (it always opens as a game
    between two people now);
  - whether to show how far a bot has got while it thinks (`search` would need a callback
    after each depth);
  - drag to move and stronger tap feedback. Selection is the only confirmation of a tap.
- **Android home screen:** no `maskable` icon, so the launcher may trim the disc's rim, and
  the splash screen is light even in dark mode. Low priority, iPhone first.
- **Forced-colors mode** (Windows high contrast) is not handled. Low priority.

## Ideas and later plans

- **More for learning mode:** the eye of an elephant, as for the legs of a horse. Saying how good
  the move just played was, as the analysis does. Hints about a fork, a pin or a discovered
  attack: now such moves only count as a check, an attack or a better place.
- **Known limits of learning mode:** at 320×454 the page scrolls by 26 px. The reason for a
  move is worked out on the board after the search, from fixed kinds. It is true, but need not be
  the main point of a deep plan. An exchange is only followed on its own square. On the phone,
  look at the battery: the bar also takes a short search while the bot thinks. A hint does not
  mention that a position has come up before. If time ran out for the bar, it stays pale until
  the next move.
- **Known limits of the analysis:** resigning a won game is not pointed out. At 320×454
  (the smallest iPhone, with Safari's bars) the page scrolls by 34 px during an analysis. A failure, the
  "not saved" warning and a long verdict together may scroll a small screen, and at 320 px
  a very long row of captured pieces is squeezed.
- **Traditional Chinese notation** (炮二平五) for the last move and the move list, in place of or
  next to the coordinates.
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
- **No learned resignation** (Kevin, `docs/decisions.md`, PR 2b decision 3). The policy
  encoding has no resigning. Keep it out of the training targets, too.
- **No resign cutoff in self-play for now** (same decision). Spec §5, Milestone 5
  lists "resign/adjudication thresholds"; leave the resign threshold disabled, so
  self-play games are played until the rules or the ply cap end them. Revisit
  with Kevin only if self-play throughput makes it worth it.
- **Transforming whole games.** The engine has no `mirrorGame`/`colorSwapGame`; the
  game fixture tests do it move by move (contract §2.4). Add them if data
  augmentation needs whole games rather than positions.
- **Runs on the development server** have 4 cores and no GPU, and the server is thrown away after
  a while. Checkpoints have to be saved elsewhere before that, and not in git beyond the limits
  of spec §3.4. Decide where before the first run worth keeping. Proposed: the Releases of a
  separate private repository, if the server can upload there.
- **For the network** (reviews of Milestone 3, PRs 1 and 2):
  - Leave out moves that are not legal in a way that also works with 16-bit numbers.
  - The last four planes have the same value everywhere. The value gets them a second time, right
    before its last layers. The policy only gets them through the tower. Check in training that it
    uses them, above all 15 and 16, which are rarely set. If not, add them to the scores of the
    policy directly: only 360 more weights.
  - Batch normalization plays with averages from training, and they are off if the positions of a
    batch are alike. Mix positions from many games, and compare the loss in both modes. If they
    drift apart, try group normalization.
  - In the smallest size, 4×48, a fifth of all weights are in the value. Make it smaller if that size
    is chosen.
  - Squeeze-and-excitation or global pooling (spec §3.3) could help it see the whole board. Compare
    them once there is training, in strength and in time on the phone.
  - A few learned numbers for every square, added after the input layer, would tell the network
    where on the board it is. Now it can only tell from the zeros beyond the edges, and the palace
    and the river matter. It costs almost nothing, and changes neither the encoding nor stored
    data. Compare it once there is training.
  - Other activations and normalization (Kevin's ideas). In the browser on the server, for 6×64:
    - SiLU in place of ReLU: about 5% slower, and no slower in 8 bits. The easiest one to try.
    - Gated blocks (SwiGLU): the gate itself costs next to nothing, so compare at the same number of
      weights. They are mostly known from transformers.
    - Layer normalization over the channels of each square: about 20% slower. It works the same with
      few positions at a time, and in training and play. It makes most sense with a transformer, or
      if batch normalization causes trouble.
  - Dropout in training (Kevin's idea): costs nothing on the phone, as it is off when playing. Try it
    only if the network does worse on games that it has not seen, which is most likely for the value,
    and there first, after the last normalization. Together with batch normalization it can do harm.
    More games, mirroring and weight decay come before it. Its random numbers are part of what
    resuming a run has to bring back.
  - Change one of these at a time. Compare by matches against the plain network with the same time to
    think, since that counts both strength and speed.
  - If it is slow to learn good moves, compare other ways to get to the 8,100 numbers, before the
    training data of Milestone 4 is made (spec §3.3).
  - One function for P(win) − P(loss), in both languages, and the test that a mate in one is worth
    about +1. Both come with the first search that uses a network.
  - Encoding many positions at once in Python, if one at a time turns out to be too slow.
  - Recurrence (Kevin's idea): the network could carry a memory from move to move. The encoding
    and our game records allow it. But every position in a search would need its own memory, and
    training would need whole games in order. An experiment for after the first trained network.
- **Python, small things left as they are:** the tests have no type checks, and `Game.push` takes
  `True` for square 1.
- **Fast training** (Kevin's request, January 2027). Milestone 3, PR 4 built the data format and the
  training loop this way, and `python -m xiangqi.training_benchmark` measures them:

  | On the development server, 4 threads, no graphics card | Positions/s |
  | ------------------------------------------------------ | ----------- |
  | storing finished games, without checking them          | 24,000      |
  | making batches                                         | 237,000     |
  | training 6×64, batches of 1,024                        | 1,510       |
  | the same, exactly repeatable, as real runs are         | 1,330       |
  | the same, in bf16                                      | 460         |

  Measured once. The batches came from data so small that it stays in the processor's cache, so that
  is the best case. It is still far faster than training, so nothing needs to load in parallel here.
  bf16 stays off on this processor, which has no instructions for it. A position took 228 bytes in games between our bots, and 270 in
  random games, which have more legal moves.

  - On a graphics card with 12 GB, leave about 4 GB to training itself (the network, the optimizer,
    what it keeps for the backward pass, CUDA). The other 8 GB hold about 30 million positions.
    Today all data has to fit there. More than that has to stay in the computer's memory and be
    copied a batch at a time, which is not built.
  - On the first graphics card, run the tests and the benchmark before a long run. The test that a
    run which was stopped ends with the same weights then also runs there. Keep bf16 if it is faster, and
    see what exact repeating costs there. Nothing goes below bf16 in training (Kevin).
  - `torch.compile` added 7 to 9% on the server, measured once. Try it on a graphics card. Save the
    network itself then, and not its compiled wrapper, whose weights have other names.
  - For self-play: many games in one process, with one batch of positions for the network from all of
    them. On the CPU the network is the slow part: about 2,600 positions a second on two cores with
    ONNX Runtime (batches of 8 to 256), against 14,000 on one core for the rules. With a graphics
    card it will probably be the Python rules, but that is not measured. Then port move generation
    first.
  - For the phone:
    - Try 8 bits once a network is trained, and compare strength. The ranges have to come from many
      positions of all kinds: the eight from one opening in `speed_networks.py` are only enough to
      measure speed. Try other ways to set them than the largest and smallest number, too.
    - Faster WebAssembly instructions (relaxed SIMD) would need our own build of ONNX Runtime.
    - WebGPU needs a larger runtime: in onnxruntime-web 1.31.1, 28.7 MB in place of 14.8 MB. We have
      not measured whether it is faster for networks as small as ours.

- **Is policy, value and tree search the best approach?** (Kevin's question, January 2027.) Kevin is
  not convinced, so we begin with C and compare the others with it, one at a time (`docs/decisions.md`):
  - **A. Policy and value, with tree search** (spec §3.3, as built). What the network learns from games
    or a teacher knows nothing of the search. Only self-play teaches it that, as the visits of the
    search become what the policy learns, and even then only in part.
  - **B. A value for every move** (Q), and play the best one. It needs a teacher that scores every
    move: a finished game only says how the played one turned out. The format can hold a chance for
    each move, but not yet a score. It needs one evaluation for each position, no search.
  - **C. Only the policy**, and play its first choice. The simplest and fastest: no value to learn by
    heart, and no search to build. Learning from games, it copies their players. To get better than
    they are, it needs a teacher or reinforcement learning on results.
  - **D. Only the value**, and play the move to the best next position. That is about 28 evaluations for
    each position, one for every legal move.
  - B and C can be trained with the same body and data as A. C is A's policy, except that here
    the value also shapes the body: so train once with `value_weight` 0 as well.
  - To read first: "Amortized Planning with Large-Scale Transformers: A Case Study on Chess"
    (arXiv 2402.04494) compares B, C and D for chess without search. We only know summaries of it so
    far. They say that B came out best, but with many more examples, and not clearly with equally many.
  - Compare by matches, at the same time for each move and not only with one evaluation each: how
    much the search adds for its time is the question. Milestone 4 can do this, before self-play.
- **Measuring strength** (Kevin's question, January 2027). Agreed with Kevin, for the next PR:
  - One rating like Elo, from matches, with code-medium fixed at 1000 for good. Every opening is
    played twice with the sides swapped. A rating belongs to a network with its search settings, and
    always comes with its margin of error.
  - The bots of the app are too far apart to measure with: code-easy scored 98% against code-beginner,
    and code-medium 92% against code-easy (60 games each). So there will be many more, only for
    measuring and not in the app (Kevin). The same search with other settings: depth, temperature, and
    how often it plays a random or a greedy move, or looks one move deeper. A few games say:
    - Depth 1½ (each move at depth 1 or 2, by chance) lies between 1 and 2, about 90 points above the
      one and 165 below the other (88 games each). So a mixed depth makes even steps.
    - From depth 2 to 3 is a large step, which needs more than one between.
    - Random moves, 5 to 40% of the time, make smaller steps down (12 to 14 games each, so not sure).
      Greedy moves cost far more: with 20% of them, depth 3 lost all 12 games.
  - Measure all of them against each other once, choose about ten at 100 to 200 points apart, and then
    never change them or their ratings.
  - The same bots can play a first dataset (Kevin), if Milestone 4 decides so. Games between different
    levels have more kinds of positions and mistakes than those of one bot. A stronger bot can then
    say the best move for each position, so that the network does not learn the mistakes.
  - They all judge positions in the same way, so they share their blind spots. A network can be better
    or worse against them than against others.
  - Quick tests at every checkpoint, without matches: forced mates, what its moves lose compared with
    a much deeper search, and how well its chances to win fit the results.
  - Once networks beat code-veryhard, a stronger opponent, such as Pikafish with little time to think,
    after a look at its license.
  - It says nothing about ratings of people. That would take rated games against people, where a bot
    is allowed.
- **Comparing runs** (Kevin, January 2027; `docs/decisions.md`). Proposed:
  - **Two networks on the same new games:** take the difference for each game, and draw whole games again
    and again (bootstrap). Positions of one game are much alike, so to count them one by one makes a
    result look surer than it is. Wilcoxon's signed-rank test over the games as a second opinion.
  - **Matches:** the same, with the two games of an opening as one. A binomial test does not know draws,
    or that the two belong together.
  - **Two ideas:** each with several seeds, and an exact permutation test over the runs. Three seeds for
    each can never give less than p = 0.10 (both sides), four 0.03 and five 0.008. So five.
  - One main measure for each test, chosen before. Among many, one always looks good by chance.
  - A first try, with one seed each (6×64, 1,000 steps): only the policy against policy and value. On 52
    new games, the first has a lower policy loss by 0.038 (95%: 0.022 to 0.056). Yet they drew their
    match at 50% (124 games; 42 to 57%). Against code-beginner, they scored 12% and 2% (102 and 106
    games), and against the search at depth 1, 0.5% and 2.9% (192 each). So a lower loss did not
    mean stronger play here, and one opponent alone can mislead.
- **Training, left for when it is needed:** weights for single positions, the scores of a teacher
  next to its chances, clipping gradients if the loss ever jumps, and a place for match results in
  the report.
- **From the last review of Milestone 3, PR 4,** for the next PR:
  - Two files can have the same game with different chances or sources. The first one wins today,
    without a word. Prefer the one that says more, and say so. Look for games twice also if there is
    only one file.
  - After a file takes the place of the old one, sync the folder too, where the system can. Write
    `previous-checkpoint.pt` like all other files.
  - Going on with a run should not fail because `run.json` or `log.jsonl` is missing. Keep `every` for
    each part of a run.
  - Settings: refuse 1.5 steps, and `True` for a number.
  - In a report, a loss of exactly 0 and a run without anything to measure should say so.
  - Simplify: an `IntEnum` for the kinds of findings, one function that writes a source as text, and
    one that picks the logits of legal moves.
- **Dependabot and `training/constraints.txt`:** an update of one of our packages can need others
  than the file has. Then a test fails, and `training/tests/constraints.py` says how to make it again.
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

  What was measured since is under "Fast training".
