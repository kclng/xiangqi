# evaluation

How strong bots and networks are, and games for them to learn from. All of it can be made again:
the settings, seeds and results are in this folder, and the same code gives the same games on any
machine. Needs `npm run build` first. Node runs the TypeScript files as they are.

```sh
node evaluation/src/rate.ts runs/first/network.onnx              # its rating: 400 games
node evaluation/src/versus.ts code-easy "depth 2" 50 games.jsonl # two players, 50 openings
node evaluation/src/make-dataset.ts practice-1                   # games to data/practice-1.jsonl
node evaluation/src/calibrate.ts                                 # the benchmark itself
```

## What a rating means

- **The scale** is that of Elo. 100 points more means 64% of the points in games against each other,
  200 mean 76%, and 400 mean 91%. code-medium has 1000 by definition. It says nothing about the
  ratings of people.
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
| **code-hard**       |   1545 | 1496 to 1598   |
| depth 4.5           |   1408 | 1368 to 1446   |
| depth 4             |   1273 | 1246 to 1301   |
| depth 3.5           |   1141 | 1114 to 1168   |
| **code-medium**     |   1000 | by definition  |
| depth 2.5           |    852 | 825 to 877     |
| depth 2.25          |    773 | 742 to 800     |
| depth 2             |    704 | 668 to 736     |
| **code-easy**       |    535 | 498 to 571     |
| depth 1.5           |    523 | 484 to 563     |
| depth 1             |    368 | 324 to 412     |
| depth 1, 10% random |    161 | 110 to 211     |
| depth 1, 20% random |    -28 | -81 to 27      |
| **code-beginner**   |   -156 | -216 to -95    |
| depth 1, 30% random |   -204 | -265 to -141   |
| depth 1, 40% random |   -338 | -406 to -274   |
| depth 1, 50% random |   -481 | -558 to -410   |
| depth 1, 60% random |   -650 | -724 to -582   |
| depth 1, 70% random |   -808 | -887 to -735   |
| depth 1, 80% random |   -970 | -1047 to -897  |
| depth 1, 90% random |  -1162 | -1241 to -1086 |
| random              |  -1419 | -1508 to -1338 |

The bold ones are in the app.

**It never changes.** With other bots, openings or ratings, old results would mean something else. An
improvement gets a new folder and number. The same goes for a change to the engine that makes the
bots play differently: a test plays some of the games again, and fails then. Every result names the benchmark and its
fingerprint, and results with different ones must not be compared.

- `benchmark-1/openings.json`: the openings, and how they were made.
- `benchmark-1/matches.json`: the settings of the bots and all results, one digit for the two games of each
  opening: 0 for two losses, 4 for two wins.
- `benchmark-1/ratings.json`: what follows from them.

## Datasets

`datasets/` has a recipe for each dataset, and what came out: how many games, the size, and the
SHA-256 of the file. The games themselves are too large for the repository. A test plays the first two of
each again. A change gets a new name.

| Dataset      | Games | What it is                                                    |
| ------------ | ----- | ------------------------------------------------------------- |
| `practice-1` | 960   | code-medium against itself, to try out whether training works |

The openings of the benchmark are never in a dataset.

## Files

- `src/players.ts`: who can play, a search with any settings or a network.
- `src/openings.ts`, `src/match.ts`, `src/parallel.ts` and `src/worker.ts`: openings, two games from each, and
  many at once.
- `src/ratings.ts` and `src/strength.ts`: from results to ratings.
- `src/benchmark.ts` and `src/datasets.ts`: what is stored in this folder.
- `src/calibrate.ts`, `src/rate.ts`, `src/versus.ts` and `src/make-dataset.ts`: the commands above.
