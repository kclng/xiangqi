# Plan: international chess as a second game

Approved by Kevin on 2027-01-01. Reviewed afterwards by five agents and by Muse, whose points are in here. The trial passed on
2027-01-01 (below). PR 1 was merged as #20 on 2027-01-02.
Sizes are estimates of added and changed lines, with tests. All example positions, and the move names of PR 2, were checked on
2027-01-02 with python-chess, an independent library, outside the repository.

## In short

- **Rules and bots: a second engine,** `chess/`. `engine/` is not touched, so Xiangqi's fixtures, its Python twin and the frozen
  benchmark cannot change.
- **App: the same source, built twice.** Shared code imports the game by a neutral name. Each build puts its game there.
- **Chess has its own page** and its own saved game. The Xiangqi address, links and saves stay as they are.
- **No chess training now.** Xiangqi has to show first that training works.
- **It starts now, next to Xiangqi** (Kevin, 2027-01-01). At most one chess PR is open at a time. If a Xiangqi PR is open too,
  that one is reviewed first.
- **PRs 4 to 6 begin only once the network bot for Xiangqi is merged.** From PR 4 until PR 6 is merged, nobody else changes the app.

## Decided by Kevin

1. **Draws are automatic** when a position comes up for the third time, and after 50 moves of each side without a capture or a
   pawn move.
2. **The name is "Chess", the address `/chess/`** if possible, else `/xiangqi/chess/`.
3. **We draw the pieces ourselves.** Kevin sees drafts first.
4. **`Nf3` in the move list,** and the box in English and Chinese as in Xiangqi.

## The pull requests

| PR    | What                                                                   | Lines | Risk             |
| ----- | ---------------------------------------------------------------------- | ----: | ---------------- |
| 0     | A trial, not a PR: do both games build, run and fit in the shared app? |     – | –                |
| 1     | Chess rules: board, legal moves, FEN, perft                            | 2,000 | low              |
| 2     | The game: endings, undo, records, `Nf3`                                | 1,800 | medium           |
| 3     | Search and bots, with a generator of captures and a hash               | 2,100 | medium           |
| 4     | App: tests that pin down how Xiangqi looks and saves today             |   300 | none             |
| 5     | App: saving, links, workers, analysis and hints by a neutral name      |   800 | **highest**      |
| 6     | App: screens and words by a neutral name                               | 1,200 | **highest**      |
| 7     | The chess page, hidden: playable against the bots                      | 1,300 | medium           |
| 8     | Its analysis, the links between the games, `/chess/`                   |   700 | medium           |
| 9     | Chess learning mode                                                    | 1,000 | low              |
| later | Ratings for the chess bots                                             |   700 | needs free cores |

**In every PR up to 9:** no change in `engine/`, `training/`, `evaluation/`, Xiangqi's fixtures, `docs/contract.md`,
`docs/decisions.md` and `docs/follow-ups.md`. Chess decisions and open points go into `docs/chess-decisions.md`. In PRs 1 to 4,
every file of the built app keeps its hash. From PR 7 on, every file outside the chess page does, except for the PR with the links.

**How we show that:** `scripts/same-page.mjs` builds `main` and the branch with the same Node, and compares the SHA-256 of every file
outside `dist/chess`. Its output goes into the PR. Builds are repeatable: one from here was the same as the live site, file by file.

- In PRs 1 to 4, and from PR 7 on, it is a test that passes or fails. In the PR with the links, only the files with the links may differ.
- In PRs 5 and 6 the script of the page has to change. There it only lists what differs, for the review, and the stored results of PR 4
  are the test.
- Both builds use the same versions of all packages. `package-lock.json` may only change by our own new package `chess`.

**Carrying fixes over.** `chess/README.md` lists which file matches which in `engine/`, and the differences that are meant. Whoever fixes a
bug in one looks at the matching place in the other, and says in the PR "also there" or "not there, because …". A fix in `engine/`
gets a PR of its own. If it changes how Xiangqi's bots play, its ratings no longer hold, and Kevin decides first.

**While a training run or a rating is going** on the same machine: only the tests of `chess/`, with one worker and `nice -n 19`. All
other checks run in CI, and time is only measured on free cores.

### 0. The trial

In a throwaway copy, with a small chess stub: an 8 by 8 board, its own colors and pieces, promotion, and a bot that plays any legal
move. The types alone are not enough: in a first try, they found nothing wrong with a board of 9 by 10. It passes if:

- **Both games build and run.** `tsc`, Vitest and Vite work for both, and `evaluation/` passes unchanged. In a browser, the stub shows
  its board, its worker answers, a promotion can be chosen, and a reload brings the game back.
- **The stub has what is different in chess:** castling and en passant as moves that change more than two squares, captured pieces
  after a promotion, and names of moves that need the position before. Analysis and hints are only type-checked in the trial, and
  the plan for PR 5 says so if that leaves a question open.
- **Nothing is mixed up.** Xiangqi's files keep their hashes when chess is built too. The chess build stops if a file of Xiangqi or
  `engine/` gets in, and has no speed test page.
- **The shared code never asks which game it is,** and old tests only change in their imports.
- **It is small enough:** at most 2,100 changed lines of today's app for PRs 5 and 6 together, with tests.

It comes first because it says which names PRs 1 to 3 have to export. If it fails: copy the screens, and share only saving, tabs,
workers and analysis.

**Result, 2027-01-01: passed,** in a throwaway copy with a stub of about 600 lines. Run with Node 26.15.1 and Chromium 1243.

- **Both build and run.** `npm run check` passes: 612 engine tests, the 294 app tests, the 36 of `evaluation/` with no change, and 6
  new ones for the shared code with chess. In Chromium: the chess page shows 64 squares, the worker answers a move, a promotion
  asks for one of four pieces and plays the one chosen, a reload brings the game back, it saves only under `xiangqi.chess.game`, and
  the Xiangqi page next to it keeps its own game.
- **What is different in chess works:** castling and en passant draw all the squares they change, a promoted pawn is not counted
  as taken, the move list says `d5+`, `exd6`, `O-O-O` and `a8=N`, and a chess link starts with `c1` and refuses one of Xiangqi.
- **Nothing is mixed up.** Xiangqi's 20 files are the same, byte for byte, with the chess build and without. The chess build stopped
  when `engine/` or `tips.ts` was imported on purpose, and has neither the speed page nor ONNX Runtime.
- **The shared code never asks which game it is.** The one old test that changed, `view.test.tsx`, changed only in an import.
- **Small enough:** 1,019 changed lines of today's app (606 added, 413 deleted), of which 613 only moved. That is without the new
  tests of PRs 5 and 6, and without PR 4.

**What PRs 1 to 3 export,** by the same names as `engine/` where they mean the same: the types `Color` (`white`, `black`),
`PieceType`, `Piece`, `Square`, `Move` (with `promotion` for a promotion only), `Position`, `GameState`, `GameResult`, `GameReason`,
`GameRecord`; `FILES`, `RANKS`, `INITIAL_FEN`, `WIN_SCORE`, `isForced`, `opposite`, `makeSquare`, `fileOf`, `rankOf`,
`squareName`, `parseSquare`, `parseFen`, `formatFen`, `initialPosition`, `legalMoves`, `playMove`, `isInCheck`, `perft`,
`readGameRecord`, `toGameRecord`, `randomFor`, `randomMove`, `greedyMove` and `search`, as in `engine/`. New for chess:
`formatUciMove` and `parseUciMove` (in place of ICCS), `Position.kingSquare` (in place of `generalSquare`), `moveName` (`Nf3`,
from the position before), `capturedBy` (also en passant), `sameMove` and `compareMoves` (with the promotion). What the trial
found for PRs 5 and 6 is in `docs/chess-decisions.md`.

### 1. Rules

- **`docs/chess-contract.md`** begins here, with squares, moves, FEN and the order of legal moves: by the from square, then the to
  square, each by its name as text (file, then rank: `a1`, `a2` … `a8`, `b1` …, as Xiangqi's ICCS order), then promotion to queen,
  rook, bishop, knight. The bots choose by that order, and links number the moves by it, so it can never change. A test pins it down.
- **Inside,** because the search needs it: a move is from, to and promotion in 15 bits. Castling and en passant are read from the
  board, so a packed move is the same as the public one. The board keeps its own stack of what taking a move back needs: the captured
  piece, counter, castling and en passant. It counts its pieces by kind and side, in make and unmake.
- **Repetition compares exact keys,** as in Xiangqi: board, side, castling and en passant if it can be played (PR 2). A hash, and a
  second generator that only gives captures, en passant and promotions to a queen, come with PR 3, the only one that needs them.
- **FEN, one strict form.** Six fields, castling in the order `KQkq`. Refused, each with a clear message:
  - not exactly one king for each side, or the side that is not to move is in check;
  - pawns on ranks 1 or 8; more than 8 pawns; more extra queens, rooks, bishops and knights than pawns are missing;
  - castling rights without king and rook at home;
  - an en passant square where no fully legal capture exists, where the pawn cannot have come from, or with a counter other than 0;
  - a counter above 100.

  As in Xiangqi, `playMove` refuses every move at a counter of 100, where the game is drawn, and a Black move at move 999,999, which
  no FEN can hold. `legalMoves` still lists the moves there, so that mate and stalemate stay visible.

  The en passant square is written only if a fully legal capture exists, else `-`. With two pawns that could take, one is enough.

- **Exports** the names listed under the trial. `legalMoves(position, color)` also works for the side that is not to move, as the app
  shows that: without en passant, without castling, and without taking the king.
- **Proof:** perft to depth 4 for the start (20 / 400 / 8,902 / 197,281) and five other known positions, from the Chess Programming
  Wiki, "Perft Results", and checked again with python-chess.
  Random games from all six against a slow second generator. After every move the FEN reads back as the same position, and taking
  the move back restores everything. By hand: castling out of, through and into check, with b1 attacked or occupied, and after a rook was
  taken.
- **En passant,** each time by playing d7d5:
  - `4k3/3p4/8/K3P2r/8/8/8/8 b - - 0 1`: e5d6 is not legal, as both pawns would leave the rank. The FEN is then
    `4k3/8/8/K2pP2r/8/8/8/8 w - - 0 2`, and the same with `d6` is refused.
  - `4k3/3p4/8/4P3/4K3/8/8/8 b - - 0 1`: the push gives check, and e5d6 is legal, as it takes the pawn that checks. The FEN has `d6`.
  - `2r4k/3p4/8/2P1P3/8/8/8/2K5 b - - 0 1`: c5d6 is not legal (pinned), and e5d6 is. The FEN has `d6`.
- The cases stay in `chess/test/`. They move to `shared/fixtures/` when there is a Python version. ESLint gets the rules for `chess/`
  that it has for `engine/`.

### 2. The game

- **Endings, in this order:** checkmate, stalemate, too few pieces, third occurrence, 50 moves, move limit. The same for a loaded
  position, which counts as the first occurrence. Perpetual check is an ordinary repetition.
- **Too few pieces:** bare kings, one knight or bishop, or only bishops on squares of one color. Two knights play on. Blocked walls of
  pawns are not noticed, a deliberate difference to the FIDE rules.
- **The same position:** board, side to move, castling rights, and en passant if it can be played.
- **The counter** restarts with captures and pawn moves. The draw comes at 100, unless that move gives mate.
- **Records** have exactly these nine fields, and any other is refused: `game` (`"chess"`), `contract_version` (its own, from 1),
  `ruleset` (`"chess-v1"`), `initial_fen`, `moves_uci`, `ply_cap`, `result`, `reason` and `provenance`. `initial_fen` is always there, also for
  the usual start. `ply_cap` is null or at least 1: the limit is only for training and evaluation games, in moves of both sides
  together, as in Xiangqi.
  - `white_win` or `black_win`: by `checkmate` or `resignation`.
  - `draw`: by `stalemate`, `insufficient_material`, `repetition`, `fifty_moves`, `ply_cap` or `agreement`.
  - `ongoing`: the reason is null. Every other pair is refused, such as a win by `stalemate`, which Xiangqi has.
  - Playing the moves again must give the same result and reason. `resignation` and `agreement` are only allowed where that gives
    `ongoing`. No moves after the end.
  - Moves: `e2e4`, `e7e8q`, castling as `e1g1`. `e7e8`, `e2e4q` and `e1h1` are refused. A queen is never filled in.
- **Names of moves** (`Nf3`) are only shown, never stored or read. They need the position before the move.
  - Pieces: `K Q R B N`, then `x` for a capture, then the square. Pawns have no letter: `e4`, and with a capture always their file:
    `exd5`. En passant is written the same way.
  - If another piece of the same kind and color could also **legally** go there, the file it comes from is added; if that is not
    enough, the rank; if neither is, both. A pinned piece that may not go there does not count.
  - Promotion: `e8=Q`, `exd8=N`. Castling: `O-O`, `O-O-O`. At the end `#` for mate, else `+` for check. Nothing for a draw.
  - Numbers come from the FEN. If Black begins, White's first place stays empty, as in Xiangqi's list.
- **Proof:** a slow second referee over random games; records read back, and refused when altered. By hand, among others:
  - 1.e4 Nf6 2.Nf3 Ng8 3.Ng1 Nf6 4.Nf3 Ng8 5.Ng1 is a draw, as nobody could take en passant after 1.e4.
  - 1.e4 e5 2.Ke2 Ke7 3.Ke1 Ke8 4.Ke2 Ke7 5.Ke1 Ke8 is not yet one, as the castling rights were lost on the way.
  - `7k/5Q2/6K1/8/8/8/8/8 w - - 99 80`: f7g7 is mate, and f7e7 a draw.
- **Proof for the names:**

| Position                              | Move       | Name                                 |
| ------------------------------------- | ---------- | ------------------------------------ |
| `4k3/8/8/8/1b6/2N5/8/4K1N1 w - - 0 1` | g1e2       | `Ne2`, as the knight on c3 is pinned |
| `4k3/8/8/8/8/5N2/3n4/1N2K3 w - - 0 1` | b1d2       | `Nbxd2`                              |
| `7k/8/8/R7/8/8/8/R3K3 w - - 0 1`      | a1a3       | `R1a3`                               |
| `1k6/8/8/8/4Q2Q/K7/8/7Q w - - 0 1`    | h4e1       | `Qh4e1`                              |
| `3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1`    | e7d8q      | `exd8=Q+`                            |
| `6k1/4Pppp/8/8/8/8/8/4K3 w - - 0 1`   | e7e8q      | `e8=Q#`                              |
| `3k4/8/8/8/8/8/8/R3K3 w Q - 0 1`      | e1c1       | `O-O-O+`                             |
| `4k3/3p4/8/4P3/4K3/8/8/8 b - - 0 1`   | d7d5, e5d6 | `1... d5+ 2. exd6`                   |

### 3. Search and bots

- **Where a copy of Xiangqi's search would be wrong** (`chess/README.md` takes this list over, with the rest of the map):
  - No legal move always loses (`alphabeta.ts:132`). In chess it can be a draw.
  - En passant and promotion look like quiet moves (`:149`, `:173`), and the table of good moves has no room for promotions (`:37`).
  - The bonus for variety and the move at the end forget the promotion (`search.ts:102`, `:123`).
  - Greedy only values what stands on the target square (`bots.ts:41`).
  - With no depth finished, it plays Greedy's move (`search.ts:108`); the evaluation takes one sum (`evaluate.ts:150`).
- **Written so that it can be shared later:** what is the same for any game (the deepening, stopping, the temperature, the line, the
  order of moves) is in a file of its own, with the same names, order and comments as Xiangqi's, and `chess/README.md` marks it
  "same text". Moves in the bonus and the line are the packed moves with their promotion. A shared core for both games comes, if at all,
  after PR 9, in its own PR: Xiangqi's ratings stay if it plays exactly as before on fixed positions.
- **Once only captures are searched,** a side that is not in check may also stand still: it nearly always has a quiet move that is no
  worse. It looks at captures, en passant and promotions to a queen. A side in check looks at every legal move, and so do all moves
  before that point, with all four promotions. What this misses, on purpose as in Xiangqi: a stalemate or a promotion to another
  piece just beyond the depth.
- **Draws in the search** are those of the real game, by the same code, with all moves played so far. So it is the third occurrence, and
  not already the second.
  - At every position, also once only captures are searched, and before anybody may stand still: if pieces, repetition, counter or
    move limit say draw and there is a legal move, it is 0. Without a legal move: in check, mate; else stalemate, which is 0 while
    there is depth left, and the evaluation after that.
  - Whether there was a legal move is only known after the loop. Until then "lost" is only a placeholder: it never raises the lower
    bound, never cuts anything off, and is only returned for mate. With 0 in its place, every bad line would look like a draw.
- **The evaluation** has values for the middle game and the endgame, and blends them: the king hides early and comes out late. Without
  pawns, a small lead counts little. Against a bare king, a bonus for driving it to the edge and for bringing the own king closer.
  - The search passes on two sums and not the blend, as that cannot be added up. En passant takes a pawn beside the target square, a
    promotion changes the piece, and castling moves two.
  - The phase: knight and bishop 1, rook 2, queen 4, so 24 at the start. Captures lower it and promotions raise it. The blend cuts it
    off at 24, and rounds towards 0, so that both colors get the same.
  - Test: random games from all six positions of PR 1. After every move, sums and counts equal a full count, and after taking it back
    those from before. It fails unless it saw en passant, all four castlings, and each promotion with and without a capture.
- **The slow minimax** of the tests has the same rules in all of this, and both have to agree exactly.
- **All numbers are our own,** as for Xiangqi. No copied tables.
- **Levels:** the same seven names, in one table that the app and the ratings use. Depths 2, 3, 5 and 7 as in Xiangqi, if the times allow.
- **Times** on the server, as there is no page yet: `scripts/search-times.mjs` runs both games one after the other, each on 30 fixed
  positions, at depths 5, 6 and 7. A depth stays if median and slowest are at most 1.5 times those of Xiangqi, where depth 5 usually takes
  under 0.2 s on the iPhone, and if no move takes over 60 s. If depth 7 does not, code-veryhard gets 6. The iPhone has the last word in PR 7.
- **Proof.** Seeds are written down before the first run. If a bot fails, the bot changes and not the seed, and the PR says so.
  - Mates in 1 to 3 moves, and stalemate traps for both sides: `k7/2K5/8/8/8/8/8/1Q6 w - - 0 1`, where b1b6 is stalemate and b1a1 mate.
  - **Each step between neighboring levels:** 50 openings, each played twice with sides swapped, a draw after 300 moves of both sides
    together, and at least 65 of 100 points. Equal bots get that about 1 time in 500. It shows that a bot is better, not by how much.
  - **A match stops early** once one bot has 65 points, or can no longer reach them. The verdict is the same, and the step between
    the two strongest bots, at depth 7, takes hours instead of days.
  - **An opening** is 8 random legal plies, so White is to move, with seeds from 1 on. It is refused if the game is over, White is in
    check, a search to depth 4 sees more than half a pawn for either side, or the first four fields of its FEN came before. Not mirrored,
    as a mirror is wrong while castling is possible.
  - **Won endings:** 50 random legal starts each, half for each color, with the strong side to move. All of those are won, in at most
    10 moves with the queen and 16 with the rook. code-medium mates within 30 with king and queen, and code-hard within 40 with king and
    rook, all 50 times, against code-hard.
  - CI plays a small part with fixed seeds. The full run is a script, and its results go into `chess/README.md`.

### 4 to 6. The app, with no visible change

- **Three neutral names:** `#game` (rules, bots, words), `#view` (drawings) and `#brain` (what the worker runs). They are in `"imports"` of
  `web/package.json` and mean Xiangqi, so that `evaluation/` needs no change. Only the chess build overrides them. Three and not one,
  because the worker must not load React.
- **Chess has its own Vite config:** its own root, public folder and `dist/chess`, run after Xiangqi's build. It overrides the names with
  aliases, and its tsconfig with `paths`. Tried: this also reaches the worker and Vitest. Import conditions do not: with them, Vitest
  silently took Xiangqi.
- **PR 4** stores what today's code gives, in one folder: saved games of both versions, links, the page's HTML in about 12 states, and
  the styles. It only adds tests.
- **PRs 5 and 6** may not change that folder, nor an expected value in an old test. The one exception: sizes in the styles may become
  variables, and with the values put back the file is the same. Screenshots before and after for what HTML does not show.
- **They already make room for chess:** a move is chosen from the legal ones, so that several with the same squares can wait for a choice;
  and names of moves get the position before the move. PR 5 also type-checks the shared code against chess.
- **PR 5 settles what belongs to whom.** To each game: its levels, `think` and the depths of the analysis. Shared: the worker, the time limit,
  and the seeds. For chess, the table of levels is in `chess/src`, and `#brain` reads it there. For Xiangqi, it stays in `brain.ts`.
- `web/src/brain.ts` and `web/src/bots.ts` stay where they are: tests in `evaluation/` compare the app's bots and ratings with
  the measured ones.
- **Stop rule, decided before PR 6 starts:** copy the screens instead if PR 5 had to change an old expected value, if it took more than
  1,200 lines, or if PRs 5 and 6 would take more than 2,500 together. A copy costs about 2,600. PR 5 stays useful either way. In PR 6,
  an old value that has to change, or more than 1,600 lines, also means: stop, do not merge, copy.
- No other PR for the app is open during both.
- **New in the app since the plan was written,** for PR 4 to store and PRs 5 and 6 to handle:
  - **Links with the whole game** (`web/src/link.ts`): each move is its number among the legal ones, ordered by from and to. In
    chess, the promotion piece comes third, as in the order of PR 1. Two characters are enough for 218 moves.
  - Nothing in such a link says which game it is, so **chess links have a version of their own,** `c1`. Xiangqi's page already
    refuses a version it does not know. Version 1 of Xiangqi's links never changes.
  - **Ratings in the new game dialog** (`web/src/bots.ts`). Chess bots have none at first, so the dialog shows none.
  - **The network bot** is being built now. Before PR 4, look at what it brought and update this plan. It must not get into the chess
    build: ONNX Runtime alone is 14 MB.

### 7 and 8. The chess page

- **Promotion** asks for the piece with four large buttons. Until one is tapped, nothing is played, saved or sent to the bot. Cancel, Escape
  or a tap outside keeps the pawn selected. The question goes away if the game changes: another tab, a link, undo or a new game. A
  reload shows the position before the move. The keyboard starts on the queen, and a screen reader hears the question.
- **The box and the dots** on the board learn about en passant and promotion: today they only look at the target square. Castling: tap
  the king, then the square it goes to.
- **Captured pieces,** counted for each color and kind. Pawns: at the start, minus those promoted, minus those on the board now. Any
  other kind: at the start, plus the pawns that became it, minus those on the board now. The start is the position that the game
  was loaded with, so a loaded position shows nothing as taken at first. Today a promoted pawn would count as taken.
  Proof from `1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1`: a7a8q takes nothing, and then b8a8 a queen and no pawn. With a7a8n, a knight and no
  pawn.
- It is built by itself into `dist/chess`, after Xiangqi, with its own icons and manifest. First hidden and not in search engines, like
  the speed test page, until Kevin has tried it on the iPhone.
- Saves: `xiangqi.chess.game`, `xiangqi.chess.game.unreadable` and `xiangqi.chess.learning`, as all pages of `kclng.github.io` share one storage.
  A save and a link are read by the rules of the game whose page it is. Tests in both directions: a save of the other game is set aside
  and not lost, and a link of the other game is refused, with the current game left alone.
- The checks in CI and after the deployment have to know both pages.
- **The address is `/chess/`,** also for shared links and the home screen. It needs a second repository called `chess`, as GitHub gives every
  repository the address of its name:
  - It has one page of about 15 lines, whose source and test are here. It fetches the live page from `/xiangqi/chess/` and shows it, so
    every update is there at once. If that fails, it forwards to it and keeps the link. Tried in Chromium with a stub: worker, saving,
    reload, links and an update all worked. For this, the chess build uses full addresses (`base: '/xiangqi/chess/'`).
  - **One app to install:** the manifest says `/chess/` for start and scope, so that it does not overlap with Xiangqi, whose scope has
    `/xiangqi/chess/` in it. It comes with this PR, and nobody should add chess to a home screen before. An installed app has its own
    saves, as with Xiangqi.
  - **Links always say `/chess/`,** also when the page was opened at `/xiangqi/chess/`. So the address in a shared link is a setting of
    the build, and not the address of the page as today (`linkTo` in `App.tsx`). If the page only forwards in the end, that one setting changes.
  - After each deployment, CI compares the live `/chess/` with the file here, and warns if they differ.
  - Kevin creates it once: a public repository `chess`, one file to paste, and Pages switched on. We say when, with the exact steps.
  - **Kevin's iPhone decides:** play a bot, reload, open a shared link, add to the home screen, close and open it again, and follow the
    link from an installed Xiangqi. If something fails that is not easy to fix, the page only forwards, and the manifest says
    `/xiangqi/chess/`.

### 9. Learning mode

The bar, hints and reasons for chess. Until then, the chess page has no Learn button.

## Why this way

- **One engine for both games** would change the code behind the benchmark, all fixtures and the Python comparison. The two differ in the
  innermost parts. The price of two is about 1,000 to 1,500 similar lines, and that a fix in one may be needed in the other. Hence the
  list in `chess/README.md`.
- **A copy of the app** would be safest for the live page, but about 2,600 lines twice, and the hardest ones.
- **One build that gets the game as an object** would send it through every screen and about 100 places in the old tests.

## Left out for now

- **Python rules, encoding and a network for chess.** The training loop, reports and comparisons (about 1,900 lines) can be shared. What
  knows the game: the stored data, the planes, the sizes of the network, and mirroring, which is wrong while castling is possible. The
  input would have 19 planes: 6 for the own pieces, 6 for the other side's, 4 for castling rights, and one each for en passant, a repeated
  position and the counter. The policy would have 4,672 numbers: 73 for each of the 64 squares to move from. That is either the 64 squares
  to go to and 9 promotions to a smaller piece, close to what we have for Xiangqi, or the 73 kinds of move of AlphaZero. Both have
  another shape than Xiangqi's 90 by 90, and the choice can wait. A position can have 218 legal moves, and our format allows 128. The Python
  package must not be called `chess`, as a well-known library is.
- **Ratings for the chess bots,** on a scale of their own, in a folder of their own. `evaluation/` is then made to take the game as a
  setting (about 250 changed lines), instead of being copied (about 900). Its frozen tests show that Xiangqi's results stay the same.
- Opening books, clocks, offering a draw, Chess960, importing games, chess programs by others.

## Risks

1. PRs 5 and 6 change the app that people use. Hence the trial, PR 4, and the stop rule.
2. Time for each move at depth 7: measured in PR 3 on the server, and in PR 7 on the iPhone.
3. Bots that do not win a won ending, and then draw after 50 moves.
4. Chess takes attention from training. Hence the order above.
