# Plan: international chess as a second game

Approved by Kevin on 2027-01-01, before the last review by five agents; what that review changed is in here. Nothing is built
yet. Sizes are estimates of added and changed lines, with tests.

## In short

- **Rules and bots: a second engine,** `chess/`. `engine/` is not touched, so Xiangqi's fixtures, its Python twin and the frozen
  benchmark cannot change.
- **App: the same source, built twice.** Shared code imports the game by a neutral name. Each build puts its game there.
- **Chess has its own page** and its own saved game. The Xiangqi address, links and saves stay as they are.
- **No chess training now.** Xiangqi has to show first that training works.
- **It starts after the evals PR is merged.** At most one chess PR is open at a time, and one for Xiangqi's training goes first.

## Decided by Kevin

1. **Draws are automatic** when a position comes up for the third time, and after 50 moves of each side without a capture or a
   pawn move.
2. **The name is "Chess", the address `/chess/`** if possible, else `/xiangqi/chess/`.
3. **We draw the pieces ourselves.** Kevin sees drafts first.
4. **`Nf3` in the move list,** and the box in English and Chinese as in Xiangqi.

## The pull requests

| PR    | What                                                              | Lines | Risk             |
| ----- | ----------------------------------------------------------------- | ----: | ---------------- |
| 0     | A trial, not a PR: do the types of both games fit the shared app? |     – | –                |
| 1     | Chess rules: board, legal moves, FEN, perft                       | 2,300 | low              |
| 2     | The game: endings, undo, records, `Nf3`                           | 1,700 | medium           |
| 3     | Search and bots                                                   | 1,500 | medium           |
| 4     | App: tests that pin down how Xiangqi looks and saves today        |   300 | none             |
| 5     | App: saving, links, workers, analysis and hints by a neutral name |   800 | **highest**      |
| 6     | App: screens and words by a neutral name                          |   800 | **highest**      |
| 7     | The chess page, hidden: playable against the bots                 | 1,300 | medium           |
| 8     | Its analysis, the links between the games, `/chess/`              |   700 | medium           |
| 9     | Chess learning mode                                               |   700 | low              |
| later | Ratings for the chess bots                                        | 1,500 | needs free cores |

**In every PR up to 9:** no change in `engine/`, `training/`, `evaluation/`, Xiangqi's fixtures and `docs/contract.md`. In PRs 1 to 4,
every file of the built app keeps its hash. From PR 7 on, every file outside the chess page does, except for the PR with the links.

**While a training run or a rating is going** on the same machine: only the tests of `chess/`, with one worker and `nice -n 19`. All
other checks run in CI, and time is only measured on free cores.

### 0. The trial

In a throwaway copy: the types of a chess game behind the neutral names, and only the type checker. It passes if nothing in the
shared code needs to ask which game it is, and if the old tests only change in their imports. It comes first because it says which
names PRs 1 to 3 have to export. If it fails: copy the screens, and share only saving, tabs, workers and analysis.

### 1. Rules

- **`docs/chess-contract.md`** begins here, with squares, moves, FEN and the order of legal moves: by from, to, then promotion to
  queen, rook, bishop, knight. The bots choose by that order, so it can never change.
- **Inside,** because the search needs it: a move is from, to and promotion in 15 bits. One record for taking a move back has the
  captured piece, counter, castling, en passant and key. The key is a number that changes with each move; if two are the same, the
  positions are compared, so that repetition stays exact. A second generator only gives captures, en passant and promotions to a
  queen.
- **FEN, one strict form.** Six fields, castling in the order `KQkq`. Refused, each with a clear message:
  - not exactly one king for each side, or the side that is not to move is in check;
  - pawns on ranks 1 or 8; more than 8 pawns; more extra queens, rooks, bishops and knights than pawns are missing;
  - castling rights without king and rook at home;
  - an en passant square where the capture is not fully legal, where the pawn cannot have come from, or with a counter other than 0;
  - a counter above 100.
- **Exports** the same names as `engine/` where they mean the same. `legalMoves(position, color)` also works for the side that is not
  to move, as the app shows that: without en passant, and without taking the king.
- **Proof:** perft to depth 4 for the start (20 / 400 / 8,902 / 197,281) and five other known positions, compared with a public source.
  Random games from all six against a slow second generator. After every move the FEN reads back as the same position, and taking
  the move back restores everything. By hand: castling out of, through and into check, with b1 attacked or occupied, and after a rook was
  taken; en passant that would open a rank, such as `4k3/8/8/K2pP2r/8/8/8/8 w - - 0 1`.
- The cases stay in `chess/test/`. They move to `shared/fixtures/` when there is a Python version. ESLint gets the rules for `chess/`
  that it has for `engine/`.

### 2. The game

- **Endings, in this order:** checkmate, stalemate, too few pieces, third occurrence, 50 moves, move limit. The same for a loaded
  position, which counts as the first occurrence. Perpetual check is an ordinary repetition.
- **Too few pieces:** bare kings, one knight or bishop, or only bishops on squares of one color. Two knights play on. Blocked walls of
  pawns are not noticed, a deliberate difference to the FIDE rules.
- **The same position:** board, side to move, castling rights, and en passant if it can be played.
- **The counter** restarts with captures and pawn moves. The draw comes at 100, unless that move gives mate.
- **Records:** `"game": "chess"`, `"ruleset": "chess-v1"`, a contract version of their own, `moves_uci`, and `ply_cap` from the start. The limit
  is only for training and evaluation games, in moves of both sides together, as in Xiangqi.
  - Results: `white_win`, `black_win`, `draw`, `ongoing`. Reasons: `checkmate`, `stalemate`, `insufficient_material`, `repetition`,
    `fifty_moves`, `ply_cap`, `resignation`, `agreement`.
  - Moves: `e2e4`, `e7e8q`, castling as `e1g1`. `e7e8`, `e2e4q` and `e1h1` are refused. A queen is never filled in.
- **Proof:** a slow second referee over random games; records read back, and refused when altered. By hand, among others:
  - 1.e4 Nf6 2.Nf3 Ng8 3.Ng1 Nf6 4.Nf3 Ng8 5.Ng1 is a draw, as nobody could take en passant after 1.e4.
  - 1.e4 e5 2.Ke2 Ke7 3.Ke1 Ke8 4.Ke2 Ke7 5.Ke1 Ke8 is not yet one, as the castling rights were lost on the way.
  - `7k/5Q2/6K1/8/8/8/8/8 w - - 99 80`: f7g7 is mate, and f7e7 a draw.

### 3. Search and bots

- **Where a copy of Xiangqi's search would be wrong:**
  - No legal move always loses (`alphabeta.ts:132`). In chess it can be a draw.
  - En passant and promotion look like quiet moves (`:149`, `:173`), and the table of good moves has no room for promotions (`:37`).
  - The bonus for variety and the move at the end forget the promotion (`search.ts:102`, `:123`).
  - Greedy only values what stands on the target square (`bots.ts:41`).
- **Once only captures are searched,** a side that is not in check may also stand still, and stalemate is not looked for, as in
  Xiangqi. The slow minimax of the tests has the same rule, so both still have to agree exactly.
- **The evaluation** has values for the middle game and the endgame, and blends them: the king hides early and comes out late. Without
  pawns, a small lead counts little. Against a bare king, a bonus for driving it to the edge and for bringing the own king closer.
- **All numbers are our own,** as for Xiangqi. No copied tables.
- **Levels:** the same seven names, in one table that the app and the ratings use. Depths 2, 3 and 5 as in Xiangqi. Depth 5 should be fast
  enough, as it takes under 0.2 s on the iPhone there. Depth 7 is measured first; if it is too slow, code-veryhard gets 6.
- **Proof:** mates in 1 to 3 and stalemate traps. 50 random openings with sides swapped for neighbors: at least 65 of 100 points. From 50 random
  starts each, code-medium always wins with king and queen, and code-hard also with king and rook.

### 4 to 6. The app, with no visible change

- **Three neutral names:** `#game` (rules, bots, words), `#view` (drawings) and `#brain` (what the worker runs). They are in `"imports"` of
  `web/package.json` and mean Xiangqi, so that `evaluation/` needs no change. Only the chess build overrides them. Three and not one,
  because the worker must not load React.
- **PR 4** stores what today's code gives, in one folder: saved games of both versions, links, the page's HTML in about 12 states, and
  the styles. It only adds tests.
- **PRs 5 and 6** may not change that folder, nor an expected value in an old test. The one exception: sizes in the styles may become
  variables, and with the values put back the file is the same. Screenshots before and after for what HTML does not show.
- **They already make room for chess:** a move is chosen from the legal ones, so that several with the same squares can wait for a choice;
  and names of moves get the position before the move. PR 5 also type-checks the shared code against chess.
- `web/src/brain.ts` stays where it is: a test in `evaluation/` compares the app's bots with those of the benchmark.
- **Stop rule:** if an old expected value has to change, stop and copy the screens instead. Both PRs come right after each other, while no
  other PR for the app is open.

### 7 and 8. The chess page

- Promotion asks for the piece with four large buttons. Captured pieces, the box and the dots on the board learn about en passant and
  promotion: today they only look at the target square. Castling: tap the king, then the square it goes to.
- It is built by itself into `dist/chess`, after Xiangqi, with its own icons and manifest. First hidden and not in search engines, like
  the speed test page, until Kevin has tried it on the iPhone.
- Saves: `xiangqi.chess.game`, `xiangqi.chess.game.unreadable` and `xiangqi.chess.learning`, as all pages of `kclng.github.io` share one storage.
- The checks in CI and after the deployment have to know both pages.
- **The address `/chess/`** needs a second repository called `chess`, as GitHub gives every repository the address of its name:
  - It only has one small page, whose source and test are here. That loads the live chess page from `/xiangqi/chess/`, so every update
    is there at once, without a password or a second build. If that fails, it forwards to it.
  - Not tried yet: a browser test in PR 8 and Kevin's iPhone have to show that it works. If not, it only forwards.
  - Kevin creates it once: a public repository `chess`, one file to paste, and Pages switched on. We say when, with the exact steps.
  - Nobody should add chess to a home screen before that, as such an app keeps its first address and its own saves.

### 9. Learning mode

The bar, hints and reasons for chess. Until then, the chess page has no Learn button.

## Why this way

- **One engine for both games** would change the code behind the benchmark, all fixtures and the Python comparison. The two differ in the
  innermost parts. The price of two is about 1,000 to 1,500 similar lines, and that a fix in one search may be needed in the other.
- **A copy of the app** would be safest for the live page, but about 2,600 lines twice, and the hardest ones.
- **One build that gets the game as an object** would send it through every screen and about 100 places in the old tests.

## Left out for now

- **Python rules, encoding and a network for chess.** The training loop, reports and comparisons (about 1,900 lines) can be shared. What
  knows the game: the stored data, the planes, the sizes of the network, and mirroring, which is wrong while castling is possible. The
  input would have 19 planes and the policy 4,672 numbers. A position can have 218 legal moves, and our format allows 128. The Python
  package must not be called `chess`, as a well-known library is.
- **Ratings for the chess bots,** on a scale of their own, in a folder of their own.
- Opening books, clocks, offering a draw, Chess960, importing games, chess programs by others.

## Risks

1. PRs 5 and 6 change the app that people use. Hence the trial, PR 4, and the stop rule.
2. Time for each move at depths 6 and 7.
3. Bots that do not win a won ending, and then draw after 50 moves.
4. Chess takes attention from training. Hence the order above.
