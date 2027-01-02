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
- Permissive FEN relaxes only soldier squares and piece counts; it still
  enforces one general per side, the general, advisor and elephant zones, and
  the side not to move not in check, so it never accepts an unplayable
  position. A board-only FEN gets `w 0 1`, reported (contract §3).

## Milestone 1, PR 2a (#2), 2026-12-31

Ratified roughly, not analyzed in depth: these stay open to revision if a
finding argues for it.

1. **`playMove` refuses any move once the halfmove counter is 120.** The game
   is already drawn by the no-capture rule, and no FEN can hold 121.
   `legalMoves` still lists the board moves there, so checkmate and stalemate
   detection and perft are unaffected. Declaring the draw is the game state's
   job (PR 2b). The same applies to the fullmove number: `playMove` refuses a
   Black move at fullmove 999,999, since a FEN cannot hold 1,000,000. (Added
   in review; it cannot happen in a real game, whose length the no-capture
   rule bounds.)

   **Follow-up from review (ratified by Kevin, 2026-12-31):** `isLegalMove`
   can be true where `playMove` throws, and that stays as is. The Position
   functions are documented as _board-legal_ (in code comments and the engine
   README), and in PR 2b the game state becomes the only API the web app and
   bots use to play moves, with its own `legalMoves` that is empty once the
   game is over. No rename.

2. **The flying general in `isSquareAttacked`** counts only when the square
   holds the other side's general. A general does not attack empty squares
   along an open file, because it cannot move there.
3. **`FenError.code`** names the reason a FEN was rejected (for example
   `check` or `palace`). It is an engine convenience, not part of the contract,
   which fixes only accept or reject; fixtures do not compare it. The list may
   grow, so code that switches on it keeps a default branch.
4. **Fixtures for move generation, FEN, perft and transforms** ship with the
   code that implements them (PR 2a). Game-state fixtures ship with PR 2b.
5. **Every `Position` is playable** (added in review). `Position.fromPieces`
   now runs the same checks as permissive FEN (one general per side, the
   general, advisor and elephant zones, the side not to move not in check), so
   no `Position` can have undefined movement, however it was built.

## Milestone 1, PR 2b (#3), 2026-12-31

Soft-ratified by Kevin: these stay open to revision if a finding argues for it.
None changes contract v0.

1. **Repetition compares exact keys, not Zobrist hashes.** `positionKey` is the
   first two fields of the canonical FEN. A hash collision could end a game
   wrongly, and the exact key is easy to reproduce in Python.
2. **`GameState` is immutable and search uses an internal make/unmake `Track`.**
   Both run the same adjudication code. `Track` is exported in Milestone 2, with
   the bot that needs it.
3. **Either side may resign on either turn**, including the side not to move.
   Contract §4 fixes the winner but not the timing.

   **Added by Kevin at ratification: resigning is not a learned decision.** A
   network never chooses to resign: there is no resign entry in the policy
   output, and no training target for it. The engine already keeps them apart:
   `resign` is a separate call, never one of `legalMoves()`.
   Automatic resign cutoffs in self-play (a fixed threshold on the network's
   value, spec §5, Milestone 5) are disabled for now too.

4. **A Black move at fullmove 999,999 stays refused** (PR 2a decision 1), so a
   game record that contains one is rejected, although contract §6 does not
   mention it. This is the one case where `GameState.legalMoves` can list a move
   that `applyMove` refuses. It takes a loaded FEN with such a number.
5. **`GameRecordError.field`** names the field at fault. Like `FenError.code`, it
   is an engine convenience and not part of the contract.

Added in review and ratified by Kevin, including keeping it in v0:

6. **Integers in game records** (contract §6): any JSON number with an integral
   value counts, so `300.0` is 300, but booleans do not; `ply_cap` is at most
   2^53 − 1. JavaScript cannot tell `300.0` from `300`, so this is the only rule
   both languages can follow. It clarifies contract v0 without a version bump.

## Milestone 2, PR 1, 2026-12-31

Ratified by Kevin.

1. **Milestone 2 is three PRs:** board UI for two players on one device; then Pages
   deployment, saved games and shareable positions; then the bots. Deploying
   second lets Kevin test on the iPhone before the bots arrive.
2. **Pinch-zoom is off in the app.** The spec asks for no zooming while playing, and
   a page zoomed by accident could not be zoomed back from the board, which takes
   every touch. The cost is for low-vision players, who still have the system zoom.
3. **The web app compiles the engine from source**, not from `engine/dist`, so it
   can never run against a stale build.
4. **Undo also takes back a resignation**, since it ends a game with one tap and a
   confirmation. With two players on one device, undo is one move at a time; against
   a bot it will be a full round (spec §3.2).
5. **CI runs one command, `npm run check`**, the same one as in the README and the PR
   template.

## Milestone 2, PR 2, 2026-12-31

Soft-ratified by Kevin.

1. **Every push to `main` that passes CI is deployed**, as a second job in the same
   workflow, using exactly the build that was checked. There is no separate release
   step. A pull request never deploys.
2. **A link to a position never silently replaces a game in progress.** The app asks
   first, whichever tab the game was played in. The link is then dropped from the
   address bar, so reloading keeps the game played from it. "In progress" means that
   moves were made and the game is not over: a finished game, or a position just
   opened from a link, is replaced without asking.
3. **Links hold the position only, in the part of the URL after `#`**, which browsers do
   not send to the server. Repetition counts start afresh (spec §3.2). A link must be
   a complete, strictly valid FEN, so that one cut short is refused rather than filled
   in with a guess (contract §3.3). Move numbers stop at 9,999, because the engine
   stops at 999,999.
4. **One saved game per browser, saved at every move and shared by all its tabs.** A tab
   looks at the saved game right before it changes anything. If another tab has saved
   since, it shows that game instead and says so. A saved game that cannot be read is
   set aside under another key and the player is told; one that appears while the app
   is open, perhaps from a newer version, is left alone and never overwritten. Which way
   the board is turned is each tab's own business.
5. **The app can be added to the home screen** (icon and manifest), but has no offline
   support and no service worker, which stays out of scope (spec §3.2).
6. **Dependabot opens grouped updates once a month**, with major versions as separate
   pull requests, grouped only for packages that must move together. Kevin merges them like any other.

## Milestone 2, PR 3

Agreed with Kevin beforehand:

1. **The bots are two PRs:** the search and its tests, then the bots in the app.
2. **No bot thinks longer than 60 seconds per move.** That is a hard cap, not a target.

Soft-ratified by Kevin:

3. **Levels search to a fixed depth**, with the cap only as a backstop, so that a level is
   equally strong on every device and can serve as a yardstick for the network later.
4. **Alpha-beta without a transposition table.** It is fast enough at the depths we need,
   simpler to check, and exact about repetition, which such tables blur.
5. **The evaluation is material plus piece-square tables, with numbers written by hand for
   this project** (spec §5, Milestone 2), so there is nothing to license.
6. **Greedy takes a win on the spot before any capture**, and equal choices are random, from
   a seed the caller controls.

Added at Kevin's request:

7. **A temperature and a seed control how much the search varies its moves.** The
   temperature tunes it, and the same seed repeats the same choices. It is off by default,
   and never gives up a forced win.

## Milestone 2, PR 4

Soft-ratified by Kevin.

1. **Five bots:** Random, Greedy, and the search at depth 2 (Easy), 3 (Medium) and 5
   (Hard), with temperature 25 at Easy and 5 at the others. Hard's depth waits for
   measurements on the iPhone.
2. **Undo against a bot goes back to the player's last turn:** a full round, or only the
   player's own move while the bot is thinking. The bot repeats its reply if the player
   repeats the move, because every game keeps its seed.
3. **Undo is unlimited, also against bots and after the game is over.** These are casual
   games; nothing is rated.
4. **A bot that reaches 60 seconds plays the best move of its deepest finished search.** If
   it does not answer at all, the greedy move is played. Time asleep does not count, or
   switching apps would cost the bot its move.
5. **Bots do not show their score or expected play**, which would be a hint to the player.
   The app shows only how long the last move took.
6. **A linked position opens as a game between two people**, not against a bot.
7. **A browser test in CI** plays the built app in the runner's own Chrome. It adds one
   development dependency, `playwright-core` (Apache-2.0, not shipped in the app).

## Milestone 2, PR 5

1. **Bots are named after their kind** (Kevin): `code-easy`, `code-medium` and `code-hard` for
   the hand-written search. Random and Greedy keep their names. Bots with a neural network
   will get a prefix of their own. The ids in saved games stay as they were.
2. **Each bot has a plain description and a joke in italics** (Kevin asked for both). The
   dialog shows them for the chosen bot only, since a phone has no room for all six.

## Milestone 2, PR 6

Kevin agreed to the plan: about as deep as `code-medium`, a graph to tap, the biggest
mistakes with the better move, and games between two people too. Soft-ratified by Kevin, details included:

1. **Only a finished game can be analyzed**, in place of the Resign button. During a game it
   would be a hint.
2. **Leads are shown in soldiers**, for example "Red is ahead by 1.5 soldiers". A chance of
   winning has to wait for the network, since the search knows none.
3. **A mistake costs at least 2 soldiers**, and the graph marks the three worst of each side.
   Leads beyond 10 soldiers count as 10. So falling from 25 ahead to 12 ahead is no mistake,
   but falling to 8 ahead is one.
4. **The analysis is not saved.** It takes seconds, and is made again when asked for.
5. **The players are shown above and below the board** (Kevin): picture, name, turn and
   captured pieces. The player is called "user" next to a bot. The side to move is lit up.
   This replaces the line at the top; the result appears below the board.
6. **A faint arrow shows the last move** (Kevin), next to the corner marks.

## Milestone 2, PR 7

Kevin played code-easy on the iPhone, found it hard, and asked for something easier.
Proposed:

1. **A new bot, `code-beginner`, below code-easy.** Making code-easy itself weaker would
   leave too big a step up to code-medium, which already wins 96 of 100 games against it.
2. **It plays Greedy's move 2 times in 5**, and otherwise searches like code-easy. So it
   takes protected pieces and leaves its own hanging, as beginners do.
3. **The player's last move keeps a fainter arrow after the bot has answered** (Kevin). The
   bots are fast, so it was gone at once. Not between two people.
4. **Tapping a piece that cannot be moved now shows its moves** (Kevin), in brown with
   hollow dots, not green with solid ones. That goes for the other side's pieces, and for
   one's own while the bot thinks. Tapping such a dot plays nothing. It shows only the
   rules, so it is no hint. Once the game is over, pieces no longer react.
5. **Redo next to undo** (Kevin). It brings back what the last undo took, against a bot a
   full round, until another move is played. It is not saved, so a reload forgets it. Both
   buttons are icons, since six words do not fit on a small phone.
6. **A box below the buttons says what just happened, in English and Chinese** (Kevin): the
   last move with what it took and whether it gives check, or the result. The Chinese line
   uses the coordinates on the board, not the traditional notation such as 炮二平五.
7. **The analysis rates every move, and labels the last move of each side on the board**
   (Kevin). The number is what the move gave away against the best one, in soldiers, with
   leads beyond 10 counted as 10, and "??" a forced win missed or allowed. Limits, agreed
   with Kevin: blue (strong) is the computer's own move or one as good, green (standard)
   gave away less than 1 soldier, yellow (poor) 1 to 2, and red (blunder) 2 or more. A move
   that was the only one is green. The graph marks only blunders.
8. **A new top level, `code-veryhard`, looks 7 plies deep, and code-hard stays at 5**
   (Kevin), since code-hard is fast on the iPhone.
9. **The analysis looks as deep as code-hard** (Kevin), after a quick first pass as before.
   In two bot games the deeper pass changed 13 of 60 and 21 of 56 ratings. Most went between
   strong and standard, but four moves rated strong were blunders. Games of 34 to 118 plies
   took 8 to 13 s on the server, with three analyses at once. There is no limit on the whole
   analysis, but Done stops it.

## Milestone 2, PR 8

Learning mode, asked for by Kevin. Proposed:

1. **Off by default, and remembered on the device.** It is the exception to showing no score or
   hint during a game (PR 4 decision 5, PR 6 decision 1). It is not noted with the game, since
   games are not compared. A tab that is already open keeps its own choice.
2. **The bar beside the board is scored as deep as code-hard**, whoever gives the hints, so that
   it does not jump when that changes. It is full only for a forced or finished win.
   It also follows the player's own move while the bot thinks. It is paler while it shows an
   earlier position, also if time ran out before it had looked that deep.
3. **A hint has three steps:** an idea ("Look for a hanging piece."), the reason ("The horse on
   e6 is not protected."), and which piece to look at. "Suggest a move" is a button of its own,
   and draws the move as an arrow.
4. **The player chooses between code-medium, code-hard and code-veryhard for the hints**, at
   first code-hard. Weaker bots would teach mistakes. They play their best move here, without
   the variety they have as opponents. If time runs out, the hint is given with a warning.
5. **A hint only says what was checked on the board.** The first of these that is true: the only
   move, a forced win or loss, getting out of check, a draw, stopping a mate in one, a capture, a
   check, saving a piece, attacking one, development, a soldier's step. Captures are played out
   on their square to see what they win, with common rough values for the pieces. If none is
   true, it only says which piece has a good move.
6. **A selected cannon shows its screens, and a horse its legs**, for either side and only in
   learning mode. Only screens with something to take behind them are marked. Purple is the color
   of everything that learning mode adds to the board.
7. **The hint takes the place of the last move in the box**, so the board stays almost as large.
   The same goes for the words about a selected cannon or horse: the board still shows the last
   move. Where there is no room, the list of moves is hidden during the game, but not for screen
   readers.

## Milestone 3, plan (Kevin, 2027-01-01)

1. **The network bot may think for up to 60 s a move**, the same limit as the other bots. This
   replaces the limit of about 3 s in spec §3.3, and with it the 50 ms an evaluation that it was
   based on. The limit on the size of the download stays. The PR with the iPhone benchmark says
   what to aim for instead: how large the network can be for how much search, a level to start
   with, and what it does to the battery.
2. **No early draw for too few pieces.** The rules stay as they are (contract §4), unless
   self-play needs it to be faster.
3. **Hardware:** later Kevin's own GPU, an RTX 5070 (12 GB) or 5090 (32 GB), which can run all
   the time. Until then perhaps a cloud service, where nothing is spent without Kevin's
   go-ahead, and first runs on the CPU of the development server. So the training code has to
   run on both, and stop and resume at any time.
4. **The iPhone benchmark comes before the training loop**, since it decides how large the
   network can be. The loop is built and tested with a tiny network, so it need not wait if the
   benchmark takes longer.

## Milestone 3, PR 1

The rules in Python. Proposed:

1. **Python 3.12 and 3.13**, both tested in CI. The rules need no packages. For development:
   pytest, ruff and mypy, with fixed versions, which Dependabot keeps up to date.
2. **Plain Python first**, as agreed (see the follow-ups). It is about a third as fast as the
   TypeScript engine, so a faster version waits for the measurements at the end of the milestone.
3. **Both languages play the same random games in CI**, and must agree after every move. The web
   app is only deployed if they do, since either of them could be the one that is wrong.
4. **A board is 90 bytes**, one for each square. That is quick to copy and compare, and the
   encoding can read it as it is.
5. **Records are checked when they are written**, too. Resigning and agreeing on a draw exist only
   there, for games from elsewhere: `Game` has no such moves, as self-play does not use them.

## Milestone 3, PR 2

What a network sees and answers (contract §7). Changing any of this later makes all networks and
training data useless. Proposed:

1. **Black sees the board color-swapped**, with the ranks turned around and the files as they are.
   The spec says "flipped", which could also be a half turn. This is the color swap that the
   contract already has. Since a mirrored game is the same game, neither loses anything.
2. **One plane for repetition**, since a game ends at the third occurrence.
3. **Two planes for who has been giving check** since the position last came up. In a repeated
   position, they say whether going around once more wins, loses or draws. The spec does not
   have them. They were first left out because of their cost, which was wrong: they add about
   0.2% to the work of a network. Found in review.
4. **The halfmove counter is divided by 120**, so that it goes from 0 towards 1 as the
   draw gets closer.
5. **The ply cap is not in the input**, and a game that it cut off does not count as a draw in
   training. Otherwise a network would learn to play for time.
6. **Records are written as contract version 1, and version 0 is still read**, since nothing in
   them has changed. So games that are saved in a browser are kept.
7. **numpy** for the encoding in Python. The rules still need no packages.
8. **The value is about games that the rules end.** Resigned games and agreed draws give no value
   by themselves. Most games between people end that way, so if we learn from those, the value
   has to come from somewhere else, such as a strong engine. To be settled with the choice of
   data in Milestone 4.

## Milestone 3, PR 3

The network, untrained, and the speed test. Proposed:

1. **The network:** a residual tower with two outputs, as in spec §3.3. A single layer makes the 8,100
   numbers of the policy. The value looks at the whole board, and also gets the four planes that
   are the same everywhere (repetition, checks, the counter) directly, next to what the tower makes
   of them.
2. **Batch normalization.** The spec leans towards group normalization, which is safer with few
   positions at a time. But we will train with hundreds at a time. And it has two advantages here.
   The export folds it into the convolutions, so that it takes no time on the phone, where group
   normalization would (about a quarter more on the server). And it does not weaken what is the
   same on the whole board. Its risk is that training and playing do not normalize in the same
   way, so training has to watch that (`docs/follow-ups.md`).
3. **Four sizes to measure:** 4×48, 6×64, 8×96 and 10×128 (blocks × channels). The spec
   allows a network 5 MB as a target and 10 MB at most. In 16 bits the largest has 6.1 MB, so it
   misses the target but not the limit, and in 8 bits it has 3 MB. ONNX Runtime is not part of that
   (decision 7).
   Kevin's iPhone decides the size. The first run there is to try it out. The choice needs at least
   three runs that agree, and the long test, and leaves room for what a search does itself,
   which is not measured yet.
4. **The phone makes up the weights** of the speed test. How fast a network is does not depend on
   them, and so nothing large is stored in git.
5. **Networks are stored with 16-bit weights and run with 32 bits.** That halves the download. In
   a test with random weights, the answers changed by less than 0.0001. The speed test runs exactly
   this form, since Safari also has to turn the weights back into 32 bits.
6. **Two of the sizes are also measured in 8 bits.** On the server that is about twice as fast, and half
   as large again. Every channel has its own scale, which is as fast as one for all and more
   exact. It still makes a network less exact, by how much we can only tell once one is
   trained. So for now it only helps to choose the size.
   **Training never goes below bf16** (Kevin): 8 bits are only for running a finished network, and
   only if it plays about as well in matches against itself in 32 bits.
7. **ONNX Runtime with one thread.** GitHub Pages cannot send the headers that more threads need.
   The runtime itself is 15 MB, and GitHub Pages compresses it: 3.9 MB to download. It comes on top
   of the network, once, and only what uses it loads it. Python uses the same version, and a test
   checks that.

On the development server, in Chrome, one position takes 2.0, 4.5, 13 and 28 ms, and in 8 bits
2.3 ms for 6×64 and 12 ms for 10×128. Sixteen at a time are up to 15% faster for each.

## Milestone 3, PR 4

Training data, the training loop and its reports. Proposed:

1. **Training data** (`positions-v1`, `training/xiangqi/dataset.py`) holds positions as 90 bytes for
   the board, and not as planes, and the legal moves with them. Every move can have a chance, so that
   a search or a teacher can say how good each one is, and not only which was played. The value is
   the chance to win, draw or lose, and all zeros if nobody knows (`docs/contract.md` §7). Every game
   knows where it is from, to leave some out later or to look up a license. The same game counts
   only once, also if it is in two files.
2. **One game in 20 is held back** from training, to see how the network does on new games. What
   decides is the moves of the game itself. So the same game is always on the same side, also if it
   is mirrored or in another file. Games that only begin alike can be on both sides and share
   positions, so the numbers for new games are a little too good.
3. **Stopping and resuming gives exactly the same weights** on the same machine as not stopping. The
   random choices of a step only depend on the seed and the number of the step, so there is nothing
   to bring back for them. A run does not continue with other settings or data: that would be
   another run. On another machine or version it does, and says that it will not be exact.
4. **How it learns:** AdamW, a learning rate that first rises and then falls to zero along a cosine,
   and policy and value weighing the same. Each is a mean over the positions that have something to
   learn for it, so games without a result do not make the value count less. These are common
   choices to start with, and nothing has been tuned. Each position is mirrored half of the time.
5. **Every run has the same report** (Kevin's request): one page, written again at every checkpoint,
   which opens on a phone and needs no internet. It shows how the network does on games it
   trained with and on new ones, next to what it has to beat: playing any legal move, and always
   giving the same chances. The same rules say for every run what to look at. Several runs go on one
   page to compare them. It does not say how strong a network plays. Matches will do that, and get
   a place in it.
6. **Games between our own bots are only for trying this out.** They are in no release and not in git.
   What the first real network learns from is the data decision of Milestone 4.
7. **Left out until something needs them:** weights for single positions, the scores of a teacher
   next to its chances, clipping gradients, and `torch.compile`.

## Simple first, then one idea at a time (Kevin, 2027-01-01)

We begin with the simplest network that plays, and add an idea only when a fair test shows that it
helps. The order:

1. **Measure:** matches, a rating and quick tests, always in the same form.
2. **The baseline:** only the policy, playing its first choice. Trained without the value
   (`value_weight` 0), and without search.
3. **Then one change at a time**, each against the best so far: the value trained along, a value for
   every move, tree search, other layers and the rest of the list in `docs/follow-ups.md`.

What makes a test fair: only one thing changes, with the same training data and the same openings.
More than one seed, since two runs that differ only in the seed also differ in strength. What counts
as better is written down before the test. Where one of them searches, they get the same time to think.

So tree search, which the spec has in Milestone 3, moves behind the baseline, and with it the
measurement of how fast self-play is.

## Everything we generate can be made again (Kevin, 2027-01-01)

That is every dataset, rating, opening and network:

1. **What makes it is in the repository,** as a script with its settings in a file, and not a command
   that somebody typed once. All chance in it comes from a seed.
2. **Small results are in the repository too:** the bots to measure with, their ratings, the openings
   and the results of the matches behind a rating.
3. **Large ones are not** (games, datasets, checkpoints). In their place, the repository has a short
   description for each that we build on: the script, its settings, the seeds, the commit, how much
   came out, and a hash to check it with.
4. **A test makes a small piece again** and compares it, so that a change to a bot or the rules cannot
   change old data without a word.

## Reports compare with a baseline, by statistics (Kevin, 2027-01-01)

1. **There is one named baseline,** with its data, settings and seeds. The report of any single run also
   compares it with the baseline. The same tool compares any two runs, or two groups of runs.
2. **Every difference comes with how sure it is,** and not only the numbers of both sides. Several
   seeds for each side are part of that.
3. **Every term is defined** in one place that the reports link to: each loss with its formula, each
   measurement, and on which positions.
4. **Every result names its exact data and benchmark,** with a version and a hash. Results from
   different ones are not compared.
5. **Reports contain playing strength,** from matches against the bots to measure with.

## Milestone 3, PR 5: measuring strength

Proposed:

1. **A new package, `evaluation/`,** in TypeScript: the bots and the runtime of the phone are there. It
   replaces `scripts/bot-match.mjs` and `scripts/bot-games.mjs`.
2. **benchmark-1 is frozen:** 22 bots, 200 openings, all results and the ratings, with
   code-beginner at 100 (Kevin: a beginner below 0 looks odd). Anything else gets a new number. Tests
   fail from then on if a bot plays one move differently, also the strongest ones, or if a small network gets
   another rating. The fingerprint also stands for how networks are measured.
3. **All 22 bots stay, and not about ten.** More of them cost nothing, since a network only plays the
   four nearest. And a level nearby is always there.
4. **A network's rating is from 400 games.** The 200 openings are shared among the four nearest bots, 50 each, and every
   opening is played twice with the sides swapped. With a range by bootstrap over the openings. It plays its
   first choice, without chance.
5. **Datasets are recipes in the repository,** with the SHA-256 of what came out, and the benchmark
   whose bots they use. No game starts from an opening of the benchmark. It can still come to such a
   position on its way.
6. **The report is in the same PR** (Kevin): the benchmark is frozen once it is merged, and the report
   is the first to use it. The quick tests without matches (mates, blunders) come later.
7. **The rating is the main measure.** It alone decides which of two is better. Our first two networks
   showed that a lower loss does not have to mean stronger play.
8. **"Better" takes two ranges that are both clear of 0:** with other games (bootstrap over whole new
   games, or over openings for the rating) and with other seeds (exact permutation test, from four
   seeds on each side; one run against three or more seeds by Student's t). With fewer seeds, the
   report says that it can be luck. Only the rating is called "clearly" better. The same seed on both
   sides is not a pair. In our only comparison so far, the ratings of same seeds did not go together
   (correlation −0.37 over five seeds, which says little in general). And an exact test that only
   changes signs never gets below p = 0.06 with five pairs.
9. **A baseline is a file in the repository,** in `training/baselines/`, exactly one for each
   dataset: the results of every seed, with the script that makes it next to it. So a report can compare without
   the old networks. It fits to one benchmark and one way to measure. `practice-baseline` is only for trying this out. The real one needs the next
   dataset.
10. **All runs with the same data are measured with the same positions,** whatever their seed.
    That takes the same `--sample`. With another one, only the results at the end are compared, which are
    always from all new games.

## Milestone 3, PR 6: ratings in the app, and links with the whole game

Proposed:

1. **Every bot shows its rating in the new game dialog** (Kevin), in tens and below its name, as there is no room next
   to it on a phone. The heading says what it means: with 100 points more, a player gets 64% of the points.
   The numbers are written into the app, and a test compares them with the measured ones.
   Greedy and code-veryhard are not in the benchmark, which never changes. `evaluation/app-ratings.json` has theirs,
   with all results. code-veryhard only played 32 games, and without the limit of 60 seconds, so it is rounded to
   hundreds, with a "≈".
2. **Share gives the whole game** as soon as there is a move, with the bot, its seed, and who resigned or that both agreed
   on a draw. Whoever opens it can undo, play on against the same bot, and analyze a finished game.
   - It is only the position if the game has more than 1,000 moves, a ply cap, or a start that is not a valid link.
     The app itself makes no such games, but a saved game could be one. Notes in a saved game are left out.
   - The analysis is not in the link. It normally comes out the same. On a slow device that runs out of time, or with a
     later version of the app, it can be different.
   - The board is turned to the side that played the bot. Between two people, it stays as it was.
   - As with positions (Milestone 2, PR 2), it only asks before it replaces a game in progress, not a finished one.
3. **Each move is its number among the legal ones,** sorted by their squares, in two characters. A game of 60
   moves for each side takes about 300 characters. A link opens only if it is exactly what the app would
   write for that game, and a checksum finds those that were cut short. Links are for ever, so version 1 also
   fixes the ruleset, the numbers of the squares, the ids of the bots, and the size of the seed. A seed does not promise
   the same replies for ever, as a bot can get better.

## Milestone 3, PR 7: a network as a bot, and training in fp16

Proposed:

1. **net-first is the first network bot** (Kevin): the network of `runs/steps-2000-1`, the best of four runs with 2,000
   steps (−371 as the benchmark plays it). It is 1 MB, in `models/` with `models/manifest.json` (spec §3.4). It sits between
   Random and Greedy in the dialog, with its rating, and a picture of its own. `net-` is the prefix of bots with a network.
2. **It is published, with all rights reserved** (Kevin). The spec says "TBD — do not publish" until the data has been
   looked at. Its data is `practice-1`: games of code-medium against itself, made by our own code, with nothing from
   anybody else, so it can be published. The app has to download it to play, but it is not under the code's MIT License:
   nobody may copy, change or share it without Kevin's permission (`NOTICE.md`, and `license` in the manifest).
   - How it was decided, on 2027-01-02: MIT was proposed, and Kevin agreed to it. Kevin then asked what all rights reserved
     would take, and chose it. Both records were true when written.
   - The same file was on the public branch, with MIT in its manifest, for about 6 hours (00:08 to 06:10 UTC), before
     anything was merged. Who took a copy then may keep its MIT terms: all rights reserved holds for what is shared from
     here on. Only a new network, which is a new file, would avoid that, and this one is weak and for trying out.
   - The build refuses a manifest whose license is empty or "TBD", and one without the provenance that §3.4 asks for:
     the data, its license, the teacher and its node budget.
   - Kevin confirmed this account, the MIT copies included (2027-01-02). **Networks are published with all rights
     reserved from now on**, once their data has been looked at, unless Kevin decides otherwise for one.
   - Milestone 4's data still needs its decision record.
3. **A little chance, so that its games differ:** a move by the network's chances at temperature 0.5. That costs it about 100
   points, as this network is unsure between many moves. Its rating in the app, −469, is measured with the chance, by
   `rate-app.ts`: 400 games against the benchmark's bots, from its openings. Without chance it had −371, at 0.25 −506,
   at 1 −629. That 0.25 came out below 0.5 is chance: their 95% ranges overlap by 38 points. All four, with every game's
   result, are in `evaluation/temperatures.json`, from `rate-temperatures.ts`, and come out the same when played again.
   Chance only in the first moves could cost less (follow-ups).
4. **It has a worker of its own,** which loads ONNX Runtime and the network only in a game against it: about 5 MB over the
   network, with a note that says so. The browser usually keeps them for the next visit, but does not promise to. A move
   takes milliseconds, so a cancelled one is not stopped, only ignored, and what was loaded stays. The worker answers one
   question at a time, and only the newest one that waits.
   - **Time limits:** the download does not count towards the 60 seconds of a move, but the worker has to show it is
     alive every second. After 10 seconds without, or 60 seconds of thinking, it is replaced, and the player can try
     again. A download that gets no data for 20 seconds is given up.
5. **When it cannot download, it says so, and offers to try again.** The spec says to fall back to another bot. But that
   would change the opponent of a game without asking, and the game would no longer be what is saved. "Are you online?"
   is only for a failed connection; any other problem says "ran into a problem", as for the other bots. The worker
   checks the SHA-256 of the network before it uses it, and the build ships only what the manifest lists, after the
   same check.
6. **The analysis and learning mode stay with the search,** whoever played.
7. **Training can calculate in fp16,** for graphics cards without bf16 such as the T4 (`--fp16`). The loss is scaled up
   before the backward pass, and a step whose gradients do not fit is left out and counted. The scale and the count are in
   the checkpoint, so a run that was stopped ends as one that was not, and in the log. Earlier runs and checkpoints
   count as without fp16.
   - A step that is left out counts as a step all the same, as in PyTorch's own way: its batch is used up, the learning
     rate moves on, and batch normalization has taken in its positions. Only the weights stay. The report gives the share
     of such steps: a large one means fp16 is not working.

From Muse's last notes on PR 6:

- **The notes of a saved game** (`provenance`) are not in links. Who opens a link to their own game, while it is still going
  on, is asked, and the game from the link replaces it without its notes. A finished one is replaced without a question, as
  before. The app writes no notes today.
- A link whose moves are empty is now refused as the other broken ones, and the ids of all bots are pinned in the test.

## Milestone 3, PR 8: one report for runs and experiments

Proposed:

1. **One report** (Kevin): a comparison is a part of a run's report, not a report of its own. `compare.py` is gone. A
   run's page is as before, and compares it with the baseline for its data. An experiment is several arms against one
   baseline: `python -m xiangqi.report training/experiments/<name>.json` makes `runs/<name>.html`. Saving a baseline
   moved to `python -m xiangqi.report <runs> --save-baseline`.
2. **An experiment is a file in the repository** (`training/experiments/`, format 1): its question, data files, digest,
   baseline and arms, each with its runs. How each run was trained is read from the run, so that it cannot differ from
   what was done; its command trains it again into a new folder. A file that is wrong in any way is refused with what is
   wrong: JSON that cannot be read, other data, a run in two arms, more than 7 arms, names that are not unique, and
   data files that are here but cannot be read or are not the digest's. A command never goes into a folder that exists. The baseline is one of the arms, or the saved one.
3. **The page:** a sentence on what the rating says of each arm; a table with a row for the baseline and each arm, in the
   file's order and never by how good; a chart of all arms' policy loss; and the details of one arm at a time, opened
   from its name in the table. Each arm has a color of its own everywhere, the baseline is gray and dashed. It works on a
   phone. Without a script, every arm's details are still there, the first one open, and the others open from their
   heading; the names in the table then only go there.
4. **Seeds:** every value is the mean over an arm's seeds, with the lowest and highest seed under it, or "1 seed"
   (Kevin). Proposed here: a verdict with other seeds needs 4 or more on both sides, as before, or now also up to 3
   against 3 or more: the mean of the side with fewer against the spread of the other, taking it that both vary alike.
   Whichever side has fewer is measured, baseline or not. Only the rating gets a verdict, on the page and in the text;
   losses show their difference and its ranges.
5. **Many arms:** the ranges are not widened for their number yet (follow-ups). The page says instead how likely a false
   "clear" is: each arm that does not differ can be called clear at most 1 time in 20, so with K arms that have the
   seeds for a verdict, at most K in 20 that one of them is. That bound holds whatever the shared baseline does. Arms
   without the seeds or the rating for a verdict are not counted.
6. **Losses at the end** are on all of the new games in every table, as in the comparisons. A run that is not finished
   only has its last checkpoint's sample, and the table says "unfinished: sample". The table shows ratings only next to a
   baseline whose seeds are all rated, on one benchmark, and only for arms on that same one; otherwise it says why
   ("baseline not rated", "mixed benchmarks", "other benchmark"). Each seed's own rating stays in its details. Other devices or code than the baseline's are named in the arm's details.
7. **The number format is chosen for the device** (Kevin), with `--precision auto` as the default: 32 bits on a
   processor, bf16 on graphics cards with compute capability 8 and up, and fp16 below that, such as the T4. On the
   server, 32 bits is the fastest: bf16 took 2 to 3 times and fp16 about 25 times as long, as it has no instructions for
   16 bits. On cards, 16 bits is expected to be faster, but is not measured yet. The small test
   (`training/experiments/formats.json`, 200 steps, 1 or 2 seeds) found no clear difference in the rating, which with so
   few seeds says little; fp16's policy loss was 0.009 higher, with a range that does not reach 0. Only one format can be
   asked for at a time. A run that goes on keeps what its checkpoint began with, and a run's train command names what it
   used, not `auto`.
