/**
 * Rates the bots of the app that are not in the benchmark: `node evaluation/src/rate-app.ts`, after
 * `npm run build`. Writes `app-ratings.json`, and what is there already is not played again.
 */

import { existsSync, readFileSync } from 'node:fs';
import { BENCHMARK, fingerprint, readMatches, readOpenings, readRatings } from './benchmark.ts';
import { replaceText } from './files.ts';
import { measure } from './measure.ts';
import { playAll } from './parallel.ts';
import { APP_BOTS, type Settings } from './players.ts';
import { type Rating, rate } from './ratings.ts';

interface Plan {
  readonly settings: Settings;
  readonly openings: number;
  /** Only against this one. Without it, like a network: against the four nearest. */
  readonly against?: string;
}

const BOTS: Readonly<Record<string, Plan>> = {
  Greedy: { settings: { depth: 1, temperature: 0, random: 0, greedy: 1 }, openings: 200 },
  // Its moves take ten seconds and more, so there are few games, and only with the nearest bot.
  'code-veryhard': {
    settings: APP_BOTS['code-veryhard'],
    openings: 16,
    against: 'code-hard',
  },
};

async function rateAgainst({ settings, openings }: Plan, bot: string): Promise<Rating> {
  const all = readOpenings().openings.slice(0, openings);
  const b = readMatches().bots[bot]!;
  const jobs = all.map((opening, number) => ({ a: settings, b, opening, number }));
  const pairs = await playAll(jobs, ({ scores }, number) => {
    console.log(`opening ${number} against ${bot}: ${scores.join(' and ')}`);
  });
  const scores = Object.fromEntries(pairs.map(({ scores: [red, black] }, i) => [i, red + black]));
  return rate([{ a: 'it', b: bot, scores }], { [bot]: readRatings()[bot]!.rating })['it']!;
}

type Stored = Plan & Rating;
const FILE = new URL('../app-ratings.json', import.meta.url);
const about = { benchmark: BENCHMARK, fingerprint: fingerprint() };
const before = existsSync(FILE)
  ? (JSON.parse(readFileSync(FILE, 'utf8')) as typeof about & { bots: Record<string, Stored> })
  : null;
const bots = before?.fingerprint === about.fingerprint ? { ...before.bots } : {};

for (const [name, plan] of Object.entries(BOTS)) {
  const { settings, openings, against } = bots[name] ?? {};
  if (JSON.stringify({ settings, openings, against }) === JSON.stringify(plan)) continue;
  const found = plan.against
    ? await rateAgainst(plan, plan.against)
    : await measure(plan.settings, plan.openings);
  const [rating, low, high] = [found.rating, found.low, found.high].map(Math.round) as [
    number,
    number,
    number,
  ];
  bots[name] = { ...plan, rating, low, high };
  replaceText(FILE, `${JSON.stringify({ ...about, bots }, null, 2)}\n`);
  console.log(`${name}: ${rating} (${low} to ${high})`);
}
