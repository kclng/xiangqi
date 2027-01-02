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

| Arm                                             | Seeds 1–5                    |     Mean | Against the baseline | 95% with other seeds |     p | Verdict             |
| ----------------------------------------------- | ---------------------------- | -------: | -------------------: | -------------------: | ----: | ------------------- |
| baseline                                        | −541, −555, −463, −555, −564 |     −536 |                      |                      |       |                     |
| **A3** weak opponents                           | −464, −301, −272, −331, −325 | **−339** |             **+197** |         +104 to +270 | 0.016 | **clearly better**  |
| **A2** teacher's scores                         | −362, −448, −515, −459, −441 | **−445** |              **+91** |          +22 to +158 | 0.016 | **clearly better**  |
| C2 more updates                                 | −520, −515, −559, −573, −431 |     −520 |                  +16 |           −57 to +87 |  0.58 | no clear difference |
| B2 board bias                                   | −582, −554, −452, −575, −485 |     −529 |                   +6 |           −69 to +90 |  0.92 | no clear difference |
| A1 four times the games                         | −641, −592, −563, −481, −425 |     −540 |                   −5 |         −103 to +106 |  0.92 | no clear difference |
| A3 against A1 (same number of added positions)  |                              |          |                 +201 |          +85 to +316 | 0.016 | **clearly better**  |
| **a2a3p** A2+A3, the teacher on practice-1 only | −248, −293, −234, −210, −229 | **−243** |             **+293** |         +239 to +337 | 0.008 | **clearly better**  |
| **a2a3** A2+A3, the teacher on both             | −275, −364, −270, −339, −246 | **−299** |             **+237** |         +162 to +299 | 0.008 | **clearly better**  |
| a2a3p against A3                                |                              |          |              **+96** |          +26 to +176 | 0.016 | **clearly better**  |
| a2a3 against A3                                 |                              |          |                  +40 |          −50 to +137 |  0.40 | no clear difference |
| a2a3 against a2a3p                              |                              |          |                  −56 |           −129 to +5 |  0.08 | no clear difference |

p = 0.008 is the smallest an exact test can give with five seeds against five: when every seed of one
side is above every seed of the other.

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
| a2a3p    |       2.613 (+0.011 †) |   25.1% (+0.7 †) | **43.9% (+14.7 †)** | 21.3% (−2.1 †) |   **36.7% (+16.3 †)** | **61.1% (+36.3 †)** |
| a2a3     |         2.603 (+0.001) |   25.2% (+0.8 †) | **45.0% (+15.8 †)** | 21.2% (−2.2 †) |   **36.9% (+16.5 †)** | **61.5% (+36.7 †)** |

## A2 and A3 together: resnet_v1r1

The rule was written into [`decisions.md`](decisions.md) before these runs: A2 and A3 together
become the next baseline unless they are clearly worse than A3 alone, or their mean is lower.

- **`a2a3p`** trains on `practice-1-soft` (A2's data) and weak-1 as in A3: the teacher's scores on
  practice-1 only, so it needed no new labels. It is clearly better than A3, by 96, and +293 over
  the baseline, about A2's +91 and A3's +197 added up.
- **`a2a3`** has the teacher's scores on weak-1 as well (`label.ts --only code-medium`, 118 minutes),
  and on both, the move played alone where the teacher's best is 10 soldiers up or more
  (`--won 1000`). In half of weak-1's positions code-medium has already won, and a search two plies
  deep finds 18 moves about as good: without `--won`, the chances there would say any will do.
  It is not clearly different from A3 (+40) or from `a2a3p` (−56, p = 0.08).
- **So resnet_v1r1 is `a2a3p`**, by the rule between the two, also written down before `a2a3` ran.
- The measures on new games do not tell the two apart: `a2a3` finds a few more captures, and the
  rating goes the other way. So the 56 points can well be the seeds. What does differ: `a2a3` has
  the teacher on weak-1, and `--won` on practice-1 too, which changes 5.4% of its positions.
- Over all 40 networks, the rating goes with capture accuracy on weak-1 at 0.87, and with the loss on
  practice-1 at 0.51.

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
- **Teacher scores where the positions are like practice-1's.** On weak-1 they did not help, as far as five
  seeds can tell. Which of its two changes hurt, if any, is a cheap test: `practice-1-soft` with
  `weak-1-soft-won`. Labelling takes about 1½ hours of the 4 cores for weak-1.
- **Make resnet_v1r1 its baseline file,** with runs named `runs/resnet_v1r1-1` to `-5`. The baseline
  format cannot say yet that its data has a teacher's scores; that needs a field first.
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
node evaluation/src/label.ts data/weak-1.jsonl data/weak-1-scores.jsonl --only code-medium
python -m xiangqi.dataset data/practice-1-soft.npz data/practice-1.jsonl --teacher data/practice-1-scores.jsonl
python -m xiangqi.dataset data/practice-1-soft-won.npz data/practice-1.jsonl --teacher data/practice-1-scores.jsonl --won 1000
python -m xiangqi.dataset data/weak-1-soft-won.npz data/weak-1.jsonl --learn-from code-medium --teacher data/weak-1-scores.jsonl --won 1000
training/experiments/pretraining-arms.sh c2 a1 b2 a3 a2 a2a3p a2a3
python training/experiments/cross_eval.py data/practice-1.npz runs/*-[1-5] > runs/cross-eval-practice-1.jsonl
python training/experiments/cross_eval.py data/weak-1.npz runs/*-[1-5] > runs/cross-eval-weak-1.jsonl
python training/experiments/summarize.py > training/experiments/pretraining-arms-results.json
python training/experiments/overview.py > docs/pretraining-results/overview.html
```

The cross-evaluation compares with `runs/baseline-1` to `-5`, the baseline trained again with
`training/baselines/practice-baseline.sh`'s settings. All of it took about 5 hours on the 4 cores,
most of it in training, and the two arms of A2 and A3 with weak-1's labels about 4 more.

| Dataset                       | SHA-256 of the games (`made`) | SHA-256 of the positions |
| ----------------------------- | ----------------------------- | ------------------------ |
| practice-1                    | `7c21924b…`                   | `60f5ad37…`              |
| practice-2                    | `2f92709a…`                   | `298f0cfa…`              |
| weak-1                        | `885e14ee…`                   | `00b10559…`              |
| teacher                       | from practice-1               | `efcd872f…`              |
| teacher, `--won 1000`         | from practice-1               | `db30eeb1…`              |
| weak-1, teacher, `--won 1000` | from weak-1                   | `bd8d047d…`              |

The teacher's scores are `522cb621…` for practice-1 and `174a4621…` for weak-1 (SHA-256 of the
`.jsonl`).
