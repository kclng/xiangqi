/** Measures a player with the benchmark: which games it plays, and with which seeds. */

import { readMatches, readOpenings, readRatings } from './benchmark.ts';
import { playAll } from './parallel.ts';
import type { Player } from './players.ts';
import { type Strength, strengthOf } from './strength.ts';

/** With fewer openings, it is only a quick look. */
export async function measure(
  player: Player,
  count = Infinity,
): Promise<Strength & { readonly games: number }> {
  const { bots } = readMatches();
  const { openings } = readOpenings();
  const ratings = Object.fromEntries(
    Object.entries(readRatings()).map(([bot, { rating }]) => [bot, rating]),
  );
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
    Math.min(count, openings.length),
  );
  return { ...strength, games };
}
