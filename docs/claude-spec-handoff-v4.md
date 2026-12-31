# Xiangqi Bot — Initial Spec & Claude Handoff (v4)

**Date:** 2026-12-31
**Owner:** Kevin
**Coordinator / spec author:** Muse (planning, research, review — not implementation)
**Implementer:** Claude Code (all code, tests, PRs)
**Status:** Draft v4 after two-stage review — Stage 1: 3 independent
reviewers; Stage 2: 7 validators voting on 9 components (49/63 YES;
per-component tally in §8). Pending Kevin's decisions in §9.

---

## 1. Project goal

Build a small side project: a Xiangqi (Chinese chess) bot driven by a neural
network trained with reinforcement learning, bootstrapped by supervised /
distillation pretraining, plus an interactive web app where Kevin can play
against saved bot versions.

**Minimum viable finish line:** playable on Kevin's iPhone against one NN
checkpoint at casual strength, deployed on GitHub Pages. Everything after
that is bonus, not owed. Each milestone also has a soft timebox in Kevin
review sessions; if a milestone overruns, cut UI/features before engine
correctness.

Success for the project overall (not milestone 1):

1. A correct, well-tested Xiangqi rules engine usable from both the web app
   and the training pipeline.
2. A playable web app (static hosting on GitHub Pages) with a bot-version
   picker, running inference entirely in the browser, usable on iPhone.
3. A training pipeline: supervised/distillation pretraining → self-play RL
   with MCTS (conditional on feasibility, §5 M5) → checkpoint export to
   ONNX → versioned evaluation with uncertainty estimates.

## 2. Constraints and context

- **Budget:** Incremental spend near zero. Kevin already has a Claude
  subscription. No Devin/Replit purchase. Training compute comes later from
  Kevin's own GPU, possibly supplemented by free or by-the-hour cloud GPUs
  — a separate research decision, not part of early milestones.
- **Repository:** Public repo under Kevin's GitHub user, hosted on GitHub
  Pages. Everything committed is world-readable: no secrets, no private
  data, no unlicensed third-party assets. Public is for hosting and
  transparency; outside contributions are not actively sought unless Kevin
  says otherwise. **Kevin is the only person who merges PRs.** Claude must
  not merge its own PRs, commit directly to `main`, enable Pages, or change
  repository settings.
- **License:** Milestone 1 adds **MIT for original project code** plus a
  `NOTICE.md` (MIT copyright holder: Kevin, 2026; dependency-license
  notices for npm/Python packages maintained alongside) stating that
  datasets, third-party engines, and model
  checkpoints may carry separate terms recorded in their provenance
  metadata. Code, data, and checkpoint licensing are separate questions;
  the coordinator's data research (§7) recommends the data/model terms
  before Milestone 4, choosing whatever makes pretraining data easiest to
  use legally. No third-party data, engine code, weights, fonts, or artwork
  may be committed until that licensing review is complete.
- **Kevin's availability:** For the next few days Kevin has no access to his
  personal GPU / larger computer, and his smaller computer has minimal
  internet access. He steers from the Claude iOS app. Early milestones must
  be completable and reviewable from a phone: small PRs, clear summaries,
  CI-verifiable, screenshots/preview links for UI work.
- **iOS inference reality:** ONNX Runtime Web's WebGPU backend is not
  available on iOS Safari, and GitHub Pages cannot set COOP/COEP headers,
  so **assume single-threaded WASM** on Kevin's iPhone until benchmarks
  prove otherwise. Model size and MCTS budgets are set by measured iPhone
  latency (§3), not desktop latency. WebGPU support is a later, optional
  enhancement; WASM-first is the baseline.
- **Simplicity over cleverness:** Side project. Boring, well-understood
  choices, minimal dependencies, code Kevin can read later. No backend
  server, no database unless a later milestone explicitly adds one.

## 3. Architecture (target)

Single monorepo, npm workspaces for the TypeScript side:

```text
repo/
  engine/        # TypeScript Xiangqi rules core (workspace package)
  web/           # Vite + React + TypeScript static app (workspace package)
  training/      # Python + PyTorch training / self-play / eval (from M3)
  shared/fixtures/  # cross-language contract fixtures (versioned JSON)
  models/        # manifest.json + current checkpoint(s), capped (§3.4)
  docs/          # contract.md, decisions, milestone notes, this spec
  .github/workflows/   # CI; Pages deploy added in M2, not stubbed in M1
```

Root scripts: `npm test`, `npm run build`, `npm run lint` /
`format:check` if adopted. CI runs the same root commands the README
documents. `web/` imports `engine/` as a workspace package.

### 3.1 Rules core and the shared contract

- TypeScript rules core shared by the web app. Python training implements
  the same contract independently, validated by shared fixtures **and** a
  cross-language randomized-playout check (M3): fixed seeds, same
  legal-move selection rule, canonical FEN + status after every ply must
  match exactly. Any divergence is a release-blocking contract bug.
- This dual implementation is expedient, not dogma. **Decision gate at end
  of M3:** if Python move-gen/MCTS throughput misses the agreed threshold,
  evaluate (a) accelerated Python (numba/Cython), (b) a shared Rust/C++
  core compiled to WASM + Python extension, (c) an existing Xiangqi
  library if license/correctness/maintenance pass review.
- `docs/contract.md` freezes, in order: coordinates/square indexing and
  FEN/ICCS conventions (M1, §4); game-record format (M1); NN input/policy/
  value encoding with golden tensors (M3, before any data generation).
  Contract changes land in the same PR as the code implementing them, and
  the contract version is recorded in every checkpoint manifest.

### 3.2 Web app

- Vite + React (default, not dogma — dependency budget applies; no router/
  state library unless needed; Preact/vanilla is an acceptable substitute
  if Claude justifies it in the PR). Relative base path (`base: './'` or
  equivalent) so the app works under the Pages project subpath
  `/<repo-name>/`; test the deployed subpath, not only localhost.
- Bot inference via ONNX Runtime Web WASM in a Web Worker; batched leaf
  evaluation with virtual loss so MCTS doesn't pay per-position runtime
  overhead. Difficulty = simulation count + temperature + wall-clock cap.
- **Async bot interface for all bots** (including M2 baselines):
  `chooseMove(request): Promise<MoveResult>` with request IDs,
  cancellation, timeout, search-budget options, optional eval/PV metadata.
  Stale results from superseded requests are ignored; UI shows
  bot-thinking state and stays responsive. Cancellation is real, not
  just ignoring results: cooperative checkpoints inside search and/or
  worker termination+respawn, so a cancelled search doesn't keep burning
  battery or delay the next move. Undo while bot is thinking = cancel
  request, ignore result, undo last full round.
- Board UI: Simplified Chinese piece characters (Kevin's decision
  2026-12-31; system fonts first, no bundled font without license check;
  English-label toggle optional later), enlarged
  invisible hit areas for the 90 intersections, legal-move highlighting,
  move history, undo (full round vs. bot; defined behavior while bot is
  thinking), flip board, new game, play as Red or Black, resign.
  Persist current game/settings in versioned `localStorage` schema with
  corrupt-state recovery; shareable FEN in URL (position only — loading
  it resets occurrence counts unless move history is also encoded).
  Loading/error states for manifest fetch, model download, ORT init, and
  worker failure. No analytics/tracking by default. Accessibility basics:
  color-independent Red/Black distinction, text notation for last move.
- PWA/offline support is a later option, not M2 scope (service-worker
  stale-version risk).

### 3.3 Neural network and inference budget

Architecture is chosen by the latency benchmark, not parameter count:

- **Inference budget (hard constraint, benchmarked M3 on Kevin's iPhone):**
  exported checkpoint ≤ 5 MB target (fp16/int8; 10 MB absolute cap),
  ≤ ~50M MACs/evaluation (counting method documented; benchmark batch
  sizes 1/8/16, report p95 latency), measured single-threaded WASM
  latency ≤ ~50 ms/eval. **Simulation tiers are derived from measured
  latency, not fixed promises:** at 50 ms/eval, 64 sims ≈ 3.2 s and 256
  sims ≈ 12.8 s of network time alone, so default difficulty caps at
  roughly 32–64 sims under a ~3 s/move wall-clock cap; 256-sim tiers are
  reserved for devices/backends measuring ≤ ~10 ms/eval. Difficulty is
  defined by wall-clock budget + measured evals/sec, adaptively. Also
  budget initial download (HTML/JS + ORT WASM + worker + manifest +
  selected model), and test ORT WASM/worker asset loading from the
  deployed Pages subpath. If the benchmark misses, shrink the network
  before training anything real.
- **Trunk:** small ResNet as default (start ~6 blocks / 64 channels; the
  earlier 10×128 upper end is likely too slow for phone MCTS). Consider
  global-pooling/squeeze-excitation branches. Normalization chosen
  consciously (GroupNorm safer than BatchNorm at small batch sizes).
  The encoding contract is architecture-agnostic so the trunk (e.g.
  transformer, NNUE-style) can be swapped without invalidating data.
- **Input:** canonical side-to-move orientation (board flipped and colors
  swapped when Black to move; policy indices transformed accordingly, with
  an explicit inverse map to fixed ICCS coordinates). Planes: 7 piece
  types × 2 (own/opponent), repetition-count plane(s), halfmove-clock
  plane. No history planes (no castling/en-passant analogues in Xiangqi).
  Exact layout frozen in `docs/contract.md` (M3) with cross-language
  golden tensors (FEN → input tensor + legal policy indices) in TS and
  Python tests. Encoding divergence is the classic silent-killer bug.
- **Policy head:** 1×1 convolution to 90 channels over the 9×10 board,
  reshaped to 8100 from-to logits (channel = destination, position =
  origin), masked to legal moves. **No fully-connected policy layer**
  (that would be ~30× the tower). Mirror augmentation must permute policy
  indices consistently, covered by golden tests. Alternative heads
  (direction planes, factorized from/to) may be compared *before* M4 data
  generation; not changed casually after.
- **Value head:** 3-way win/draw/loss softmax from side-to-move
  perspective; MCTS backs up E = P(win) − P(loss). All pretraining labels
  store WDL (or raw scores convertible to WDL), never only a scalar.
  Explicit sign-convention test: mate-in-1 position ⇒ value ≈ +1 for mover.
- Optional auxiliary heads (opponent next move, material, game length)
  may be added in M3 if they don't complicate the exported graph.

### 3.4 Checkpoints and model storage

- Canonical checkpoints live in `models/` with `models/manifest.json`.
  The web build copies only manifest-listed checkpoints to `dist/models/`
  and the manifest to `dist/models/manifest.json`; the app fetches via a
  base-relative URL. Only the selected checkpoint is downloaded; never
  bundled into JS or precached by default. Filenames include version +
  content hash.
- **Storage caps:** no checkpoint > 10 MB; ≤ 50 MB of checkpoints in git
  history without Kevin's approval (git retains deleted files forever).
  Prefer fp16/int8 exports. Beyond the cap, older checkpoints move to
  GitHub Release assets (or another static host) referenced from the
  manifest with URL + SHA-256. External hosts (incl. GitHub Release
  assets) must pass a deployed-origin CORS/redirect download test before
  adoption; otherwise playable checkpoints stay same-origin on Pages.
  Note: Pages-served checkpoints are inherently downloadable by anyone —
  "playable only" is not access control (§9 Q8). Do not use Git LFS for
  Pages-served models without first verifying the deployment path.
  Checkpoint license defaults to **"TBD — do not publish"** until its
  provenance review completes; raw datasets, teacher engines, optimizer
  state, and replay buffers are never committed.
- **Manifest schema per checkpoint** (top-level `schemaVersion` +
  backward-compatibility rule; browser verifies SHA-256 before ORT init
  and falls back to a baseline bot on mismatch/download failure): `id`,
  `name`, `createdAt`, `file`
  (or `url`), `sha256`, `sizeBytes`, `contractVersion`, `ruleset`,
  `onnx: {opset, precision, inputShape}`, `rating: {value, games, anchor,
  confidenceInterval}` (internal rating until calibrated — not "Elo"
  without an anchor), `provenance` (data source, license, teacher, node
  budget), `license`, `defaultSimulations`, known weaknesses.

### 3.5 Pretraining data routes

Supervised/distillation first, then RL. Pure from-scratch AlphaZero is not
the plan. Three routes, scored in parallel by legality, cost, strength,
and learning value (Kevin finds route 2 interesting in its own right, not
merely a fallback):

1. **Existing datasets** — human game records and/or engine-labelled
   position sets, if quality and licensing work for a public repo with
   published checkpoints.
2. **Generate our own dense pretraining data** — trajectories labelled
   with search-improved policy targets and WDL estimates for every
   position. Teacher must be defined (alpha-beta baseline, MCTS+rollouts,
   Pikafish, or bootstrap net — very different strength/cost/license).
   Include DAgger-style coverage: positions the student reaches, labelled
   by the teacher.
3. **Bootstrap from weaker/smaller datasets** — first non-random policy,
   then improve via routes 1–2 and RL.

After a quick licensing/quality screen, pick **one primary route for M4**
and keep the other two as named fallbacks, so this doesn't become a
research project before any bot exists. The routes have different label
semantics; the uniform record must not
hide that. A dataset record is: position incl. repetition/clock state,
top-k policy labels with raw scores, WDL label, game outcome if known,
sample weight, provenance (source, license, teacher + node budget, game
ID). Train/val/test splits are **by game/source, never by position**.
Each route gets a label-semantics note in the M4 design doc before code
is written against it. **M4 cannot start** until a coordinator-approved
**data decision record** exists: chosen route, dataset/teacher + version,
license conclusion covering redistribution, derived-weight publication,
commercial/share-alike limits and source ToS, personal-data stripping
(usernames/chat/identifiers) for human records, label conversion
(score→WDL formula + calibration check, top-k truncation/renormalization),
deduplication (incl. mirror-equivalents and cross-split position leakage),
class/outcome balance, sample weighting, data volume, generation/storage
budget, splits, and held-out policy/value acceptance thresholds. A
dataset-card template (source URL, retrieval date, version/hash, license
snapshot, permitted uses) is part of that record.

### 3.6 Evaluation

- Color-swapped pairs from a fixed opening suite (source/license recorded;
  held out from training data where practical). Eval settings (sims,
  temperature, adjudication, seeds, ruleset/contract versions) recorded
  with results in machine-readable form.
- Every reported rating includes games played, score, and 95% confidence
  interval (100 games ⇒ roughly ±70 Elo; 400 ⇒ ±35). Paired results use
  pentanomial/SPRT-style analysis where feasible.
- Default eval: 100–200 color-swapped paired games vs. predecessor with
  95% CI plus one alpha-beta anchor. **Promotion gate pre-registered**
  for checkpoints that ship as defaults, e.g. ≥55% over ≥400 games
  (200 opening pairs) vs. predecessor, or SPRT pass with H0/H1 Elo bounds
  and α/β stated in advance. Pentanomial/SPRT and Pikafish anchors are
  upgrades, not prerequisites for every checkpoint. Guard against
  checkpoint-selection bias with a confirmation match / untouched opening
  suite for promoted checkpoints. Primary strength evals use deterministic
  move selection or fixed recorded temperature.
- Baseline ladder with headroom: random and material-greedy are sanity
  checks only (they saturate); alpha-beta at several depths and
  node-limited Pikafish at several node caps are the discriminating
  anchors. Saturated baselines are retired.
- Training adjudication must match web-app adjudication exactly, or eval
  numbers won't reflect deployed play.

## 4. Xiangqi rules — correctness requirements

### 4.1 Coordinates and notation (frozen in contract v0, M1)

- Files `a`–`i` = `file 0..8` from Red's left to right (Red at bottom);
  ranks `0`–`9` from Red's back rank to Black's back rank.
  Square index `sq = rank * 9 + file` (`a0=0`, `i0=8`, `a9=81`, `i9=89`).
  Display flipping never changes coordinates.
- FEN lists ranks 9→0, files a→i within each rank. Canonical output is
  Pikafish/xqbase style: pieces `KABNRCP/kabnrcp` (uppercase Red), side
  `w` = Red / `b` = Black, then `- - halfmove fullmove`. Initial position:
  `rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1`
- ICCS/UCCI moves are lowercase from-to, e.g. `h2e2` (Red's right cannon
  to the center file). Chinese notation is a later UI nicety.
- FEN parser has `strict` and `permissive` modes. Permissive accepts
  documented case-preserving aliases (`E→B`, `e→b`, `H→N`, `h→n`; side
  field `r→w`) and board-only FEN for dataset
  ingestion, normalizes to canonical, and reports every normalization.
  Strict rejects structurally impossible positions: not exactly one general
  per side, generals facing, side-not-to-move in check, advisors/elephants
  off reachable points, soldiers on impossible ranks/files (pre-river
  soldiers only on files a,c,e,g,i), piece-count maxima
  exceeded, palace/river violations, rank not summing to 9, halfmove clock
  out of range. Serialization always emits canonical FEN.

### 4.2 Move legality

- Piece movement: General (palace, 1 orthogonal), Advisor (palace, 1
  diagonal), Elephant (2 diagonal, no river crossing, blocked by "eye"),
  Horse (1 orthogonal + 1 diagonal outward, blocked by hobbling piece),
  Chariot (orthogonal sliding), Cannon (orthogonal sliding; capture needs
  exactly one screen of either color; non-capturing moves may not jump),
  Soldier (forward; sideways after crossing river — Red rank ≥5, Black
  rank ≤4; never backward).
- **Flying generals:** generals may not face on an open file; a move
  exposing this is illegal.
- `legalMoves(position)` returns only moves by the side to move that
  capture no friendly piece, **never capture a general**, and leave the
  mover's general neither in check nor facing. `isSquareAttacked` is
  defined independently and includes cannon-screen, horse-hobble,
  elephant-eye, soldier-direction, and flying-general attacks.
  Transforms are defined exactly: mirror = `file → 8-file`; color-swap =
  `rank → 9-rank` + swap piece case/side; contract states how ICCS, FEN,
  policy indices, clocks, and occurrence counts transform.
- No legal moves = loss; reason `checkmate` if in check, else
  `stalemate` (stalemate loses in Xiangqi, unlike Western chess).
- Insufficient-attacking-material draws: deferred to M3 (training
  adjudication design); until then such games end by repetition/no-capture/
  ply-cap, with the self-play cost noted.

### 4.3 Position vs. game state; adjudication

- Engine distinguishes `Position` (board, side to move, halfmove clock,
  fullmove number) from `GameState` (initial position, move history,
  position-occurrence counts, result/reason, ruleset ID). Legal move
  generation operates on `Position`; repetition/final adjudication on
  `GameState`. `applyMove` returns a new `GameState` or an undo token
  restoring occurrence counts and counters exactly.
- Status model: `ongoing | red_win | black_win | draw`, with
  `reason: checkmate | stalemate | perpetual_check | repetition |
  no_capture | ply_cap | resignation | agreement`, and `in_check` as a
  separate boolean.
- **Ruleset `house-v1` (Kevin's decision, 2026-12-31):**
  position identity = board + side to move, excluding counters; initial
  position counts as occurrence 1. On third occurrence, examine the
  interval of moves after the second occurrence up to and including the
  move producing the third: if exactly one side gave check on every one
  of its moves in that interval, that side loses (`perpetual_check`);
  otherwise draw (`repetition`). Perpetual chase is not adjudicated in v1
  — documented known deviation. 120 consecutive halfmoves without a
  capture = draw, unless the final move mates/stalemates (win takes
  precedence). Training games additionally have a configurable ply cap
  (default 300) = draw, with precedence below mate/repetition. Ruleset ID
  is recorded in game records, eval results, and checkpoint manifests.
  Alternative if Kevin prefers simplicity: pure threefold-repetition draw,
  accepting that perpetual check then forces draws and training labels
  will teach that. One of these must be chosen before M1 PR 2 — not left
  to the implementer.
- Minimal game-record format (M1): `{ruleset, initial_fen, moves_iccs,
  result, reason, provenance}`.

### 4.4 Fixtures and perft

- Shared fixtures in `shared/fixtures/`, versioned JSON schema, each case
  with provenance (published perft / handcrafted rule case / generated
  regression — generated fixtures are regression evidence, not correctness
  evidence). Contents: canonical sorted legal moves, `in_check`,
  status/reason, FEN round-trips, invalid-FEN cases, alias normalization,
  move sequences with expected FEN after each ply, repetition/history
  cases, mirror and color-swap transform cases.
- Perft from initial position must match published counts: depth 1 = 44,
  2 = 1,920, 3 = 79,666, 4 = 3,290,240. Depths 1–3 in CI; depth 4 in CI
  if runtime allows, else scheduled/manual workflow. At least two
  additional published perft positions with source citation, original FEN
  + dialect, canonicalized FEN, expected counts; if no reliable source is
  found, flag in PR rather than inventing counts.

## 5. Milestone plan

### Milestone 1 — Scaffold + rules engine (two sequential PRs)

**PR 1:** monorepo scaffold (npm workspaces), tooling (strict tsconfig,
Vitest, minimal lint/format, Node Active LTS pinned in `.nvmrc` + CI),
`.github/pull_request_template.md`, root README (goal,
architecture, dev commands, milestone checklist, licensing note), MIT
LICENSE + `NOTICE.md`, `docs/contract.md` v0 (§4.1 coordinates/FEN/ICCS,
§4.3 status/game-record, repetition decision), CI workflow running root
test command, placeholder READMEs for `web/`, `training/`, `models/`
(stating purpose/status; no fake placeholder app). No Pages workflow yet.

**PR 2** (after PR 1 merges, unless Kevin approves combining): `engine/`
implementation per §4, unit tests (piece movement incl. cannon screen /
horse hobble / elephant eye, palace/river, flying generals, stalemate
loss, FEN round-trip + invalid cases, repetition), perft, shared
fixtures.

Acceptance: CI green; perft matches; PR summaries include test counts,
perft results, files changed, decisions needing ratification, deferred
items. No stub presented as working.

### Milestone 2 — Playable web app vs. baseline bots

- Board UI per §3.2; baseline opponents behind the async bot interface:
  random, material-greedy (1-ply), alpha-beta with material + piece-square
  eval at low depth (record depth/eval terms/deterministic tie-breaking;
  piece-square tables hand-authored in-repo or cited to a licensed source;
  it doubles as weak teacher + eval anchor later).
- Pages deploy workflow (least-privilege permissions, deploy from `main`
  only, no `pull_request_target` for untrusted code, pinned action
  versions, no secrets).
- **Acceptance includes Kevin's iPhone smoke test** on the deployed URL:
  first load, touch selection, legal-move highlights, bot reply, undo,
  flip, new game, play as Black, portrait/landscape, no scroll/zoom while
  playing, readable glyphs. UI PRs include screenshots or preview link.

### Milestone 3 — Training skeleton + contract finalization

- Finalize NN encoding in `docs/contract.md` (§3.3) with golden tensors.
- Python package: position/move implementation passing shared fixtures +
  randomized cross-language playout check; dataset record/loader per
  §3.5; model definition; training loop with checkpointing/resume; ONNX
  export; eval harness per §3.6.
- **End-to-end smoke test on CPU:** tiny model, synthetic data, few
  training steps, miniature MCTS, ~10 self-play games, match between two
  random-weight checkpoints, ONNX export verified via `onnxruntime-node`,
  plus browser ORT-Web/WASM load check on the deployed page. Value-sign
  test included.
- **iPhone inference benchmark** against §3.3 budget; architecture size
  decision recorded. Self-play throughput benchmark (games/hour,
  evals/sec) to inform M5 feasibility. Dual-implementation decision gate
  (§3.1).

### Milestone 4 — Supervised / distillation pretraining

- Depends on coordinator research (§7): route selection (§3.5), dataset +
  licensing, or dense-data generation design (teacher, label density,
  compute/storage budget, dedup).
- Train, evaluate vs. ladder, export first real checkpoint, manifest entry
  with full provenance, playable in web app. Known weaknesses (e.g.
  repetition-rule exploitation) documented in manifest/README.

### Milestone 5 — Self-play RL (conditional)

- **Gate first:** end-to-end self-play throughput benchmark on Kevin's GPU
  (games/hour, evals/sec, GPU utilization) with explicit expected
  games/day and positions/day. Numeric pass/fail thresholds (minimum
  games/day, positions/day, GPU utilization) are set by Kevin/coordinator
  after the M3 benchmark and **before** M5 design begins — Claude does not
  invent them. Before M5 training, pre-register: compute/position budget,
  primary endpoint vs. pretrained checkpoint, checkpoint-selection rule,
  seed/replication plan, and an equal-compute distillation/expert-iteration
  comparator. If throughput can't plausibly move the rating,
  re-scope toward more distillation / expert iteration instead of forcing
  RL. RL is a conditional stage, not a presumed climax.
- Design targets if proceeding: 32–128 sims/move with playout-cap
  randomization (full search ~25% of moves; only full-search positions
  carry policy targets), Gumbel-AlphaZero or forced-playout/policy-pruning
  at low sim counts, resign/adjudication thresholds, opening
  randomization, batched GPU inference. Port hot path (numba/Cython/Rust)
  if Python caps throughput.
- Opponents: latest checkpoint + random past checkpoint by default;
  evaluation against a small fixed pool. Full population/PSRO only if
  cycling is actually observed.
- Compute plan (own GPU and/or cloud) decided before this milestone.

### Later / optional

Pikafish as eval opponent/teacher (license terms per §7), Chinese move
notation, game-record import/export, opening book, puzzles, int8
quantization, WebGPU backend, PWA, searchless policy-only mode (0–16
sims may be the best phone product even if MCTS is stronger on desktop).

## 6. Working agreements for Claude

- Small, reviewable PRs; one milestone sub-part per PR. Kevin merges.
- PR template: summary, screenshots/preview for UI, exact test commands +
  results, decisions needing ratification, deferred items, risk notes.
- Tests alongside features for engine/contract code; perft + fixtures are
  non-negotiable regression guards.
- No paid services, no API keys, no large binaries beyond §3.4 caps, no
  dataset/engine/font/artwork downloads without Kevin's go-ahead
  (licensing review first).
- Ambiguous or apparently wrong spec points: flag and ask, don't silently
  choose — especially rules, coordinates, and encoding.
- `docs/` stays current in the same PR as implementing code.
- Workflow security: least-privilege `permissions:`, pinned actions,
  deploy from `main` only, no secrets in repo.

## 7. Coordinator (Muse) research queue

1. **Pretraining data:** score all three routes (§3.5) — existing human/
   engine-labelled datasets (quality, size, format, license for public
   repo + published checkpoints); cost/design of generating our own dense
   labelled trajectories (teacher positions/sec at chosen node budget,
   storage, dedup); weaker/smaller bootstrap corpora. Recommend
   code/data/model license combination.
2. **Teacher engine terms:** Pikafish GPL-3.0 + NNUE-weights license —
   which uses (eval opponent, labelling, distillation, publishing derived
   weights) are permissible.
3. **Training compute:** free tiers vs. by-the-hour GPU vs. Kevin's GPU;
   session limits, checkpoint persistence, cost per iteration at our size.
4. **Prior art:** AlphaZero-style Xiangqi, JiangJun (MCTS+PSRO,
   non-transitivity), searchless/distilled nets — what to borrow at our
   scale.

## 8. Review record and decisions log

Stage-2 validator votes (7 validators × 9 components, YES = agree +
sufficient): A Goal/constraints/license 7/7 · B Architecture/hosting 6/7 ·
C Rules/contract 4/7 · D Web/iOS 7/7 · E NN/inference budget 5/7 ·
F Pretraining data 3/7 · G Self-play RL 5/7 · H Evaluation 6/7 ·
I Milestones/workflow 6/7. Total 49/63. Least unanimous: F (data route/
teacher/license not yet decided — gated by the M4 data decision record),
C (repetition choice, since decided house-v1; scope concern), E (latency/sim-tier
arithmetic — fixed in v4), G (RL feasibility thresholds — now gated).


- 2026-12-31: Muse coordinates/researches/reviews; Claude Code implements.
  Public repo under Kevin's user; GitHub Pages; MIT for original code,
  data/model terms TBD by research; pretraining routes §3.5 all open,
  own dense data generation explicitly interesting. No Devin/Replit.
- 2026-12-31: Simplified Chinese piece glyphs. Kevin will add this spec
  to the GitHub repo himself.
- 2026-12-31: repetition ruleset = `house-v1` (perpetual check loses).
  Repo name: `xiangqi` (public, under Kevin's GitHub user).

## 9. Open questions for Kevin

1. ~~Repo name~~ Decided: `xiangqi`; Kevin adds this spec to `main` at
   `docs/claude-spec-handoff-v4.md` himself before the first Claude session.
2. ~~Repetition~~ Decided: `house-v1` (perpetual check loses).
3. ~~UI glyphs~~ Decided: Simplified Chinese.
4. iPhone move-time target: snappy (~1–3 s) or stronger/slower (~5–10 s)
   at highest difficulty?
5. Strength ambition: casual, strong-amateur, or as-strong-as-budget-allows?
6. GPU model/VRAM and rough hours/week it can run (M5 feasibility input).
7. Is distilling from Pikafish acceptable in principle, beyond legality —
   "my bot learned" vs. "my bot is strong"?
8. Checkpoints published for download, or only playable in the web app?

---

## Appendix: suggested first prompt to Claude

> Preflight: this repo is `xiangqi`; repetition ruleset is `house-v1`
> (decided). Do not start until `main` contains this spec at
> `docs/claude-spec-handoff-v4.md`. Read the spec in full. If it is absent,
> stop and ask me to add it; do not reconstruct the spec from this prompt.
> Implement **Milestone 1, PR 1 only** (scaffold, tooling, CI, README,
> MIT + NOTICE, `docs/contract.md` v0). Create a feature branch and open a
> PR against `main` using the PR template requirements in §6. Do not merge
> your own PR, commit to `main`, enable GitHub Pages, or change repository
> settings. Flag any spec ambiguity instead of choosing silently.
