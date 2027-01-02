# Follow-ups

Review notes and deferred items, by the PR or milestone that should pick them
up. Each is either folded into that PR or deferred again there, with the
reason. Remove an item once it is done.

## Muse's last notes on Milestone 3, PR 8 (#21), for the next training PR

Muse's re-review at `bb75c5c` found nothing blocking, and Kevin merged it. All five are small, in `training/`:

1. **A rating's one reason hides the others:** `rating_problem` gives only the first that applies, so "baseline not
   rated" can hide that the arm is on mixed benchmarks too. Name all that apply, or say there are more.
2. **"not rated" also means not fully rated:** an arm with some seeds rated says the same as one with none. Say "2 of 3
   rated", for example.
3. **`training/experiments/README.md` is stale on `-again`:** the command now goes into the first free folder of
   `<run>-again`, `<run>-again-2`, and so on.
4. **`EXPERIMENTS` in `experiment.py` is not used anywhere.** Remove it, or use it as the default folder for experiment
   files.
5. **The name `PRECISIONS`:** it holds the number formats `32`, `bf16` and `fp16`, and is also used to leave the
   `bf16` and `fp16` settings out of the command line, where `32` is no setting. Name it for what it is, such as
   `FORMATS`, and keep the settings it leaves out in a separate list.

## Muse's last notes on Milestone 3, PR 7 (#19), for the next PR

Muse's re-review at `8ede275` found nothing blocking. Kevin confirmed the account of the license (decision 2). Items 1
to 3 change the app, so they wait until chess PR 6 is merged. Item 4, on fp16, was done in Milestone 3, PR 8.

1. **The network worker, loose ends:**
   - The worker's own script is downloaded before it can send signs of life. So that download counts towards the 10 s of
     silence, and when it fails, the page gets a worker error, not "Are you online?".
   - A download that trickles in never stalls, so it has no limit at all. Give it a total one.
   - A runtime or network that loaded but is broken stays cached in the worker, so Try again fails until the page is
     reloaded. Forget it after a failure, or start a new worker.
2. **The manifest:** `data`, `dataLicense`, `teacher` and `nodeBudget` accept "TBD", as the license no longer does.
   The wording of `teacher` could be more exact: the moves are code-medium's, so it is a teacher of a kind. `NOTICE.md`
   should say plainly that playing net-first in the app is allowed.
3. **Tests:** only the 0.5 row of `evaluation/temperatures.json` is tied to another file; the others are not. The
   worker's heartbeat is a literal 1000 rather than `TICK_MS`.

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
- **Network bots, next steps** (from Milestone 3, PR 7):
  - **Chance in the first moves only,** as AlphaZero does in its own games. Chance everywhere costs net-first about
    100 points: −469 at temperature 0.5 and −506 at 0.25, against −371 with none, as this network is unsure between
    many moves. The benchmark starts from its openings, so it would not see what that costs: measure from the start.
  - **Offline after the first download:** the browser's cache keeps the 5 MB only as it likes, and Pages asks for a
    check after 10 minutes. The Cache Storage API would keep it, at the price of a cache that we have to empty.
  - **A stronger network replaces net-first under a new id,** such as `net-second`, and the old one stays for saved
    games and links, or they say that it is gone. Decide before the second one.
- **Share a single position** of a game with moves. Since links have the whole game, that takes a second choice.
- **More for the analysis:** the play the search expects after the better move, a chance of
  winning once there is a network, and its opinion next to that of the search.
- **International chess as a second game** (Kevin, 2026-12-31): a session of its own builds it, by `docs/chess-plan.md`, on its own branches.
  It owns `chess/` and `docs/chess-*.md`. Before its PR 4, the network bot has to be merged, and then nobody else changes the app
  until its PR 6 is.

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
- **Measuring strength:** matches and ratings are in `evaluation/`. Left:
  - Quick tests at every checkpoint, without matches: forced mates, what its moves lose compared with
    a much deeper search, and how well its chances to win fit the results. Before the real baseline.
  - The same bots can play a first dataset (Kevin), if Milestone 4 decides so. Games between different
    levels have more kinds of positions and mistakes than those of one bot. A stronger bot can then
    say the best move for each position, so that the network does not learn the mistakes.
  - Once networks beat code-hard, a stronger opponent, such as Pikafish with little time to think,
    after a look at its license. code-veryhard is too slow for hundreds of games.
  - A rating with a search will need the same time for each move, and not only the same settings.
  - Ratings of people would take rated games against people, where a bot is allowed.
- **Comparing runs** is in `training/xiangqi/experiment.py` and `report.py`, and how in `docs/decisions.md` and `terms.md`. Left:
  - A match between the two networks themselves, as a second opinion next to the ratings.
  - Experiment pages, later: names at the ends of the lines in the chart, once they do not overlap; a way to keep an
    experiment's results in git, as baselines are, since its runs are not; correcting the ranges for many arms, which
    needs Student's t for other levels than 95% (no SciPy here) and a seed test that can reach them. Until then, the
    page says how many arms can look clear by chance.
  - The first experiment, `formats`, has 2 seeds of its baseline: too few for a verdict with other seeds. More seeds
    of 32 bits take about 3 minutes each here.
  - **Only the policy, or also the value?** First answer, on `practice-1` with five seeds each (6×64, 1,000 steps). Learning the value
    as well made the moves worse: policy loss +0.031 (95%: +0.024 to +0.037), and 0.8 points fewer moves found. The rating was lower
    by 60 points (−124 to +4, p = 0.087), which is not clear. So only the policy stays the baseline. This is one small dataset,
    without a search, which is what the value is for. Ask again with the next dataset.
- **How long to train** (Kevin's question, January 2027). A run has a fixed number of steps and measures
  on the way, but never stops early. What the first ten runs say (`practice-1`, 1,000 steps of 512,
  so 4.7 epochs):
  - Policy: the loss on new games stays flat from step 850 on, when the learning rate is almost 0. The
    best step is at most 0.003 better than the last. Stopping early would gain nothing.
  - Value: best after about 1.5 epochs (0.80), and 0.96 at the end. There is only one result per game, and
    898 games. More games help most. A smaller value weight is the next thing to try.
  - So one moment to stop does not fit both. Instead, we compared runs of different lengths, each with its own
    fall of the learning rate. Policy only, `practice-1`, four seeds (five for 1,000 steps):

    | Steps | Epochs | Rating | Loss on new games | On training games |
    | ----: | -----: | -----: | ----------------: | ----------------: |
    |   500 |    2.3 |   −714 |             2.672 |             2.595 |
    | 1,000 |    4.7 |   −536 |             2.602 |             2.417 |
    | 2,000 |    9.3 |   −404 |             2.597 |             2.151 |

    Each step up is clearly better by rating (+179 and +132 points). From 1,000 to 2,000, the loss on new games
    does not change clearly, and at 2,000 it is best near step 1,500 and then rises by 0.02. So stopping
    at the lowest loss may stop too early. Next: 4,000 steps, and the network from the step with the lowest loss
    against the last one.

  - If a run ever keeps its best step, it has to be chosen with other games than those of the
    comparison. Otherwise the loss looks better than it is.
- **fp16 against bf16 in training** (Kevin, 2027-01-01): right after the PR on measuring strength. Until Kevin has their own
  card, cloud services mostly offer the T4, which has no hardware for bf16. fp16 has the same 16 bits, but more digits
  and a much smaller range: small gradients can become 0, and large numbers infinite.
  - It needs what bf16 does not: the loss is scaled up before the backward pass, and steps with infinite gradients are
    skipped (`torch.amp.GradScaler`). The scale belongs in the checkpoint, or a resumed run is not the same.
  - Watch: skipped steps, the scale, batch normalization, and our −1e9 for illegal moves, which does not fit in
    fp16. It is applied in 32 bits today, and has to stay there.
  - Compare 32 bits, bf16 and fp16 with the same data and five seeds each, by rating and losses. The question is whether
    fp16 is as good, so first say how large a difference would still be fine.
  - Evaluation apart from that: the files for the phone already have their weights in 16 bits. Check that a network
    chooses the same moves when it also calculates in fp16.
  - Here on the server we can test that it is correct and stable, in small. Speed needs a T4. Cloud costs need Kevin's go-ahead.
  - Done in small (Milestone 3, PR 7): `--fp16` exists, and its scale and skipped steps are in the checkpoint and the
    log. Five runs of 200 steps (6x64, batch 512, `practice-1`), loss on unseen positions at step 200:
    32 bits 2.804 and 2.772 (seeds 1, 2), bf16 2.803 and 2.777, fp16 2.798 (seed 1). Per seed the formats differ by
    at most 0.006, much less than the 0.03 between the seeds. fp16 skipped 1 step (the first, as the scale starts too
    high) and ended at scale 32768. Still open: five seeds each, longer runs, ratings, and speed on a T4. This
    processor has no 16-bit hardware, so here bf16 is 2–3 times and fp16 about 25 times slower than 32 bits.
- **Several seeds at once** (Kevin's question). They share nothing but the data, so each can run by itself. On the
  server, one run already uses all four cores: one at a time made 880 to 1,450 positions a second, two
  about 1,120 to 1,210 together, and four 1,310 to 1,620 (measured twice, batches of 1,024). On a graphics
  card, try several processes first, and then all seeds in one batch (`torch.func`), which needs care with
  the averages of batch normalization. Not measured.
  - Shared data and input (Kevin's idea): on the server there is nothing to gain, as making batches takes under
    1% of the time. On a graphics card, one copy of the data for all seeds saves memory, up to 8 GB for
    each, and the network is so much faster that the input can begin to matter. Profile this on the first
    day with a card: one run, several processes, and one process for all seeds.
  - To share the batches as well, all seeds would need the same order of positions. Then they only differ in their
    first weights, and "with other seeds" would mean less. So share the data, and not the order.
- **Training, left for when it is needed:** weights for single positions, the scores of a teacher
  next to its chances, and clipping gradients if the loss ever jumps.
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
