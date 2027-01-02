# evaluation

How strong bots and networks are, and games for them to learn from. All of it can be made again:
the settings, seeds and results are in this folder, and the same code gives the same games on any
machine. Needs `npm run build` first. Node runs the TypeScript files as they are.

```sh
node evaluation/src/rate.ts runs/first/network.onnx              # its rating: 400 games
node evaluation/src/versus.ts code-easy "depth 2" 50 games.jsonl # two players, 50 openings
node evaluation/src/make-dataset.ts practice-1                   # games to data/practice-1.jsonl
node evaluation/src/label.ts data/practice-1.jsonl data/practice-1-scores.jsonl  # a teacher's scores
node evaluation/src/rate-app.ts                                  # bots of the app that are not in it
node evaluation/src/calibrate.ts                                 # does the benchmark still hold?
```

## What a rating means

- **The scale** is that of Elo. 100 points more means 64% of the points in games against each other,
  200 mean 76%, and 400 mean 91%. code-beginner has 100 by definition. Only differences
  mean something: 0 is nothing special, and who plays worse than it is below. It says nothing about
  the ratings of people.
- **A game** gives 1 point for a win and ½ for a draw. It is a draw after 300 moves of both sides
  together. All other rules are those of the app.
- **An opening** is a position after 8 random moves that a search finds about even. Both players get
  it once as Red and once as Black.
- **The 95% range** comes from drawing the openings again, 1,000 times. The two games of an
  opening stay together, since they depend on each other. It says how much the choice of openings
  matters, and nothing about another training run with another seed. It takes the ratings of the bots as
  exact, which they are not: see their ranges.
- **A network** plays the move it likes most, without a search, with the same runtime as on the phone.
- `rate.ts` first looks for bots of about the same strength, with a few games that do not count. Then it
  plays each of the 200 openings against one of the four nearest. The result is in `strength.json`.

All bots judge a position in the same way, so they have the same blind spots. A network can be
better or worse against them than against others.

## benchmark-1

22 bots and 200 openings. Only four are in the app. The others are the same search with other
settings: how deep it looks, and how often it plays a random move. "depth 2.25" is depth 3 for a
quarter of its moves, and else 2. Each bot played the next two, 400 games a match, and 200 with the two
strongest bots.

| Bot                 | Rating | 95% range      |
| ------------------- | -----: | -------------- |
| **code-hard**       |   1801 | 1718 to 1883   |
| depth 4.5           |   1664 | 1589 to 1738   |
| depth 4             |   1529 | 1465 to 1597   |
| depth 3.5           |   1397 | 1333 to 1467   |
| **code-medium**     |   1256 | 1195 to 1316   |
| depth 2.5           |   1108 | 1054 to 1166   |
| depth 2.25          |   1029 | 976 to 1085    |
| depth 2             |    960 | 911 to 1012    |
| **code-easy**       |    791 | 743 to 840     |
| depth 1.5           |    779 | 732 to 828     |
| depth 1             |    625 | 581 to 669     |
| depth 1, 10% random |    417 | 385 to 451     |
| depth 1, 20% random |    228 | 203 to 256     |
| **code-beginner**   |    100 | by definition  |
| depth 1, 30% random |     53 | 30 to 76       |
| depth 1, 40% random |    -82 | -111 to -54    |
| depth 1, 50% random |   -224 | -263 to -185   |
| depth 1, 60% random |   -393 | -437 to -352   |
| depth 1, 70% random |   -552 | -599 to -507   |
| depth 1, 80% random |   -714 | -770 to -665   |
| depth 1, 90% random |   -906 | -963 to -852   |
| random              |  -1163 | -1228 to -1102 |

The bold ones are in the app.

**It ends at code-hard.** A network that is much stronger wins nearly everything, and then its rating is a
guess with a wide range. From about 2000 on, we need a new benchmark with stronger bots.

**It never changes.** With other bots, openings or ratings, old results would mean something else. An
improvement gets a new folder and number. The same goes for a change to the engine that makes the
bots play differently: a test plays some of the games again, and fails then. It is a sample: of the
strongest bots it only has moves in 12 positions, none of them from an endgame. `calibrate.ts` looks at whole games. Every result names the benchmark and its
fingerprint, and results with different ones must not be compared. The fingerprint is also about how
players are measured: the opponents, the seeds, and the encoding of the network's input. The version of ONNX
Runtime is written down next to it, and a test shows whether a small network still gets
the same score in every opening.

`calibrate.ts` made it. Now that it is finished, the command no longer writes anything: it plays the first
openings of all 41 matches again, and compares.

- `benchmark-1/openings.json`: the openings, and how they were made.
- `benchmark-1/matches.json`: the settings of the bots and all results, one digit for the two games of each
  opening: 0 for two losses, 4 for two wins.
- `benchmark-1/ratings.json`: what follows from them.
- `benchmark-1/replay.json`: hashes of whole games of the quick bots, and single moves of the strongest
  ones, which the tests play again.

## Datasets

`datasets/` has a recipe for each dataset, and what came out: how many games, the size, and the
SHA-256 of the file. The games themselves are too large for the repository. A test plays the first two of
each again. A change gets a new name.

| Dataset      | Games  | What it is                                                            |
| ------------ | ------ | --------------------------------------------------------------------- |
| `practice-1` | 960    | code-medium against itself, to try out whether training works         |
| `practice-2` | 2,880  | the same from other openings: with practice-1, four times the games   |
| `weak-1`     | 20,900 | code-medium against four weak players; learn only code-medium's moves |

No game of a dataset starts from an opening of the benchmark. It can still come to such a position on its
way.

## Files

- `src/players.ts`: who can play, a search with any settings or a network.
- `src/openings.ts`, `src/match.ts`, `src/parallel.ts` and `src/worker.ts`: openings, two games from each, and
  many at once.
- `src/ratings.ts` and `src/strength.ts`: from results to ratings. `src/measure.ts` does that with the benchmark.
- `src/replay.ts`: what the tests play again.
- `src/label.ts`: the teacher's score of every legal move in every position of a dataset's games, for
  `python -m xiangqi.dataset --teacher` (`docs/pretraining-results.md`).
- `src/benchmark.ts` and `src/datasets.ts`: what is stored in this folder.
- `app-ratings.json`: Greedy and code-veryhard, which are in the app but not in the benchmark. code-veryhard
  takes so long that it only plays 32 games, all against code-hard, and so its range is wide.
- `src/calibrate.ts`, `src/rate.ts`, `src/rate-app.ts`, `src/versus.ts` and `src/make-dataset.ts`: the commands above.
