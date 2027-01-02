/**
 * The bots and openings that every network is measured with, and what they got against each other.
 * They never change, or old and new ratings would not compare: a better benchmark gets a new
 * number, and its own folder.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { ENCODING, RULESET } from '@xiangqi/engine';
import { replaceText } from './files.ts';
import { PLY_CAP } from './match.ts';
import type { OpeningOptions } from './openings.ts';
import type { Settings } from './players.ts';
import type { Match, Rating } from './ratings.ts';
import type { Replay } from './replay.ts';
import { PROTOCOL } from './strength.ts';

export const BENCHMARK = 'benchmark-1';
const folder = new URL(`../${BENCHMARK}/`, import.meta.url);

/**
 * The bot whose rating is fixed by definition. Only differences between ratings mean something,
 * so any bot and number would do. With this one, all bots of the app that search are above 0.
 */
export const ANCHOR = 'code-beginner';
export const ANCHOR_RATING = 100;

export interface Openings {
  readonly made: OpeningOptions;
  readonly openings: readonly string[];
}

/** One digit for each opening: how many half points `a` got in its two games, 0 to 4. */
export interface StoredMatch {
  readonly a: string;
  readonly b: string;
  readonly halfPoints: string;
}

export interface Matches {
  readonly ruleset: string;
  readonly plyCap: number;
  readonly bots: Readonly<Record<string, Settings>>;
  readonly matches: readonly StoredMatch[];
}

export type Ratings = Readonly<Record<string, Rating>>;

const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, folder), 'utf8'));
export const readOpenings = (): Openings => read('openings.json') as Openings;
export const readRatings = (): Ratings => read('ratings.json') as Ratings;
export const readReplay = (): Replay => read('replay.json') as Replay;
export const readMatches = (): Matches =>
  existsSync(new URL('matches.json', folder))
    ? (read('matches.json') as Matches)
    : { ruleset: RULESET, plyCap: PLY_CAP, bots: {}, matches: [] };

/** Once it has ratings, it is finished, and nothing in it may change. */
export const isFinished = (): boolean => existsSync(new URL('ratings.json', folder));

export function write(name: 'openings' | 'matches' | 'ratings' | 'replay', content: object): void {
  replaceText(new URL(`${name}.json`, folder), `${JSON.stringify(content, null, 2)}\n`);
}

export const store = (scores: readonly number[]): string => scores.map((x) => 2 * x).join('');

/**
 * A digit for every one of `openings`: how many half points a player got in the two games, 0 to
 * 4, or `-` if they did not play it. `scores` are by the number of the opening, from 0 to 2.
 */
export const pack = (openings: number, scores: Readonly<Record<number, number>>): string =>
  Array.from({ length: openings }, (_, i) => (i in scores ? 2 * scores[i]! : '-')).join('');

export const unpackScores = (digits: string): Record<number, number> =>
  Object.fromEntries(
    [...digits].flatMap((digit, i) => (digit === '-' ? [] : [[i, Number(digit) / 2]])),
  );

export const unpack = ({ a, b, halfPoints }: StoredMatch): Match => ({
  a,
  b,
  scores: unpackScores(halfPoints),
});

/** To see whether two results were measured with the same bots and openings, in the same way. */
export function fingerprint(): string {
  const { bots, ruleset, plyCap } = readMatches();
  const { openings } = readOpenings();
  const all = JSON.stringify([
    ...[PROTOCOL, ENCODING, ruleset, plyCap],
    ...[bots, openings, readRatings()],
  ]);
  return createHash('sha256').update(all).digest('hex').slice(0, 12);
}
