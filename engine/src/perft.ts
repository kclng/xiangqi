/**
 * Perft: count the leaf nodes of the legal-move tree to a given depth. Used to
 * check move generation against published counts (spec §4.4).
 */

import { formatIccsMove } from './coords.js';
import type { Board } from './internal/board.js';
import { moveFrom, moveTo } from './internal/board.js';
import { Position, boardOf } from './position.js';

export function perft(position: Position, depth: number): number {
  checkDepth(depth);
  return count(boardOf(position).clone(), depth);
}

/** Perft split by first move: ICCS move → leaf count below it, in canonical order. */
export function perftDivide(position: Position, depth: number): Map<string, number> {
  checkDepth(depth);
  if (depth === 0) throw new RangeError('perftDivide needs depth >= 1');
  const board = boardOf(position).clone();
  const moves: number[] = [];
  board.legal(moves);
  const rows: [string, number][] = [];
  for (const m of moves) {
    const prev = board.halfmove;
    const captured = board.make(m);
    rows.push([formatIccsMove({ from: moveFrom(m), to: moveTo(m) }), count(board, depth - 1)]);
    board.unmake(m, captured, prev);
  }
  rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return new Map(rows);
}

function count(board: Board, depth: number): number {
  if (depth === 0) return 1;
  const moves: number[] = [];
  board.legal(moves);
  if (depth === 1) return moves.length;
  let total = 0;
  for (const m of moves) {
    const prev = board.halfmove;
    const captured = board.make(m);
    total += count(board, depth - 1);
    board.unmake(m, captured, prev);
  }
  return total;
}

function checkDepth(depth: number): void {
  if (!Number.isInteger(depth) || depth < 0) {
    throw new RangeError(`perft depth must be a non-negative integer: ${depth}`);
  }
}
