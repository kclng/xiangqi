# xiangqi

A Xiangqi (Chinese chess) bot driven by a neural network, trained with
supervised pretraining followed by reinforcement learning, plus a web app for
playing against saved bot versions on a phone.

**Minimum finish line:** playable on an iPhone against one neural-network
checkpoint at casual strength, hosted on GitHub Pages. Everything beyond that
is a bonus.

The full plan is in [`docs/claude-spec-handoff-v4.md`](docs/claude-spec-handoff-v4.md).
The rules contract shared by all implementations is
[`docs/contract.md`](docs/contract.md); ratified decisions are logged in
[`docs/decisions.md`](docs/decisions.md), and open review follow-ups are in
[`docs/follow-ups.md`](docs/follow-ups.md).

## Layout

| Folder             | What it holds                                       | Status         |
| ------------------ | --------------------------------------------------- | -------------- |
| `engine/`          | TypeScript rules core (npm workspace package)       | rules complete |
| `chess/`           | Chess rules core (npm workspace package)            | rules          |
| `web/`             | Vite + React static app for GitHub Pages            | playable       |
| `training/`        | Python + PyTorch training, self-play and evaluation | rules, network |
| `evaluation/`      | Matches, ratings of bots and networks, datasets     | bots rated     |
| `shared/fixtures/` | Versioned JSON test cases shared across languages   | rules complete |
| `models/`          | `manifest.json` and exported checkpoints            | a first one    |
| `docs/`            | Spec, rules contract, decisions and milestone notes |                |

## Development

Requires Node.js 26.x, the current Active LTS (see [`.nvmrc`](.nvmrc); `nvm use`
picks it up). CI uses the latest 26.x release, so security patches arrive
without a commit; moving to a new major is a deliberate PR.

```sh
npm ci                # install dependencies
npm run dev           # run the web app locally
npm run check         # all checks of the TypeScript side; or one by one:
npm test              # run all tests
npm run build         # build all packages
npm run smoke         # check the built engine and chess packages and web app
npm run typecheck     # type-check, including tests
npm run lint          # ESLint
npm run format:check  # Prettier check (npm run format to fix)
npm run same-page     # build main and this branch, and compare the built app file by file
```

CI runs `npm run check` on every pull request and on `main`, and `npm run check:python` for the
Python side (see [`training/README.md`](training/README.md)). If both pass on `main`, it then
publishes the app to <https://kclng.github.io/xiangqi/>.

## Milestones

- [x] **1. Scaffold and rules engine**
  - [x] PR 1: scaffold, tooling, CI, docs, contract v0
  - [x] PR 2a: board, FEN, move generation, check, transforms, perft
  - [x] PR 2b: game state, adjudication, game records, game fixtures
- [ ] **2. Playable web app against baseline bots** (random, greedy,
      alpha-beta), deployed to GitHub Pages
  - [x] PR 1: board UI, two players on one device
  - [x] PR 2: Pages deployment, saved games, shareable positions
  - [x] PR 3: alpha-beta search, random and greedy bots, in the engine
  - [x] PR 4: bots in the app, in a worker
  - [x] PR 5: a description of each bot, and small fixes from review
  - [x] PR 6: analyze a finished game
  - [x] PR 7: a gentler bot, redo, a look at the other side's moves, a clearer last move, and a rating for every move
        in the analysis
  - [x] PR 8: learning mode, with hints and a bar that shows who is ahead
- [ ] **3. Training skeleton**: Python rules implementation, NN encoding
      contract, end-to-end CPU smoke test, iPhone inference benchmark
  - [x] PR 1: the rules in Python, compared with the TypeScript engine
  - [x] PR 2: what the network sees and answers, in both languages
  - [x] PR 3: the network, untrained, and a speed test for the iPhone
  - [x] PR 4: training data, the training loop and a report for every run
  - [x] PR 5: ratings for networks, a frozen benchmark, and comparisons with a baseline
  - [x] PR 6: ratings in the app, and links with the whole game
  - [x] PR 7: a network as a bot, and training in fp16
  - [x] PR 8: one report for runs and experiments, and the number format chosen for the device
- [ ] **4. Supervised / distillation pretraining**: first real checkpoint,
      playable in the web app
- [ ] **5. Self-play RL** (only if the throughput benchmark shows it is worth
      it)

## Licensing

Original code is MIT-licensed (see [`LICENSE`](LICENSE)). Datasets,
third-party engines and model checkpoints may carry their own terms, recorded
in their provenance metadata; see [`NOTICE.md`](NOTICE.md). No third-party
data, engine code, weights, fonts or artwork are committed before a licensing
review.
