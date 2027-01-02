/**
 * The bots a player can choose, and how the app asks one for a move. Every bot, also a
 * later one with a neural network, sits behind `ChooseMove`. What it needs to know about
 * itself (search depth, model, ...) stays with the bot: see `brain.ts`.
 */

import type { GameState, Move } from '@xiangqi/engine';

/**
 * In order of strength. The ids are in saved games, so do not rename them. An older page
 * refuses a game with an id it does not know, as it does a newer format, so adding a bot
 * needs no new format version.
 *
 * The first half of a name says what kind of bot it is: `code-` for a search written by
 * hand, and `net-` for a neural network, which is in `models/` under the same id.
 *
 * `rating` is from `evaluation/`, where code-beginner is fixed at 100. A test compares them.
 */
export const BOTS = {
  random: {
    name: 'Random',
    rating: -1163,
    about: 'Picks any legal move by chance, without looking at the board.',
    quip: 'Has read the rules. Has not read anything else.',
  },
  'net-first': {
    name: 'net-first',
    rating: -469,
    about:
      'A neural network that learned from games of code-medium. Plays by feel, without looking ahead. A 5 MB download.',
    quip: 'Has seen it all once. Remembers the general mood.',
  },
  greedy: {
    name: 'Greedy',
    rating: -269,
    about: 'Wins if it can, or else takes the most valuable piece it can. Ignores your reply.',
    quip: 'Never turns down a free lunch. Never asks why it is free.',
  },
  beginner: {
    name: 'code-beginner',
    rating: 100,
    about: 'Plays like code-easy, but makes 2 of 5 moves in a hurry, as Greedy would.',
    quip: 'Still has the rules open in another tab.',
  },
  easy: {
    name: 'code-easy',
    rating: 791,
    about: 'A hand-written search. Looks 2 moves ahead, and sometimes plays a weaker one.',
    quip: 'Thinks before it moves. Briefly.',
  },
  medium: {
    name: 'code-medium',
    rating: 1256,
    about: 'A hand-written search. Looks 3 moves ahead, and varies its play a little.',
    quip: 'Saw that coming. Did not see what came after.',
  },
  hard: {
    name: 'code-hard',
    rating: 1801,
    about: 'Like code-medium, but looks 5 moves ahead, so it takes longer to think.',
    quip: 'Knows what you are about to do, and is a little disappointed.',
  },
  veryhard: {
    name: 'code-veryhard',
    rating: 2100,
    // From few games, as they take so long. And there it had all the time it wanted.
    rough: true,
    about:
      'Looks 7 moves ahead. A move can take 10 seconds or more. After a minute it has to play, and may be weaker.',
    quip: 'Has already finished this game. Is waiting for you to catch up.',
  },
} as const;

export type BotId = keyof typeof BOTS;
export const BOT_IDS = Object.keys(BOTS) as readonly BotId[];
/**
 * The analyst does not play. It scores the positions of finished games: first all of them
 * quickly, then deeper. Each time, `closer` has a further look at some of them. Learning mode
 * asks it too, and sometimes `deepest`.
 */
export type AnalystId =
  'analyst' | 'analyst-closer' | 'analyst-deep' | 'analyst-deep-closer' | 'analyst-deepest';
export type Thinker = BotId | AnalystId;

/** No bot thinks longer than this for a move (docs/decisions.md). */
export const LIMIT_MS = 60_000;

let ids = 0;
export const nextId = (): number => ++ids;

export interface MoveRequest {
  /** From `nextId`, so that an answer cannot be taken for another one's. */
  readonly id: number;
  readonly bot: Thinker;
  /** The whole game, since repetition depends on the moves so far. Not over. */
  readonly game: GameState;
  /** The same seed and game give the same move, unless time runs out. */
  readonly seed: number;
  /** The most time to think, not counting time the page or the device is asleep. */
  readonly limitMs: number;
  /** Called if the bot first has to download something, which does not count as thinking. */
  readonly onLoading?: () => void;
}

/** What a bot can tell about its move. Everything is optional: not every bot knows. */
export interface MoveDetails {
  readonly depth?: number;
  /** How long it thought, not counting time asleep. */
  readonly tookMs?: number;
  /** For the side to move, in the bot's own units. */
  readonly score?: number;
  /** The analyst only: the score when looking one move less far. */
  readonly shallow?: number;
  /** The analyst only: whether it did not look as far as it should, and saw no end either. */
  readonly cut?: boolean;
  /** The play it expects, starting with its move. */
  readonly line?: readonly Move[];
}

/** A bot could not download what it needs: the connection may be the problem. */
export class OfflineError extends Error {
  override name = 'OfflineError';
}

export interface MoveResult extends MoveDetails {
  readonly id: number;
  readonly move: Move;
}

/**
 * Ask for a move. Aborting stops the work itself, and rejects with the signal's reason.
 * Also rejects if the bot breaks down, with an `OfflineError` if it could not download.
 */
export type ChooseMove = (request: MoveRequest, signal: AbortSignal) => Promise<MoveResult>;

/** Ask the analyst about a position. Rejects as `ChooseMove` does, and without a score. */
export async function askScore(
  chooseMove: ChooseMove,
  bot: AnalystId,
  game: GameState,
  signal: AbortSignal,
): Promise<MoveResult & { readonly score: number }> {
  const request = { id: nextId(), bot, game, seed: 0, limitMs: LIMIT_MS };
  const answer = await chooseMove(request, signal);
  signal.throwIfAborted();
  const { score } = answer;
  // The move played when time runs out comes without one.
  if (score === undefined) throw new Error('no score');
  return { ...answer, score };
}
