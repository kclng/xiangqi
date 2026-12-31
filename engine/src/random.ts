/** Seeded random numbers, so that a bot's choices can be repeated. */

import { formatFen } from './fen.js';
import type { GameState } from './game.js';

/** Numbers from 0 (included) to 1 (excluded), like `Math.random`. */
export type Random = () => number;

/**
 * Random numbers for one bot move. They depend only on `seed` and the current position
 * with its move counters. So a game can be replayed, or resumed after a reload or an undo,
 * with the same choices; and another move earlier on gives unrelated ones. A position link
 * keeps the numbers too, but the choice can differ, since the link leaves out the earlier
 * moves that count for repetition. Throws RangeError unless the seed is an integer from 0 to 2^32 - 1.
 */
export function randomFor(game: GameState, seed: number): Random {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    throw new RangeError(`invalid seed: ${seed}`);
  }
  const text = `${seed} ${formatFen(game.position)}`;
  let a = hash(text, 1);
  let b = hash(text, 2);
  let c = hash(text, 3);
  let counter = 1;
  // sfc32, a small public-domain generator with 128 bits of state.
  const next = (): number => {
    const out = (a + b + counter) | 0;
    counter = (counter + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + out) | 0;
    return (out >>> 0) / 0x1_0000_0000;
  };
  for (let i = 0; i < 15; i++) next(); // mixes the state well
  return next;
}

/** FNV-1a, 32 bits, started differently for every `salt`. */
function hash(text: string, salt: number): number {
  let h = 0x811c_9dc5 ^ Math.imul(salt, 0x9e37_79b9);
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x0100_0193);
  return h | 0;
}
