/**
 * Perft: count the leaves of the tree of legal moves to a given depth, to check move generation
 * against published counts. As engine/src/perft.ts.
 */

import { formatUciMove } from './coords.js';
import type { Board } from './internal/board.js';
import { type Position, boardOf, compareMoves, unpackMove } from './position.js';

export function perft(position: Position, depth: number): number {
  checkDepth(depth);
  return count(boardOf(position).clone(), depth);
}

/** Perft split by first move: UCI move → leaf count below it, in canonical order. */
export function perftDivide(position: Position, depth: number): Map<string, number> {
  checkDepth(depth);
  if (depth === 0) throw new RangeError('perftDivide needs depth >= 1');
  const board = boardOf(position).clone();
  const moves: number[] = [];
  board.legal(moves);
  const rows = new Map<string, number>();
  // In the order of legal moves, where promotions are not in the order of their letters.
  for (const m of moves.sort((a, b) => compareMoves(unpackMove(a), unpackMove(b)))) {
    board.make(m);
    rows.set(formatUciMove(unpackMove(m)), count(board, depth - 1));
    board.unmake(m);
  }
  return rows;
}

function count(board: Board, depth: number): number {
  if (depth === 0) return 1;
  const moves: number[] = [];
  board.legal(moves);
  if (depth === 1) return moves.length;
  let total = 0;
  for (const m of moves) {
    board.make(m);
    total += count(board, depth - 1);
    board.unmake(m);
  }
  return total;
}

function checkDepth(depth: number): void {
  if (!Number.isInteger(depth) || depth < 0) {
    throw new RangeError(`perft depth must be a non-negative integer: ${depth}`);
  }
}
