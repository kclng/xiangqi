/**
 * Mirror and color-swap transforms (docs/contract.md §2.4).
 *
 * Both are involutions. Counters (halfmove, fullmove) are unchanged by both.
 */

import type { Move } from './coords.js';
import { SQUARES, colorSwapSquare, mirrorSquare } from './coords.js';
import { Board } from './internal/board.js';
import type { Side } from './internal/codes.js';
import { type Position, boardOf, positionFromBoard } from './position.js';

/** Left–right mirror: file → 8 − file. Pieces and side to move unchanged. */
export function mirrorPosition(position: Position): Position {
  const src = boardOf(position);
  const squares = new Int8Array(SQUARES);
  for (let sq = 0; sq < SQUARES; sq++) squares[mirrorSquare(sq)] = src.squares[sq]!;
  return positionFromBoard(new Board(squares, src.side, src.halfmove, src.fullmove));
}

/** Color swap: rank → 9 − rank, every piece changes color, side to move flips. */
export function colorSwapPosition(position: Position): Position {
  const src = boardOf(position);
  const squares = new Int8Array(SQUARES);
  for (let sq = 0; sq < SQUARES; sq++) squares[colorSwapSquare(sq)] = -src.squares[sq]!;
  return positionFromBoard(new Board(squares, -src.side as Side, src.halfmove, src.fullmove));
}

export function mirrorMove(move: Move): Move {
  return { from: mirrorSquare(move.from), to: mirrorSquare(move.to) };
}

export function colorSwapMove(move: Move): Move {
  return { from: colorSwapSquare(move.from), to: colorSwapSquare(move.to) };
}
