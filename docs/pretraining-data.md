# The training data and the training process

January 2027, for the pretraining experiment ([`pretraining-ideas.md`](pretraining-ideas.md),
[`pretraining-results.md`](pretraining-results.md)). `training/experiments/analyze_data.py` measured
the numbers from the datasets, and `label.ts` the teacher's scores. The curve is that of baseline
seed 1, which we trained again here: it came out bit for bit the same, and so did its network file.

## The data

|                                      | practice-1            | practice-2                | weak-1                        |
| ------------------------------------ | --------------------- | ------------------------- | ----------------------------- |
| What                                 | code-medium vs itself | the same, other openings  | code-medium vs 4 weak players |
| Games                                | 959                   | 2,879                     | 20,900                        |
| Positions                            | 115,943               | 344,740                   | 736,883                       |
| … with a move to learn               | all                   | all                       | 373,665 (code-medium's)       |
| Plies per game: median (p10–p90)     | 101 (52–239)          | 101 (50–237)              | 35 (15–55)                    |
| Red wins / draws / Black wins / none | 427 / 93 / 391 / 48   | 1,257 / 262 / 1,213 / 147 | 10,449 / 1 / 10,450 / 0       |
| Legal moves, mean                    | 28.2                  | 28.1                      | 34.1                          |
| Pieces on the board, median          | 19                    | 19                        | 27                            |
| The move played takes a piece        | 14.8%                 | 14.9%                     | 43.5% (of code-medium's)      |
| Position repeated in its game        | 4.1%                  | 3.7%                      | 0.3%                          |
| Positions there more than once       | 10.8%                 | 10.0%                     | 4.2%                          |
| Held back (1 game in 20)             | 6,284 pos. (56 games) | 17,713 pos.               | 36,099 pos.                   |

"None" are games that hit the cap of 300 plies, which have no value to learn. Making the data took
4 minutes (practice-1), 22 minutes (practice-2) and 51 minutes (weak-1) while training ran beside it.

What this says:

- **practice-1 is small and of one kind.** 959 games of one bot against itself, 110k distinct
  positions. After ply 20, no position of a held-back game is also in the training games (0.1%).
  So the loss on new games is honest, but it rests on only 56 games, and its ranges are wide.
- **Long endgames weigh a lot.** A quarter of all positions are after ply 120. One game in 10 runs
  longer than 238 plies, and 48 of 959 hit the cap without a result. Many of these positions are
  shuffles with few pieces, and a repeated position in 4% of them. They take up many updates for little
  that matters against weak opponents.
- **practice-2 has the same shape** in every number, so A1 is a clean test of quantity alone.
- **weak-1 is a different world.**
  - Games are about a third as long, and the board is fuller: a median of 27 pieces against 19.
  - code-medium takes a piece with 43% of its moves, against 15% in practice-1.
  - code-medium won every game but one.

  These are the positions of the rating games, where the network plays bots that are mostly random.
  practice-1 almost never has them.

## The teacher's labels

For every position of practice-1 and every legal move, `label.ts` played the move and searched two
plies deeper, about what code-medium knows at depth 3 before it chooses. In 116k positions:

| Measure                                                    | Value            |
| ---------------------------------------------------------- | ---------------- |
| The move played is the best by these scores                | 90.8%            |
| … or within 10 points of it (a tenth of a soldier)         | 97.7%            |
| Moves within 10 points of the best, mean (p90)             | 3.1 (7)          |
| Moves exactly tied at the top, mean                        | 2.0              |
| Top-1 of a perfect imitator that picks among the tied best | 72%              |
| Best minus the median move, median (p90)                   | 100 (540) points |
| Entropy of softmax(score/20), mean                         | 1.54 nats        |

- **So the labels are not noisy, they are ambiguous.** The teacher nearly always plays one of its best
  moves, but on average 2 moves tie exactly and 3 are within a tenth of a soldier.
- **The baseline is far from the limit.** It finds the played move 24% of the time, against the 72%
  that ties allow. It does not know the game well enough yet, which more data or better targets can
  fix. Smoothing the labels would not.
- The teacher's scores move in steps of 10 points, and a temperature of 20 spreads the chances over
  about e^1.54 ≈ 4.7 moves. With half of the target on the move played, about 25% of the soft
  target's weight falls on moves that tie with it.

## The training process

The baseline, seed 1 (6×64, 507k weights, batches of 512, 1,000 steps, a cosine from 0.002):

|  Step | Learning rate | Policy loss, training batches | … training games, as in play | … new games | Finds the move, training games | … new games |
| ----: | ------------: | ----------------------------: | ---------------------------: | ----------: | -----------------------------: | ----------: |
|   100 |        0.0020 |                         2.878 |                        2.822 |       2.856 |                          19.2% |       18.5% |
|   300 |        0.0016 |                         2.713 |                        2.690 |       2.742 |                          22.4% |       20.3% |
|   500 |        0.0010 |                         2.615 |                        2.601 |       2.674 |                          24.1% |       22.3% |
|   700 |        0.0004 |                         2.498 |                        2.509 |       2.641 |                          26.5% |       23.2% |
| 1,000 |        0.0000 |                         2.421 |                        2.417 |       2.613 |                          29.5% |       23.9% |

Playing any legal move has a loss of 3.110.

- **It starts to learn the games by heart after about 2 epochs** (step 450 or so). From there the loss
  on training games falls twice as fast as on new games. At the end, the gap is 0.20, and the network
  finds the move 29.5% of the time in games it knows, against 23.9% in new ones.
- **Batch normalization is fine.** The loss of training batches and that of the same games measured as
  in play stay within 0.04 of each other, so the averages from training fit.
- **Almost all the gain on new games comes while the learning rate is high.** From step 700 to 1,000,
  new games improve by only 0.028, and most of that is the cosine settling.
- **Speed.** 600 to 800 positions a second with 2 threads, when two runs share the 4 cores. So one run
  takes about 12 minutes, and its rating (400 games) about 5 to 7. Making batches costs nothing next to
  that. Once labelling, game generation and two trainings shared the cores, each training fell to 100
  to 200 positions a second. The time on this server goes into the convolutions.
- **The rating is what decides,** and it is noisy. The five seeds of the baseline spread from −564 to −463,
  an SD of about 40. So five seeds against five can only tell differences of about 60 points or more.
