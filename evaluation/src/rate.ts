/**
 * Rates a network: `node evaluation/src/rate.ts runs/first/network.onnx`, after `npm run build`.
 *
 * 400 games, which take some minutes. Writes `strength.json` next to the network. Instead of a
 * network, it also takes any bot of the benchmark by its name, to see whether the rating is right.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BENCHMARK, fingerprint, readMatches, readOpenings, readRatings } from './benchmark.ts';
import { playAll } from './parallel.ts';
import { parsePlayer, strengthOf } from './strength.ts';

const [name, count] = process.argv.slice(2);
if (!name) throw new Error('usage: rate.ts <network.onnx, or a bot> [openings]');
const { bots } = readMatches();
const { openings } = readOpenings();
const ratings = Object.fromEntries(
  Object.entries(readRatings()).map(([bot, { rating }]) => [bot, rating]),
);
const player = parsePlayer(name, bots);

const start = performance.now();
let games = 0;
const strength = await strengthOf(
  async (bot, numbers) => {
    const jobs = numbers.map((number) => ({
      a: player,
      b: bots[bot]!,
      opening: openings[number]!,
      number,
    }));
    games += 2 * jobs.length;
    return (await playAll(jobs)).map(({ scores: [red, black] }) => red + black);
  },
  ratings,
  Math.min(Number(count ?? openings.length), openings.length),
);

const { rating, low, high, atTheEdge } = strength;
const against = strength.matches.map(({ b, scores }) => {
  const points = Object.values(scores);
  return {
    bot: b,
    rating: ratings[b]!,
    games: 2 * points.length,
    score: points.reduce((sum, score) => sum + score, 0) / 2 / points.length,
  };
});
const seconds = Math.round((performance.now() - start) / 1000);
for (const { bot, rating: its, games: played, score } of against) {
  console.log(`${(100 * score).toFixed(1)}% of ${played} games against ${bot} (${its})`);
}
const edge = atTheEdge ? ' It got the same in every game, so this is only a limit.' : '';
console.log(
  `${name}: ${Math.round(rating)} (95%: ${Math.round(low)} to ${Math.round(high)}) on ` +
    `${BENCHMARK} ${fingerprint()}.${edge} ${games} games in ${seconds} s.`,
);

if ('network' in player) {
  const result = {
    benchmark: BENCHMARK,
    fingerprint: fingerprint(),
    network: createHash('sha256').update(readFileSync(player.network)).digest('hex'),
    rating: Math.round(rating),
    low: Math.round(low),
    high: Math.round(high),
    atTheEdge,
    against,
    // By the number of the opening: what it got in the two games, 0 to 2.
    scores: Object.fromEntries(strength.matches.map(({ b, scores }) => [b, scores])),
  };
  const path = join(dirname(player.network), 'strength.json');
  writeFileSync(path, `${JSON.stringify(result, null, 2)}\n`);
  console.log(path);
}
