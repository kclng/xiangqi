/** Game status and the ruleset, per docs/chess-contract.md §5. As engine/src/status.ts. */

import type { Color } from './pieces.js';

/** The ruleset this package judges by (contract §5). */
export const RULESET = 'chess-v1';

export type WinReason = 'checkmate' | 'resignation';
export type DrawReason =
  'stalemate' | 'insufficient_material' | 'repetition' | 'fifty_moves' | 'ply_cap' | 'agreement';
export type GameReason = WinReason | DrawReason;
export type GameResult = 'ongoing' | 'white_win' | 'black_win' | 'draw';

/** A result with its reason: exactly the pairings contract §5.1 allows. */
export type GameStatus =
  | { readonly result: 'ongoing'; readonly reason: null }
  | { readonly result: 'white_win' | 'black_win'; readonly reason: WinReason }
  | { readonly result: 'draw'; readonly reason: DrawReason };

const WIN_REASONS: readonly unknown[] = ['checkmate', 'resignation'] satisfies WinReason[];
const DRAW_REASONS: readonly unknown[] = [
  'stalemate',
  'insufficient_material',
  'repetition',
  'fifty_moves',
  'ply_cap',
  'agreement',
] satisfies DrawReason[];

export const ONGOING: GameStatus = Object.freeze({ result: 'ongoing', reason: null });

export function winFor(winner: Color, reason: WinReason): GameStatus {
  return Object.freeze({ result: winner === 'white' ? 'white_win' : 'black_win', reason });
}

export function drawBy(reason: DrawReason): GameStatus {
  return Object.freeze({ result: 'draw', reason });
}

/** The status for a result and reason, or null if contract §5.1 forbids the pairing. */
export function pairStatus(result: unknown, reason: unknown): GameStatus | null {
  switch (result) {
    case 'ongoing':
      return reason === null ? ONGOING : null;
    case 'white_win':
    case 'black_win':
      if (!WIN_REASONS.includes(reason)) return null;
      return winFor(result === 'white_win' ? 'white' : 'black', reason as WinReason);
    case 'draw':
      return DRAW_REASONS.includes(reason) ? drawBy(reason as DrawReason) : null;
    default:
      return null;
  }
}
