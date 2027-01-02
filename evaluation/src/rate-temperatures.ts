/**
 * How much net-first's chance costs it: `node evaluation/src/rate-temperatures.ts`, after
 * `npm run build`. Rates its network at a few temperatures, as `rate.ts` would, and writes
 * `temperatures.json`, with what it got against each bot. What is there already is not played
 * again. The seeds are the benchmark's, so the same network gives the same results.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { BENCHMARK, fingerprint, pack } from './benchmark.ts';
import { replaceText } from './files.ts';
import { measure } from './measure.ts';
import { RUNTIME } from './players.ts';

const NETWORK = 'models/net-first-bf864a6b.onnx';
const TEMPERATURES = [0, 0.25, 0.5, 1];
const OPENINGS = 200;

interface Result {
  readonly temperature: number;
  readonly rating: number;
  readonly low: number;
  readonly high: number;
  /** By opponent: the half points of each opening, as in `matches.json`. */
  readonly halfPoints: Record<string, string>;
}

const FILE = new URL('../temperatures.json', import.meta.url);
const about = {
  benchmark: BENCHMARK,
  fingerprint: fingerprint(),
  network: NETWORK,
  sha256: createHash('sha256').update(readFileSync(NETWORK)).digest('hex'),
  runtime: RUNTIME,
  openings: OPENINGS,
};
type Stored = typeof about & { readonly results: Result[] };
const before = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as Stored) : null;
const same = JSON.stringify({ ...before, results: undefined }) === JSON.stringify(about);
const results = same ? [...before!.results] : [];

for (const temperature of TEMPERATURES) {
  if (results.some((result) => result.temperature === temperature)) continue;
  const found = await measure({ network: NETWORK, temperature }, OPENINGS);
  const [rating, low, high] = [found.rating, found.low, found.high].map(Math.round) as [
    number,
    number,
    number,
  ];
  const halfPoints = Object.fromEntries(
    found.matches.map(({ b, scores }) => [b, pack(OPENINGS, scores)]),
  );
  results.push({ temperature, rating, low, high, halfPoints });
  results.sort((a, b) => a.temperature - b.temperature);
  replaceText(FILE, `${JSON.stringify({ ...about, results }, null, 2)}\n`);
  console.log(`temperature ${temperature}: ${rating} (${low} to ${high})`);
}
