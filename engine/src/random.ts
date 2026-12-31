/** Seeded random numbers, so that a bot's choices can be repeated. */

import type { GameState } from './game.js';

/** Numbers from 0 (included) to 1 (excluded), like `Math.random`. */
export type Random = () => number;

/**
 * Random numbers for one bot move. They depend only on `seed` and on how many moves have
 * been played, so a game can be replayed, or resumed after a reload or an undo, with the
 * same choices. Throws RangeError unless the seed is an integer from 0 to 2^32 - 1.
 */
export function randomFor(game: GameState, seed: number): Random {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    throw new RangeError(`invalid seed: ${seed}`);
  }
  // mulberry32, started at a different point for every ply.
  let state = (seed + Math.imul(game.moves.length, 0x9e37_79b9)) >>> 0;
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}
