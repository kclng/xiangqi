# What the words in a report mean

## Position

One moment in a game, as the side to move sees it, and the move that was played in it. Every average in a report is over positions, and each one counts the same.

## Training games

The games that the network learns from.

## New games

The games that it never learns from: about 1 in 20, chosen by a hash of their moves. All seeds and all networks have the same ones. They come from the same bots as the training games, so they do not show how it does in other kinds of positions.

## Step

One change of the network, after looking at one batch of positions from the training games.

## Epoch

Once through all positions of the training games, in a new order every time. So 1,000 steps with batches of 512 from 110,000 positions are 4.7 epochs.

## After step N

The network as it is after that many steps, and as it would play then. It is measured with positions of the new games, always the same ones: all of them, or a sample if there are more than the setting says. And with as many of the training games. The comparison at the end is always with all new games.

## While training

The same losses, but of the batches it was learning from, and averaged over all steps since the last measurement. So it is a little behind. The network also works differently in training: batch normalization uses the averages of the batch, and not those it has collected.

## Policy loss

How surprised the network is by the move to learn. In one position it is −Σ t(m) · ln p(m), over all legal moves m. Here p(m) is the chance that the network gives the move, and t(m) is how often to play it. In all data so far, t is 1 for the move that was played and else 0, so the loss is −ln p(the move played). A search or a teacher could give several moves a share. 0 is perfect. A loss of 2.3 is as good as choosing among 10 moves by chance, and 1.6 among 5.

## Any move

The policy loss of a player who gives every legal move the same chance: the average of ln(how many legal moves). Who is not below that has learned nothing.

## Value loss

How surprised the network is by the end of the game. In one position it is −Σ r(x) · ln q(x), over win, draw and loss for the side to move. Here q(x) is the chance that the network gives it, and r(x) is 1 for what happened and else 0. Positions of games without a result are left out.

## Always the same

The value loss of always giving the same three chances: how often positions of these games end in a win, draw and loss.

## Total loss

What training makes smaller: policy loss + w · value loss, with w the "value weight" in the settings. With w = 0, the network only learns moves. Each of the two is an average over the positions of the batch that have something to learn for it. Weight decay is not part of the loss: at each step, AdamW also shrinks every weight by the learning rate times the "weight decay", except for biases and normalization.

## Finds the move

In how many of the positions the network's first choice is the move that was played. A position can have several good moves, so nobody gets 100%.

## Checks

Rules of thumb, the same for every run, all about losses:

- Against “any move” and “always the same”: how much lower the loss on new games is than that of a player who knows nothing. If it is hardly lower, the network has learned nothing.
- New against training games: how much higher the loss is on games it has never seen. A large gap means that it learns its games by heart.
- Rise since its best: how much higher the loss on new games is now than at its best step. Averages over three measurements, as a single one can be low by chance. If it rises, training was too long for this much data.
- Measured against while training: only shown if it is too high. Then the averages that batch normalization collected are off.

## Rating

How strong it plays, from 400 games against bots of about its strength. 100 points more means 64% of the points in games against each other. Only differences mean something: code-beginner has 100 by definition, and it says nothing about the ratings of people. The network plays its first choice, without a search. More is in evaluation/README.md.

## Main measure

The rating. It is the one that decides which of two is better, and that is fixed before anybody looks. With many measures, one of them always looks good by chance. The others help to understand why, and are never called "clearly" better.

## 95% range

Where the real value probably is. If it was wrong, we would see a result like ours in fewer than 5 of 100 tries. A difference is clear if its range does not contain 0.

## With other games

The range from the choice of games. We draw as many games again from those we have, some more than once, and look how much the result changes, 10,000 times (bootstrap). Whole games, since the positions of one are much alike. For ratings it is openings, with both games of each. It is about exactly these networks, and not about how they were trained. It takes the ratings of the bots as exact, which they are not. That adds about ±1 point between two groups of five that met nearly the same bots, and up to ±17 between two single networks that met others. We got that from `practice-baseline` and one other group, with the ratings of the bots calculated again from openings drawn with repetition, 300 times.

## With other seeds

The range from the luck in training. The seed decides the first weights and the order of the positions. It is about the way of training, and so it is the one that counts for choosing between two ideas. For two groups of runs, it comes from a permutation test: if both were the same, every way to split the runs into two groups would be equally likely. With fewer than four on one side, it is a prediction interval: how far the mean of that side's runs (up to three) could be from the average of the other side, if they were trained the same way (Student's t). It uses the spread of the other side alone, which needs at least three seeds, and takes it that both sides vary alike. Whichever side has fewer seeds is the one measured against the other, baseline or not. That asks for much more than comparing two groups, as one run can always be a lucky one. With fewer seeds, nobody can say, and the page says "too few seeds". The same seed on both sides is not treated as a pair: with five pairs, an exact test that only changes signs could never be clear (p is at least 0.06). If all seeds of the larger side have the same number, their spread is unknown, and nothing is compared with it.

## p

Twice the chance to see a difference at least as large in this direction, if both ways to train were the same. Below 0.05 counts as clear.

## Wilcoxon

A second opinion about the new games, for one network against another: the p of the signed-rank test. It looks at how many of the games one network does better in, and not at how much better in a single extreme one.

## Baseline

The runs that every other run is compared with. For a single run, the saved one for its data: a simple network, trained with several seeds, whose settings and results are in training/baselines/ in the repository. In an experiment, one of its arms, or that saved one.

## Experiment

One question, with several arms against one baseline, on the same data. Its file is in training/experiments/ in the repository. An arm is runs that only differ in their seed, one way to train. Every value of an arm is the mean over its seeds, with the lowest and highest seed under it. In the table, "unclear: seeds" is clear with other games but not with other seeds, and Pos./s is positions a second in training.

## Data

Two runs had the same data if the digest is the same. It is the SHA-256 of everything in the dataset: positions, legal moves, moves to learn, results, and where each game is from. Losses with other data do not compare, since some games are harder to guess than others.

## Benchmark

The bots and openings that ratings come from. The fingerprint is the start of the SHA-256 of its files. Ratings from another one do not compare.
