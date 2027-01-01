/**
 * Makes the benchmark: `node evaluation/src/calibrate.ts`, after `npm run build`.
 *
 * It took 72 minutes on four cores. What is there already is not played again, so it can be
 * stopped at any time. The same bots, openings and engine always give the same results, and it
 * plays some games again to see whether the engine is still the same.
 *
 * A finished benchmark never changes: then it only plays the first openings of every match again,
 * 2 or as many as you say, and compares.
 */

import { RULESET } from '@xiangqi/engine';
import {
  ANCHOR,
  ANCHOR_RATING,
  BENCHMARK,
  type StoredMatch,
  isFinished,
  readMatches,
  readOpenings,
  store,
  unpack,
  write,
} from './benchmark.ts';
import { PLY_CAP } from './match.ts';
import { makeOpenings } from './openings.ts';
import { playAll } from './parallel.ts';
import { APP_BOTS, type Settings } from './players.ts';
import { rate } from './ratings.ts';
import { replay } from './replay.ts';

const OPENINGS = { count: 200, plies: 8, firstSeed: 1, limit: 50, depth: 4 };
/** Games between the strongest bots take ten times as long as all others. */
const FEWER_OPENINGS = 100;

const bot = (depth: number, random = 0): Settings => ({
  depth,
  temperature: 5,
  random,
  greedy: 0,
});

/** From weak to strong, as a first try showed. Each one plays the next two. */
const BOTS: Readonly<Record<string, Settings>> = {
  random: bot(1, 1),
  'depth 1, 90% random': bot(1, 0.9),
  'depth 1, 80% random': bot(1, 0.8),
  'depth 1, 70% random': bot(1, 0.7),
  'depth 1, 60% random': bot(1, 0.6),
  'depth 1, 50% random': bot(1, 0.5),
  'depth 1, 40% random': bot(1, 0.4),
  'depth 1, 30% random': bot(1, 0.3),
  'code-beginner': APP_BOTS['code-beginner'],
  'depth 1, 20% random': bot(1, 0.2),
  'depth 1, 10% random': bot(1, 0.1),
  'depth 1': bot(1),
  'depth 1.5': bot(1.5),
  'code-easy': APP_BOTS['code-easy'],
  'depth 2': bot(2),
  'depth 2.25': bot(2.25),
  'depth 2.5': bot(2.5),
  'code-medium': APP_BOTS['code-medium'],
  'depth 3.5': bot(3.5),
  'depth 4': bot(4),
  'depth 4.5': bot(4.5),
  'code-hard': APP_BOTS['code-hard'],
};

/** Plays the first openings of every match again. */
async function playsTheSame(stored: readonly StoredMatch[], count: number): Promise<boolean> {
  const { openings } = readOpenings();
  const jobs = stored.flatMap(({ a, b, halfPoints }) =>
    Array.from({ length: Math.min(count, halfPoints.length) }, (_, number) => ({
      ...{ a: BOTS[a]!, b: BOTS[b]!, opening: openings[number]!, number },
      ...{ name: `${a} against ${b}, opening ${number}`, before: halfPoints[number] },
    })),
  );
  const pairs = await playAll(jobs.map(({ a, b, opening, number }) => ({ a, b, opening, number })));
  const other = jobs.filter(({ before }, i) => store([sum(pairs[i]!.scores)]) !== before);
  for (const { name } of other) console.error(`Not as before: ${name}`);
  console.log(`${jobs.length - other.length} of ${jobs.length} openings came out as before`);
  return other.length === 0;
}

const sum = (scores: readonly number[]): number => scores.reduce((total, x) => total + x, 0);

const before = readMatches();
if (isFinished()) {
  console.log(`${BENCHMARK} is finished, and never changes. Playing some of it again:`);
  const count = Number(process.argv[2] ?? 2);
  if (!Number.isInteger(count) || count < 1) throw new RangeError('how many openings? 1 or more');
  const settings = JSON.stringify(before.bots) === JSON.stringify(BOTS);
  if (!settings) console.error('Not as before: the settings of the bots');
  const games = await playsTheSame(before.matches, count);
  process.exit(settings && games ? 0 : 1);
}

// It always plays all openings then, and somebody who gives a number expects something else.
if (process.argv.length > 2)
  throw new Error('the benchmark is not finished: no number of openings');
if (before.ruleset !== RULESET || before.plyCap !== PLY_CAP) {
  throw new Error('the matches have other rules: delete matches.json, and begin again');
}
const openings = makeOpenings(OPENINGS);
if (
  before.matches.length > 0 &&
  JSON.stringify(openings) !== JSON.stringify(readOpenings().openings)
) {
  throw new Error('the matches have other openings: delete matches.json, and begin again');
}
write('openings', { made: OPENINGS, openings });
const same = (name: string): boolean =>
  JSON.stringify(before.bots[name]) === JSON.stringify(BOTS[name]);
const matches: StoredMatch[] = before.matches.filter(({ a, b }) => same(a) && same(b));
if (!(await playsTheSame(matches, 1))) {
  throw new Error('the engine plays differently now: delete matches.json, and begin again');
}

const names = Object.keys(BOTS);
for (const [i, a] of names.entries()) {
  for (const b of names.slice(i + 1, i + 3)) {
    if (matches.some((match) => match.a === a && match.b === b)) continue;
    const start = performance.now();
    const count = BOTS[b]!.depth > 4 ? FEWER_OPENINGS : openings.length;
    const jobs = openings
      .slice(0, count)
      .map((opening, number) => ({ a: BOTS[a]!, b: BOTS[b]!, opening, number }));
    const pairs = await playAll(jobs);
    const scores = pairs.map(({ scores }) => sum(scores));
    matches.push({ a, b, halfPoints: store(scores) });
    write('matches', { ruleset: RULESET, plyCap: PLY_CAP, bots: BOTS, matches });
    const score = 1 - sum(scores) / 2 / count;
    const seconds = Math.round((performance.now() - start) / 1000);
    console.log(`${b} got ${(100 * score).toFixed(1)}% against ${a} (${seconds} s)`);
  }
}

const rated = rate(matches.map(unpack), { [ANCHOR]: ANCHOR_RATING });
const ratings = names.map((name) => {
  const { rating, low, high } = rated[name] ?? {
    rating: ANCHOR_RATING,
    low: ANCHOR_RATING,
    high: ANCHOR_RATING,
  };
  const round = Math.round;
  return [name, { rating: round(rating), low: round(low), high: round(high) }] as const;
});
write('replay', await replay());
// At the end, as this makes it finished.
write('ratings', Object.fromEntries(ratings));
for (const [name, { rating, low, high }] of ratings) {
  console.log(`${String(rating).padStart(6)}  (${low} to ${high})  ${name}`);
}
