/** How strong a player is, on the scale of the benchmark. */

import type { Player, Settings } from './players.ts';
import { type Match, type Rating, rate } from './ratings.ts';

/** `a` plays the openings with these numbers against the bot `b`, and gets 0 to 2 for each. */
export type PlayBot = (bot: string, openings: readonly number[]) => Promise<readonly number[]>;

export interface Strength extends Rating {
  readonly matches: readonly Match[];
  /** It won or lost everything, so it can be far stronger or weaker than the rating says. */
  readonly atTheEdge: boolean;
}

export const PLAYER = 'player';
/** For each step of the search for bots that are about as strong. */
const TO_FIND = 5;
const OPPONENTS = 4;
/**
 * Everything about how a player is measured, for the fingerprint. `version` stands for what is not
 * a number: how opponents are chosen, which seeds the games have, and that a network plays the
 * first of its favorite moves. A test rates a small network again. If it fails, either that was a
 * mistake, or this needs a new version, and old ratings no longer compare.
 */
export const PROTOCOL = { version: 1, toFind: TO_FIND, opponents: OPPONENTS };

/**
 * First looks for bots of about the same strength, with a few games each, which do not count.
 * Then plays every opening against one of the four nearest ones in turn. A game against a much
 * weaker or stronger bot would say little.
 */
export async function strengthOf(
  play: PlayBot,
  ratings: Readonly<Record<string, number>>,
  openings: number,
): Promise<Strength> {
  const bots = Object.keys(ratings).sort((x, y) => ratings[x]! - ratings[y]!);
  const few = Array.from({ length: Math.min(TO_FIND, openings) }, (_, i) => i);
  let [low, high] = [0, bots.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    const scores = await play(bots[middle]!, few);
    const isStronger = scores.reduce((sum, score) => sum + score, 0) > few.length;
    if (isStronger) low = middle + 1;
    else high = middle;
  }
  // Now it is stronger than the bots before `low`, as far as so few games can tell.
  const first = Math.min(Math.max(0, low - OPPONENTS / 2), Math.max(0, bots.length - OPPONENTS));
  const opponents = bots.slice(first, first + OPPONENTS);
  const matches = await Promise.all(
    opponents.map(async (b, turn): Promise<Match> => {
      const numbers = Array.from({ length: openings }, (_, i) => i).filter(
        (i) => i % opponents.length === turn,
      );
      const scores = await play(b, numbers);
      return {
        a: PLAYER,
        b,
        scores: Object.fromEntries(numbers.map((number, i) => [number, scores[i]!])),
      };
    }),
  );
  const all = matches.flatMap(({ scores }) => Object.values(scores));
  const fixed = Object.fromEntries(opponents.map((bot) => [bot, ratings[bot]!]));
  return {
    ...rate(matches, fixed)[PLAYER]!,
    matches,
    atTheEdge: all.every((score) => score === 0) || all.every((score) => score === 2),
  };
}

/** For a name on the command line: a network, a bot of the benchmark, or settings as JSON. */
export function parsePlayer(text: string, bots: Readonly<Record<string, Settings>>): Player {
  if (text.endsWith('.onnx')) return { network: text };
  // Also a network with a temperature: {"network": "...", "temperature": 0.5}.
  if (text.startsWith('{')) return JSON.parse(text) as Player;
  const settings = bots[text];
  if (!settings) throw new Error(`no such player: ${text}. Bots: ${Object.keys(bots).join('; ')}`);
  return settings;
}
