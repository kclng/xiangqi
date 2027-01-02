# The five pretraining arms, against the baseline

January 2027. How the arms were chosen is in [`pretraining-ideas.md`](pretraining-ideas.md), and the
data and training in [`pretraining-data.md`](pretraining-data.md). All numbers are in
[`training/experiments/pretraining-arms-results.json`](../training/experiments/pretraining-arms-results.json).
The comparison pages of `xiangqi.compare` are in [`pretraining-results/`](pretraining-results/), one
per arm. [`pretraining-results/overview.html`](pretraining-results/overview.html) puts every arm on one
page: the ratings of all 30 networks, how often they find captures, and the training curves of every
arm, which the comparison pages of the arms with other data leave out.

Every arm has five seeds with the baseline's settings except for its one change. Every network was
rated on benchmark-1 (400 games, top move, no search). The comparison is with `practice-baseline`, whose
five seeds we trained again here: every network file came out byte for byte the same. "Clearly" means
what it means in the reports: the range is clear of 0 both with other games and with other seeds
(exact permutation test, 5 against 5).

## Ratings

| Arm                                            | Seeds 1–5                    |     Mean | Against the baseline | 95% with other seeds |     p | Verdict             |
| ---------------------------------------------- | ---------------------------- | -------: | -------------------: | -------------------: | ----: | ------------------- |
| baseline                                       | −541, −555, −463, −555, −564 |     −536 |                      |                      |       |                     |
| **A3** weak opponents                          | −464, −301, −272, −331, −325 | **−339** |             **+197** |         +104 to +270 | 0.016 | **clearly better**  |
| **A2** teacher's scores                        | −362, −448, −515, −459, −441 | **−445** |              **+91** |          +22 to +158 | 0.016 | **clearly better**  |
| C2 more updates                                | −520, −515, −559, −573, −431 |     −520 |                  +16 |           −57 to +87 |  0.58 | no clear difference |
| B2 board bias                                  | −582, −554, −452, −575, −485 |     −529 |                   +6 |           −69 to +90 |  0.92 | no clear difference |
| A1 four times the games                        | −641, −592, −563, −481, −425 |     −540 |                   −5 |         −103 to +106 |  0.92 | no clear difference |
| A3 against A1 (same number of added positions) |                              |          |                 +201 |          +85 to +316 | 0.016 | **clearly better**  |

p = 0.016 is the smallest an exact test can give with five seeds against five.

## On the same new games

`cross_eval.py` measured every network on the same held-back games, with the move played as the one
to learn:

- the 56 held-back games of practice-1 (6,284 positions), which are held back in every dataset here;
- the held-back games of weak-1, where only code-medium's 18k moves count.

The table gives the means of the five seeds, with the difference to the five baseline runs. Below the
table, † marks a difference with p ≤ 0.05 by the same permutation test.

|          | practice-1 policy loss | … finds the move |          … captures |  … quiet moves | weak-1 finds the move |          … captures |
| -------- | ---------------------: | ---------------: | ------------------: | -------------: | --------------------: | ------------------: |
| baseline |                  2.602 |            24.4% |               29.2% |          23.4% |                 20.5% |               24.8% |
| A3       |       2.612 (+0.010 †) |     25.0% (+0.6) | **43.6% (+14.4 †)** | 21.3% (−2.1 †) |   **36.2% (+15.8 †)** | **59.9% (+35.2 †)** |
| A2       |   **2.580 (−0.021 †)** |   25.2% (+0.8 †) |      32.6% (+3.4 †) |   23.7% (+0.3) |        21.8% (+1.3 †) |      28.2% (+3.4 †) |
| C2       |         2.596 (−0.005) |     24.7% (+0.3) |        30.0% (+0.8) |   23.6% (+0.2) |        20.8% (+0.4 †) |      25.5% (+0.8 †) |
| B2       |         2.598 (−0.004) |     24.5% (+0.1) |        29.4% (+0.2) |   23.5% (+0.1) |          20.7% (+0.2) |        25.0% (+0.2) |
| A1       |   **2.570 (−0.031 †)** |   25.2% (+0.8 †) |        29.0% (−0.2) | 24.4% (+1.0 †) |        21.2% (+0.8 †) |      26.0% (+1.2 †) |

## What it says

1. **What the positions are matters, not how many there are.**
   - A1 and A3 add about the same number of code-medium positions to practice-1: 345k and 374k.
   - A1's are of the same kind as practice-1's. They make the network copy code-medium clearly better (the
     best loss of all arms), and its rating does not change.
   - A3's are from games against weak players, where pieces hang. That is +197, and +201 over A1.
   - The rating games are against mostly random bots, so the skill they reward is taking what is left
     hanging. A3's networks find code-medium's capture in weak-1 60% of the time, against 25%.
2. **The teacher's scores help, and cost nothing at play time.**
   - A2 has the same positions as the baseline, with half of each target spread over the moves the
     teacher thinks are about as good. That gives +91.
   - It also has a better loss on the move played (−0.021), though it learned a softer target.
   - It improves captures most (+3.4 points on both test sets). A capture is where the teacher's
     scores are furthest apart, so the soft target there is sharpest and most sure.
   - Labelling took 95 CPU minutes for 116k positions, so about 25 minutes on four free cores. Here it
     shared the cores with training, and took an hour.
3. **Three ideas did nothing measurable.**
   - **C2** (twice the updates at the same compute) shows that the +132 from 2,000 steps, found earlier,
     came from seeing the data more often, not from more steps.
   - **B2** (board bias) is learned, but changes neither the loss nor the rating. The padding at the edges
     already tells the network enough about where it is.
   - **A1** is covered in point 1.
4. **The loss we report does not predict the rating.** Over all 30 networks, the rating's correlation
   is:

   | With                                  | Correlation |
   | ------------------------------------- | ----------: |
   | policy loss on practice-1's new games |        0.30 |
   | capture accuracy on practice-1        |        0.77 |
   | capture accuracy on weak-1            |        0.73 |

   Within the arms other than A3 it is still about 0.5. This is the second time a lower loss did not
   mean stronger play (`docs/follow-ups.md`). The quick tests at every checkpoint that the follow-ups ask
   for should start with "takes what hangs".

5. **A3 has a cost.** It finds fewer of code-medium's quiet moves in practice-1 (−2.1 points) and has a
   slightly worse loss there (+0.010). It became a better player against weak bots and a slightly worse
   copy of code-medium. Against stronger opponents that may turn round. A benchmark with stronger bots
   would tell.
6. **Seeds still spread widely.** A1 goes from −641 to −425. Single runs decide nothing, as the README
   says.

## What to do next

- **The first real dataset should mix games against weak players.** Without that, the network never sees
  the positions that it will be rated in and that a casual player on the phone will give it.
- **Teacher scores for every position.** Labelling is cheap at depth 2, and it adds to any data. The next
  test is A3 and A2 together, with teacher scores on weak-1 as well. That takes about 5½ hours of one core
  for weak-1's 374k positions.
- **Add capture accuracy on new games to the report** of every run, next to the loss. It is a much better
  guide to strength, and costs seconds.
- Dropped for now: board bias, more updates at the same compute, and more of the same games alone.
- Left open: the opponent-reply head, global pooling, and a network-played DAgger round. A DAgger round
  is the full A3, and could now reuse `label.ts`.

## Made again

```sh
npm run build -w @xiangqi/engine
node evaluation/src/make-dataset.ts practice-1     # and practice-2, weak-1
python -m xiangqi.dataset data/practice-1.npz data/practice-1.jsonl
python -m xiangqi.dataset data/practice-2.npz data/practice-2.jsonl
python -m xiangqi.dataset data/weak-1.npz data/weak-1.jsonl --learn-from code-medium
node evaluation/src/label.ts data/practice-1.jsonl data/practice-1-scores.jsonl
python -m xiangqi.dataset data/practice-1-soft.npz data/practice-1.jsonl --teacher data/practice-1-scores.jsonl
training/experiments/pretraining-arms.sh c2 a1 b2 a3 a2
python training/experiments/cross_eval.py data/practice-1.npz runs/*-[1-5] > runs/cross-eval-practice-1.jsonl
python training/experiments/cross_eval.py data/weak-1.npz runs/*-[1-5] > runs/cross-eval-weak-1.jsonl
python training/experiments/summarize.py > training/experiments/pretraining-arms-results.json
python training/experiments/overview.py > docs/pretraining-results/overview.html
```

The cross-evaluation compares with `runs/baseline-1` to `-5`, the baseline trained again with
`training/baselines/practice-baseline.sh`'s settings. All of it took about 5 hours on the 4 cores,
most of it in training.

| Dataset    | SHA-256 of the games (`made`) | SHA-256 of the positions |
| ---------- | ----------------------------- | ------------------------ |
| practice-1 | `7c21924b…`                   | `60f5ad37…`              |
| practice-2 | `2f92709a…`                   | `298f0cfa…`              |
| weak-1     | `885e14ee…`                   | `00b10559…`              |
| teacher    | from practice-1               | `efcd872f…`              |
