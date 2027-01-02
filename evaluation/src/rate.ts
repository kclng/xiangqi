/**
 * Rates a network: `node evaluation/src/rate.ts runs/first/network.onnx`, after `npm run build`.
 *
 * 400 games, which take some minutes. Writes `strength.json` next to the network. Instead of a
 * network, it also takes any bot of the benchmark by its name, to see whether the rating is right.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BENCHMARK, fingerprint, readMatches, readRatings } from './benchmark.ts';
import { replaceText } from './files.ts';
import { measure } from './measure.ts';
import { type NetworkPlayer, RUNTIME } from './players.ts';
import { parsePlayer } from './strength.ts';

const [name, count] = process.argv.slice(2);
if (!name) throw new Error('usage: rate.ts <network.onnx, or a bot> [openings]');
const player = parsePlayer(name, readMatches().bots);
const ratings = readRatings();
const digest = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const before = 'network' in player ? digest(player.network) : '';
// strength.json is for a network as the benchmark plays it.
const asBenchmark = 'network' in player && player.temperature === undefined;

const start = performance.now();
const { games, ...strength } = await measure(player, count ? Number(count) : undefined);

const { rating, low, high, atTheEdge } = strength;
const against = strength.matches.map(({ b, scores }) => {
  const points = Object.values(scores);
  return {
    bot: b,
    rating: ratings[b]!.rating,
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
  // Each worker reads it when it starts.
  if (digest(player.network) !== before) throw new Error(`${name} changed during the games`);
}
if (asBenchmark) {
  const result = {
    benchmark: BENCHMARK,
    fingerprint: fingerprint(),
    network: before,
    // Not in the fingerprint: another version should play alike, and a test looks.
    runtime: RUNTIME,
    rating: Math.round(rating),
    low: Math.round(low),
    high: Math.round(high),
    atTheEdge,
    against,
    // By the number of the opening: what it got in the two games, 0 to 2.
    scores: Object.fromEntries(strength.matches.map(({ b, scores }) => [b, scores])),
  };
  const path = join(dirname((player as NetworkPlayer).network), 'strength.json');
  replaceText(path, `${JSON.stringify(result, null, 2)}\n`);
  console.log(path);
}
