/**
 * Two players against each other, after `npm run build`:
 *
 *   node evaluation/src/versus.ts code-easy runs/first/network.onnx 50 games.jsonl
 *
 * That is 50 openings with two games each, and the games are written to a file, one on each line.
 * A player is a bot of the benchmark, a network, or settings like
 * '{"depth":2,"temperature":5,"random":0,"greedy":0.1}'.
 */

import { writeFileSync } from 'node:fs';
import { readMatches, readOpenings } from './benchmark.ts';
import { playAll } from './parallel.ts';
import { rate } from './ratings.ts';
import { parsePlayer } from './strength.ts';

const [a, b, count = '50', file] = process.argv.slice(2);
if (!a || !b) throw new Error('usage: versus.ts <player> <player> [openings] [file for the games]');
const { bots } = readMatches();
const openings = readOpenings().openings.slice(0, Number(count));
const jobs = openings.map((opening, number) => ({
  a: parsePlayer(a, bots),
  b: parsePlayer(b, bots),
  opening,
  number,
}));
const pairs = await playAll(jobs);
const scores = pairs.map(({ scores: [red, black] }) => red + black);
const single = pairs.flatMap((pair) => pair.scores);
const times = (score: number): number => single.filter((x) => x === score).length;
const share = scores.reduce((sum, score) => sum + score, 0) / 2 / scores.length;
const { rating, low, high } = rate([{ a: 'a', b: 'b', scores: { ...scores } }], { b: 0 })['a']!;
const points = (x: number): string => `${x < 0 ? '-' : '+'}${Math.abs(Math.round(x))}`;
console.log(
  `${a} against ${b}: ${times(1)} won, ${times(0.5)} drawn, ${times(0)} lost. ` +
    `${(100 * share).toFixed(1)}%, ${points(rating)} points (95%: ${points(low)} to ${points(high)})`,
);
if (file) {
  const lines = pairs.flatMap((pair, i) =>
    pair.games.map((game, swapped) => {
      const [red, black] = swapped ? [b, a] : [a, b];
      const provenance = { source: 'evaluation/src/versus.ts', red, black, opening: i };
      return JSON.stringify({ ...game, provenance });
    }),
  );
  writeFileSync(file, `${lines.join('\n')}\n`);
}
