# Ideas for better pretraining, and the five we tested

January 2027. How we chose what to try for the supervised stage: three ideators, a debate, and a vote
of a council of five. The results of the five arms are in
[`pretraining-results.md`](pretraining-results.md), and what the data and the training look like in
[`pretraining-data.md`](pretraining-data.md).

## How they were chosen

1. **Three ideators** each proposed five first-order ideas. Each took one angle, though any idea was
   allowed:
   - A: the data and the targets.
   - B: the architecture and regularization.
   - C: optimization, the losses and the training process.

   All three had the same brief: the baseline, what we already knew, and the budget. The budget was one
   server with 4 cores and no graphics card, about 6 to 10 hours for everything, and five seeds for each
   arm.
2. **Two rounds of debate.** Each ideator read all 15 ideas, merged the overlaps, challenged the
   costs, and withdrew or refined their own. Two facts changed the debate:
   - **The teacher is nearly greedy.** code-medium's temperature is 5 hundredths of a soldier, so its
     random choice only falls between moves within about 10 points of each other. Its one-hot targets
     are not mistakes. They are arbitrary picks among near-ties.
   - **Games are cheap.** Making practice-1 again took 4 minutes.
3. **A council of five new voters** ranked the eight merged candidates, five picks each. Each voter took
   a point of view: a statistician, an implementation engineer, an ML researcher, the project lead, and
   operations. Their ballots were counted by Borda, 5 points for first place down to 1 for fifth.

## All 15 first ideas

| #   | Idea                                                                          | Came from | What happened                              |
| --- | ----------------------------------------------------------------------------- | --------- | ------------------------------------------ |
| A1  | 3 to 5 times the games, same recipe                                           | A         | **chosen**                                 |
| A2  | Distillation: soft targets from the teacher's score of every move             | A         | **chosen**                                 |
| A3  | Play weak, label strong (one round of DAgger)                                 | A         | became A3-lite, **chosen**                 |
| A4  | A second head that predicts the opponent's reply, only in training            | A         | merged with C4, not chosen                 |
| A5  | Label smoothing over the legal moves                                          | A         | merged with B1                             |
| B1  | Label smoothing ε = 0.1                                                       | B         | kept as a fallback for A2; not needed      |
| B2  | A learned bias for every square (after the stem) and for every move (policy)  | B         | **chosen**                                 |
| B3  | Global-pooling bias in two blocks (as in KataGo)                              | B         | not chosen: likely under 60 points         |
| B4  | Weight decay 0.1 with 2,000 steps                                             | B         | withdrawn: needs its own 2,000-step control |
| B5  | A stronger policy head: 3×3 convolution, and the flags                        | B         | withdrawn: +8% time on the phone           |
| C1  | EMA of the weights                                                            | C         | withdrawn: the cosine already averages     |
| C2  | More updates at the same compute: batch 256 × 2,000 steps                     | C         | **chosen**                                 |
| C3  | Policy loss weighted by the result of the game                                | C         | withdrawn: the teacher is near-greedy      |
| C4  | The opponent's reply as an auxiliary head                                     | C         | merged with A4                             |
| C5  | A small value weight that falls to 0                                          | C         | withdrawn: low prior                       |

## What the debate changed

- **A3 became A3-lite.**
  - The first version (play the network, have code-medium label its positions) needed a labeller and a
    trained checkpoint.
  - A3-lite only plays code-medium against weak players and learns only code-medium's moves. It takes a
    recipe and a few lines.
  - It gets the positions that the rating games are played in, after a weak player's mistakes, and
    code-medium's answers to them.
  - Its added positions are matched to A1's, so A1 is its control:
    - A1 against the baseline measures quantity.
    - A3-lite against A1 measures composition.
- **A2 got a gate.** The labeller had to project at most 60 minutes for all of practice-1, measured on a
  few games first, with B1 label smoothing as the fallback. It passed: about 53 ms of one core for each
  position, so about 25 minutes on 4 cores.
- **C2 absorbed B4.** Both are about how long and in what steps to train. C2 is compute-matched and needs
  only flags.
- **Only the reasoning for A2 changed.** Distillation does not fix wrong labels. It tells the network
  which moves are near-ties, and how much worse the others are, so each position teaches more.

## The vote

| Voter          | 1st | 2nd | 3rd     | 4th     | 5th     |
| -------------- | --- | --- | ------- | ------- | ------- |
| Statistician   | A1  | A2  | C2      | A3-lite | B2      |
| Engineer       | A1  | C2  | A2      | A3-lite | B2      |
| ML researcher  | A2  | A1  | A3-lite | C2      | B2      |
| Project lead   | A2  | A1  | A3-lite | C2      | B2      |
| Operations     | A2  | A1  | C2      | A3-lite | B2      |

Borda points:

| Arm             | Points |
| --------------- | -----: |
| A2              |     22 |
| A1              |     22 |
| C2              |     14 |
| A3-lite         |     12 |
| B2              |      5 |
| all other ideas |      0 |

All five voters chose the same five arms and differed only in their order. B2 was everyone's fifth pick.
Its expected gain, about +20 to +50, is near what five seeds can detect, but it costs about 1 hour of
work and nothing on the phone.

## The final five

| Arm                             | What changes from the baseline                                                                                                                                                                     | Control                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **A2** Distillation             | Chances = ½ for the move played + ½ · softmax(score / 20) over the legal moves. The score is minus a depth-2 search after each move, about code-medium's own depth 3. Same positions as practice-1. | baseline                                          |
| **A1** More games               | practice-1 plus practice-2 (2,880 more games of code-medium against itself, from other openings): 3.97× the positions, so 1,000 steps are about 1.1 epochs.                                          | baseline                                          |
| **C2** More updates             | `--batch 256 --steps 2000 --warm-up 200 --learning-rate 0.0014`: twice the updates, the same positions seen.                                                                                        | baseline                                          |
| **A3-lite** Weak opponents      | practice-1 plus weak-1: code-medium against four weak players, learning only code-medium's moves, with about as many new positions to learn as A1 adds.                                              | A1 (composition), and the baseline                |
| **B2** Board position           | `--board-bias`: a learned number for every channel on every square after the stem, and one for each of the 8,100 moves, both starting at 0 and without weight decay. ONNX shapes are unchanged.    | baseline                                          |

All other settings are those of `training/baselines/practice-baseline.sh`: 6×64, 1,000 steps of 512,
learning rate 0.002, and so on, with seeds 1 to 5. `training/experiments/pretraining-arms.sh` runs
every arm.
