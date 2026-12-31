/** What each bot does with a request. Runs in the worker; no worker or DOM here. */

import {
  type GameState,
  type Move,
  greedyMove,
  randomFor,
  randomMove,
  search,
} from '@xiangqi/engine';
import type { MoveDetails, Thinker } from './bots.js';

/**
 * Fixed depths, not times, so that a level is equally strong on every device. The
 * temperature makes the games differ; at code-easy it also makes the moves worse.
 */
const LEVELS = {
  easy: { depth: 2, temperature: 25 },
  medium: { depth: 3, temperature: 5 },
  hard: { depth: 5, temperature: 5 },
} as const;

/** As far as code-medium looks, so that a long game takes seconds rather than minutes. */
const ANALYST_DEPTH = 3;
/** For the few moves where that leaves a doubt. */
const CLOSER_DEPTH = 4;

/** `outOfTime` is asked regularly during a search. */
export function think(
  bot: Thinker,
  game: GameState,
  seed: number,
  outOfTime: () => boolean,
): MoveDetails & { readonly move: Move } {
  if (bot === 'analyst' || bot === 'analyst-closer') {
    let cut = false;
    const shouldStop = (): boolean => (cut ||= outOfTime());
    const depth = bot === 'analyst' ? ANALYST_DEPTH : CLOSER_DEPTH;
    const { move, score, line, depth: reached } = search(game, { depth, shouldStop });
    const { score: shallow } = search(game, { depth: ANALYST_DEPTH - 1, shouldStop });
    return { move, score, line, depth: reached, shallow, cut };
  }
  const random = randomFor(game, seed);
  if (bot === 'random') return { move: randomMove(game, random) };
  if (bot === 'greedy') return { move: greedyMove(game, random) };
  const { move, depth, score, line } = search(game, {
    ...LEVELS[bot],
    random,
    shouldStop: outOfTime,
  });
  return { move, depth, score, line };
}

/** Longer gaps between two looks at the clock mean that the device was asleep. */
const LONGEST_GAP_MS = 1000;

/**
 * Measures time without counting the time asleep. A phone freezes the page when the
 * player looks at something else, and that must not cost the bot its move. Has to be
 * looked at regularly.
 */
export function stopwatch(now: () => number): () => number {
  let last = now();
  let spent = 0;
  return () => {
    const time = now();
    spent += Math.min(time - last, LONGEST_GAP_MS);
    last = time;
    return spent;
  };
}
