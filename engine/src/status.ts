/** Game status and ruleset constants (docs/contract.md §4 and §5). */

import type { Color } from './pieces.js';

/** The ruleset this engine adjudicates (contract §5). */
export const RULESET = 'house-v1';

export type WinReason = 'checkmate' | 'stalemate' | 'perpetual_check' | 'resignation';
export type DrawReason = 'repetition' | 'no_capture' | 'ply_cap' | 'agreement';
export type GameReason = WinReason | DrawReason;
export type GameResult = 'ongoing' | 'red_win' | 'black_win' | 'draw';

/** A result with its reason: exactly the pairings contract §4 allows. */
export type GameStatus =
  | { readonly result: 'ongoing'; readonly reason: null }
  | { readonly result: 'red_win' | 'black_win'; readonly reason: WinReason }
  | { readonly result: 'draw'; readonly reason: DrawReason };

const WIN_REASONS: readonly unknown[] = [
  'checkmate',
  'stalemate',
  'perpetual_check',
  'resignation',
] satisfies WinReason[];
const DRAW_REASONS: readonly unknown[] = [
  'repetition',
  'no_capture',
  'ply_cap',
  'agreement',
] satisfies DrawReason[];

export const ONGOING: GameStatus = Object.freeze({ result: 'ongoing', reason: null });

export function winFor(winner: Color, reason: WinReason): GameStatus {
  return Object.freeze({ result: winner === 'red' ? 'red_win' : 'black_win', reason });
}

export function drawBy(reason: DrawReason): GameStatus {
  return Object.freeze({ result: 'draw', reason });
}

/** The status for a result and reason, or null if contract §4 forbids the pairing. */
export function pairStatus(result: unknown, reason: unknown): GameStatus | null {
  switch (result) {
    case 'ongoing':
      return reason === null ? ONGOING : null;
    case 'red_win':
    case 'black_win':
      if (!WIN_REASONS.includes(reason)) return null;
      return winFor(result === 'red_win' ? 'red' : 'black', reason as WinReason);
    case 'draw':
      return DRAW_REASONS.includes(reason) ? drawBy(reason as DrawReason) : null;
    default:
      return null;
  }
}
