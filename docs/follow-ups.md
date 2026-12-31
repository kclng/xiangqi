# Follow-ups

Review notes and deferred items, by the PR or milestone that should pick them
up. Each is either folded into that PR or deferred again there, with the
reason. Remove an item once it is done.

## Milestone 2 (web app)

From PR 2b:

- **Search API for the bot worker.** Decided in PR 2b: search drives one mutable
  `Track` (`engine/src/internal/track.ts`, make/unmake with full adjudication),
  not `GameState` or `legalMoves`/`playMove`. `Track` is internal for now. Export
  a thin wrapper together with the alpha-beta bot that uses it, so its shape
  (move ordering, when to skip the mate test at leaves) comes from a real caller.
- **Zobrist hash**, only if alpha-beta gets a transposition table. Repetition does
  not need one: it uses the exact `positionKey`.

From the PR 1 review, deferred at the time:

- A `development`/source export condition (or Vite alias) for `@xiangqi/engine`,
  so Vite dev mode does not depend on a fresh `dist/`.
- One root `check` script used by CI, the PR template and the README, instead
  of repeating the command list.
- Dependabot for npm and GitHub Actions, grouped, so the pinned action SHAs and
  caret ranges do not go stale.
- When `web/` ships bundled code, the licenses of bundled transitive
  dependencies become attribution obligations in `NOTICE.md`.

## Milestone 3 and later (training)

- **No learned resignation** (Kevin, `docs/decisions.md`, PR 2b decision 3). Keep
  resigning out of the policy encoding and the training targets when the
  encoding is frozen in Milestone 3.
- **No resign cutoff in self-play for now** (same decision). Spec §5, Milestone 5
  lists "resign/adjudication thresholds"; leave the resign threshold disabled, so
  self-play games are played until the rules or the ply cap end them. Revisit
  with Kevin only if self-play throughput makes it worth it.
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
