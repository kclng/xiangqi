# web

Static Vite + React + TypeScript app for playing Xiangqi, to be hosted on GitHub
Pages. See §3.2 of the [spec](../docs/claude-spec-handoff-v4.md).

**Status:** Milestone 2 complete, except for the test on Kevin's iPhone. Play against
a bot as either side, or against a person on the same device; close the page and
carry on later; share a position as a link; get hints in learning mode; analyze a finished
game.

```sh
npm run dev     # from the repository root; no engine build needed
npm run dev -w @xiangqi/web -- --host   # also reachable from a phone on your network
npm test -w @xiangqi/web
npm run build -w @xiangqi/web && npm run preview -w @xiangqi/web
npm run test:browser   # plays the built app in Chrome, or in the browser CHROME points to
```

## Speed test

`speed.html` measures how fast networks of four sizes run on a device. It is for us and not linked
from the game. `src/speed/worker.ts` does the measuring, and makes up the weights, so that no
weights have to be stored. `training/xiangqi/speed_networks.py` makes the files in
`src/speed/networks/`, with the answers that the page must get.

Every network is measured in two rounds, the second in the opposite order, so that a device that gets
warm shows up as a difference. The times are means over about a second, because Safari's clock only
shows whole milliseconds. They are for the network alone: the work of a search comes on top.

## How it is put together

- `src/session.ts`: the app's state and a reducer: the game's history, the
  selected piece, what redo would bring back, and which side is at the bottom. No React or DOM. Rules come
  only from the engine's `GameState`; undo goes back to an earlier one, against a bot to the
  player's last turn.
- `src/Board.tsx`: one SVG drawing (hidden from screen readers) under a grid of 90
  invisible buttons, one full cell each, which take every tap and key. Flipping
  changes only where squares are drawn, never their coordinates.
- `src/Players.tsx`: the two players, above and below the board: picture, name, turn and
  captured pieces. The pictures are drawn for this app.
- `src/controller.ts`: owns what is on screen and keeps it in step with the saved game,
  which all tabs share. It checks storage right before every change, so that an old tab
  cannot overwrite a newer game, and saves at once. No React or DOM, so two tabs are
  two controllers in a test. The check and the write are not one atomic step; that
  would only matter for moves made in two tabs within the same few milliseconds.
- `src/storage.ts`: the saved form of a game, an engine game record in a versioned
  wrapper with the opponent.
- `src/bots.ts`: the list of bots, and `ChooseMove`, the one way the app asks any bot for
  a move. `src/brain.ts` says what each bot does.
- `src/worker-bots.ts` and `src/worker.ts`: the two ends of the worker the bots run in.
  Cancelling kills the worker, so the work really stops. The next move starts a new one.
- `src/network-bots.ts` and `src/net-worker.ts`: the same for the bots with a network, in a
  worker of their own. It loads ONNX Runtime and the network only in a game with such a bot,
  and keeps them: a cancelled move only has its answer ignored. `src/network.ts` says how the
  bot picks its move, and `src/models.ts` checks `models/manifest.json`.
- `src/bot-player.ts`: asks the bot whenever it is to move in the game on screen, and
  cancels as soon as that game changes.
- `src/analysis.ts`: the look back at a finished game: what each position is worth and how
  good each move was. It asks the same worker, one position at a time. `src/Review.tsx`
  shows it, with a graph to drag through.
- `src/coach.ts`: learning mode: who is ahead in the game on screen, and the hints, from a
  second worker, so that it can look while the bot thinks. `src/tips.ts` finds why a move is
  good, and what stands in the way of a cannon or a horse. `src/Learning.tsx` shows the bar and
  the buttons.
- `src/NewGame.tsx`: the dialog that chooses the opponent.
- `src/link.ts`: links to a game, `#game=` with every move, and to a position, `#fen=` and the FEN with `_`
  for spaces.
  `src/browser.ts`: the share sheet and the address bar.
- `src/App.tsx`: puts the screen together, with controls, what just happened, and the
  move list. `src/text.ts`: all wording.
- `src/style.css`: sizes the board to fit a phone screen without scrolling, in both
  orientations. Very small windows scroll instead of shrinking the board further.
  Pinch-zoom is off, because the board takes every touch and a zoomed page could
  not be zoomed back from it; the system zoom still works.

The app imports the engine's TypeScript source through an alias (in
`vite.config.ts` and `tsconfig.json`), so it can never run against a stale build.
`npm run smoke` covers the built engine package.

## Bots

| Bot           | Plays                                                                      |
| ------------- | -------------------------------------------------------------------------- |
| Random        | any legal move                                                             |
| Greedy        | a win at once, else the most valuable capture                              |
| code-beginner | plays Greedy's move 2 times in 5, else code-easy's                         |
| code-easy     | search 2 plies deep, temperature 25, so it also picks somewhat worse moves |
| code-medium   | search 3 plies deep, temperature 5, which only varies its games            |
| code-hard     | search 5 plies deep, temperature 5                                         |
| code-veryhard | search 7 plies deep, temperature 5                                         |
| net-first     | a network, without a search: any move, by its chances at temperature 0.5   |

The names, descriptions and jokes are in `src/bots.ts`. `code-` stands for a search written by
hand, and `net-` for a neural network. The saved ids are `beginner`, `easy`, `medium`, `hard`,
`veryhard` and `net-first`, which is also the network's id in `models/manifest.json`.

The dialog calls a ply a "move": code-medium looks at its own move, the reply, and its next
move. Ratings from [`evaluation/`](../evaluation/README.md), where
100 points more means 64% of the points in games against each other:

| Bot           | Rating |
| ------------- | -----: |
| Random        |  −1163 |
| net-first     |   −469 |
| Greedy        |   −269 |
| code-beginner |    100 |
| code-easy     |    791 |
| code-medium   |   1256 |
| code-hard     |   1801 |
| code-veryhard |  ≈2100 |

Greedy, code-veryhard and net-first are not in the benchmark, which never changes:
`evaluation/app-ratings.json` has their ratings, with all results. code-veryhard only played 32
games. net-first is rated with its chance, as in the app: the same network without any has −371.

The matches have no time limit. In the app, the 60 s cap can cut code-veryhard short.

- **Every game has a random seed**, saved with it. After a reload, or an undo and the same
  move, the bot plays the same reply.
- **60 seconds is the most a bot may take**, not counting time the page is asleep. The
  worker is told to finish 5 seconds earlier, with the deepest search it has completed. If
  it does not answer by the limit, it is killed and the greedy bot's move is played.
- **A worker that dies is replaced.** A phone may stop it without telling the page, so it
  sends a sign of life every second. After 10 seconds of silence a new one takes over. The
  time shown includes the wait.
- **All tabs that show a game think about its next move.** They come to the same one, and
  the first to finish plays it.
- **The worker is part of the page's script**, not a file of its own. Such a file could be
  gone from the server after an update while an older page is still open.

## Saved games in Safari

If you use Safari for seven days without opening the app, Safari may delete its saved
game. An app added to the home screen is exempt, but has its own saved game, separate
from Safari's.

## Deployment

Each push to `main` that passes CI is published to GitHub Pages by the `deploy` job in
`.github/workflows/ci.yml`, which then fetches the live page and its files. The
repository's Pages source must be "GitHub Actions". If only `deploy` fails, "Re-run failed
jobs" works for a day, as long as GitHub keeps the build; after that, re-run all jobs. Files in `public/` are copied as
they are. `icon.svg` is original artwork, drawn without a font; the two PNGs are
renderings of it at 180 and 512 pixels, so redo them if it changes.

Needs Safari 16.4 or a browser of similar age (March 2023), Vite's default target.

Piece characters use the device's own Chinese font; none is bundled. Red pieces
are light discs and Black pieces dark ones, so the sides differ without color.

## Analysis

- **Two passes.** First every position is searched 3 plies deep, as far as code-medium looks, so
  there are ratings within a second or two. Then again at 5 plies, as far as code-hard, and those
  ratings replace the first ones one by one. Neither has the bots' randomness. The lead is shown
  for Red, in soldiers. Games of 34 to 118 plies took 8 to 13 s on the server, with three
  analyses at once. The whole has no time limit, but Done stops it.
- **Every move is rated** by what it gave away against the best one, in soldiers: strong
  (nothing), standard (less than 1), poor (1 to 2) or blunder (2 or more). Leads beyond 10
  soldiers count as 10, so that nobody is blamed for winning more slowly. The graph marks the
  three worst blunders of each side.
- **Both moves must be seen equally far**, or a move would be blamed for harm that had
  already been done. So the played move is compared at one ply less, from the position after
  it. If the lead drops only on a further look, all moves are searched again one ply deeper, at 4
  or 6 plies. For the same reason, no move is judged by a score from each pass. If time runs out
  for a position, the moves next to it keep their first rating.
- **It is as good as the search**, no better: a deep plan can look like a mistake to it.
