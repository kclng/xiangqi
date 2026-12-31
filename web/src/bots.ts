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
 */
export const BOTS = {
  random: { name: 'Random', about: 'plays any legal move' },
  greedy: { name: 'Greedy', about: 'takes the most valuable piece' },
  easy: { name: 'Easy', about: 'looks 2 moves ahead' },
  medium: { name: 'Medium', about: 'looks 3 moves ahead' },
  hard: { name: 'Hard', about: 'looks 5 moves ahead' },
} as const;

export type BotId = keyof typeof BOTS;
export const BOT_IDS = Object.keys(BOTS) as readonly BotId[];

/** No bot thinks longer than this for a move (docs/decisions.md). */
export const LIMIT_MS = 60_000;

export interface MoveRequest {
  /** Different for every request, so that an answer cannot be taken for another one's. */
  readonly id: number;
  readonly bot: BotId;
  /** The whole game, since repetition depends on the moves so far. Not over. */
  readonly game: GameState;
  /** The same seed and game give the same move, unless time runs out. */
  readonly seed: number;
  /** The most time to think, not counting time the page or the device is asleep. */
  readonly limitMs: number;
}

/** What a bot can tell about its move. Everything is optional: not every bot knows. */
export interface MoveDetails {
  readonly depth?: number;
  /** How long it thought, not counting time asleep. */
  readonly tookMs?: number;
  /** For the bot, in its own units. */
  readonly score?: number;
  /** The play it expects, starting with its move. */
  readonly line?: readonly Move[];
}

export interface MoveResult extends MoveDetails {
  readonly id: number;
  readonly move: Move;
}

/**
 * Ask for a move. Aborting stops the work itself, and rejects with the signal's reason.
 * Also rejects if the bot breaks down.
 */
export type ChooseMove = (request: MoveRequest, signal: AbortSignal) => Promise<MoveResult>;
