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

| Folder             | What it holds                                       | Status          |
| ------------------ | --------------------------------------------------- | --------------- |
| `engine/`          | TypeScript rules core (npm workspace package)       | move generation |
| `web/`             | Vite + React static app for GitHub Pages            | Milestone 2     |
| `training/`        | Python + PyTorch training, self-play and evaluation | Milestone 3     |
| `shared/fixtures/` | Versioned JSON test cases shared across languages   | in progress     |
| `models/`          | `manifest.json` and exported checkpoints            | Milestone 4     |
| `docs/`            | Spec, rules contract, decisions and milestone notes |                 |

## Development

Requires Node.js 26.x, the current Active LTS (see [`.nvmrc`](.nvmrc); `nvm use`
picks it up). CI uses the latest 26.x release, so security patches arrive
without a commit; moving to a new major is a deliberate PR.

```sh
npm ci                # install dependencies
npm test              # run all tests
npm run build         # build all packages
npm run smoke         # import the built engine package and run it
npm run typecheck     # type-check, including tests
npm run lint          # ESLint
npm run format:check  # Prettier check (npm run format to fix)
```

CI runs the same commands on every pull request and on `main`.

## Milestones

- [ ] **1. Scaffold and rules engine**
  - [x] PR 1: scaffold, tooling, CI, docs, contract v0
  - [ ] PR 2a: board, FEN, move generation, check, transforms, perft
  - [ ] PR 2b: game state, adjudication, game records, game fixtures
- [ ] **2. Playable web app against baseline bots** (random, greedy,
      alpha-beta), deployed to GitHub Pages
- [ ] **3. Training skeleton**: Python rules implementation, NN encoding
      contract, end-to-end CPU smoke test, iPhone inference benchmark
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
