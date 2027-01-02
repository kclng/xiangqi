/** What each bot does with a request. Runs in the worker; no worker or DOM here. */

import {
  type GameState,
  type Move,
  greedyMove,
  isForced,
  randomFor,
  randomMove,
  search,
} from '@xiangqi/engine';
import type { AnalystId, MoveDetails, Thinker } from './bots.js';
import { isNetworkBot } from './network.js';

/**
 * Fixed depths, not times, so that a level is equally strong on every device. The
 * temperature makes the games differ; at code-easy it also makes the moves worse.
 */
const EASY = { depth: 2, temperature: 25 } as const;
const LEVELS = {
  beginner: EASY, // but see `HURRY`
  easy: EASY,
  medium: { depth: 3, temperature: 5 },
  hard: { depth: 5, temperature: 5 },
  veryhard: { depth: 7, temperature: 5 },
} as const;

/**
 * How often code-beginner plays Greedy's move. A shallower search or a higher temperature
 * does not do: it still beats Greedy every time.
 */
const HURRY = 0.4;

/**
 * How deep to look. First as far as code-medium, which takes about a second for a whole game,
 * and then as far as code-hard. The closer looks see one move further.
 */
const ANALYSTS: Readonly<Record<AnalystId, number>> = {
  analyst: LEVELS.medium.depth,
  'analyst-closer': LEVELS.medium.depth + 1,
  'analyst-deep': LEVELS.hard.depth,
  'analyst-deep-closer': LEVELS.hard.depth + 1,
  'analyst-deepest': LEVELS.veryhard.depth,
};

const isAnalyst = (bot: Thinker): bot is AnalystId => bot in ANALYSTS;

/** `outOfTime` is asked regularly during a search. */
export function think(
  bot: Thinker,
  game: GameState,
  seed: number,
  outOfTime: () => boolean,
): MoveDetails & { readonly move: Move } {
  if (isAnalyst(bot)) {
    let late = false;
    const shouldStop = (): boolean => (late ||= outOfTime());
    const result = search(game, { depth: ANALYSTS[bot], shouldStop });
    const { move, score, shallow, line, depth } = result;
    // The search does not look far when there is only one move.
    const cut = late || (game.legalMoves().length === 1 && !isForced(score));
    return { move, score, shallow, line, depth, cut };
  }
  if (isNetworkBot(bot)) throw new Error(`${bot} plays in its own worker`);
  const random = randomFor(game, seed);
  if (bot === 'random') return { move: randomMove(game, random) };
  if (bot === 'greedy') return { move: greedyMove(game, random) };
  if (bot === 'beginner' && random() < HURRY) return { move: greedyMove(game, random) };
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
