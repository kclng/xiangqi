/** Games to learn from, made from a recipe that is in the repository. The games are not. */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BENCHMARK, readMatches, readOpenings } from './benchmark.ts';
import type { Pair } from './match.ts';
import { type OpeningOptions, makeOpenings } from './openings.ts';
import type { Job } from './parallel.ts';
import type { Settings } from './players.ts';

export interface Recipe {
  /** What it is, and what it is for. */
  readonly about: string;
  readonly license: string;
  /** Whose bots they are. Another benchmark could have others with the same names. */
  readonly benchmark: string;
  readonly openings: OpeningOptions;
  /** Opening 0 is for the first two of them, opening 1 for the next two. */
  readonly players: readonly (readonly [string, string])[];
  /** Players that are not bots of the benchmark, by the names that `players` gives them. */
  readonly others?: Readonly<Record<string, Settings>>;
}

/** What came out, to see whether making it again gives the same. */
export interface Made {
  readonly games: number;
  readonly moves: number;
  readonly bytes: number;
  readonly sha256: string;
  /** Of the two games of the first opening alone, which a test makes again. */
  readonly firstTwo: string;
}

/** One file for each dataset, with a number in its name. A change gets a new number. */
export interface Dataset {
  readonly recipe: Recipe;
  readonly made?: Made;
}

export const datasetFile = (name: string): URL =>
  new URL(`../datasets/${name}.json`, import.meta.url);
export const readDataset = (name: string): Dataset =>
  JSON.parse(readFileSync(datasetFile(name), 'utf8')) as Dataset;

/**
 * No game starts from an opening of the benchmark, so that no network has learned those games. A
 * game can still come to such a position on its way.
 */
export function jobsOf(name: string, recipe: Recipe, count = recipe.openings.count): Job[] {
  if (recipe.benchmark !== BENCHMARK) {
    throw new Error(`${name} needs the bots of ${recipe.benchmark}, not ${BENCHMARK}`);
  }
  const benchmarkBots = readMatches().bots;
  for (const other of Object.keys(recipe.others ?? {})) {
    if (other in benchmarkBots) throw new Error(`${other} is a bot of ${BENCHMARK} already`);
  }
  const bots = { ...benchmarkBots, ...recipe.others };
  const get = (bot: string): Settings => {
    const settings = bots[bot];
    if (!settings) throw new Error(`no such bot: ${bot}`);
    return settings;
  };
  const openings = makeOpenings({ ...recipe.openings, count }, readOpenings().openings);
  return openings.map((opening, number) => {
    const [a, b] = recipe.players[number % recipe.players.length]!;
    const provenance = { dataset: name, license: recipe.license, opening: number };
    return { a: get(a), b: get(b), opening, number, provenance };
  });
}

/** Two lines: each game with who played it. */
export function linesOf(pair: Pair, recipe: Recipe, number: number): string {
  const [a, b] = recipe.players[number % recipe.players.length]!;
  return pair.games
    .map((game, swapped) => {
      const [red, black] = swapped ? [b, a] : [a, b];
      return `${JSON.stringify({ ...game, provenance: { ...game.provenance, red, black } })}\n`;
    })
    .join('');
}

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
