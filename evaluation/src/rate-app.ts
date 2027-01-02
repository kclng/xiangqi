/**
 * Rates the bots of the app that are not in the benchmark: `node evaluation/src/rate-app.ts`, after
 * `npm run build`. Writes `app-ratings.json`, and what is there already is not played again.
 */

import { existsSync, readFileSync } from 'node:fs';
import {
  BENCHMARK,
  fingerprint,
  pack,
  readMatches,
  readOpenings,
  readRatings,
} from './benchmark.ts';
import { replaceText } from './files.ts';
import { measure } from './measure.ts';
import { playAll } from './parallel.ts';
import { NETWORK_BOTS } from '../../web/src/network.ts';
import { APP_BOTS, type Player } from './players.ts';
import { PLAYER } from './strength.ts';
import { type Match, type Rating, rate } from './ratings.ts';

interface Plan {
  readonly settings: Player;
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
  // As in the app, with a little chance. The benchmark's network player has none.
  'net-first': {
    settings: { network: 'models/net-first-bf864a6b.onnx', ...NETWORK_BOTS['net-first'] },
    openings: 200,
  },
};

interface Found extends Rating {
  readonly matches: readonly Match[];
}

async function rateAgainst({ settings, openings }: Plan, bot: string): Promise<Found> {
  const all = readOpenings().openings.slice(0, openings);
  const b = readMatches().bots[bot]!;
  const jobs = all.map((opening, number) => ({ a: settings, b, opening, number }));
  const pairs = await playAll(jobs, ({ scores }, number) => {
    console.log(`opening ${number} against ${bot}: ${scores.join(' and ')}`);
  });
  const scores = Object.fromEntries(pairs.map(({ scores: [red, black] }, i) => [i, red + black]));
  const matches = [{ a: PLAYER, b: bot, scores }];
  return { ...rate(matches, { [bot]: readRatings()[bot]!.rating })[PLAYER]!, matches };
}

/** For each opponent, as in the benchmark. */
const packAll = ({ openings }: Plan, matches: readonly Match[]): Record<string, string> =>
  Object.fromEntries(matches.map(({ b, scores }) => [b, pack(openings, scores)]));

type Stored = Plan & Rating & { readonly halfPoints: Record<string, string> };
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
  bots[name] = { ...plan, rating, low, high, halfPoints: packAll(plan, found.matches) };
  replaceText(FILE, `${JSON.stringify({ ...about, bots }, null, 2)}\n`);
  console.log(`${name}: ${rating} (${low} to ${high})`);
}
