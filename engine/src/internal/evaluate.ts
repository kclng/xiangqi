/**
 * Static evaluation: material plus a bonus for where each piece stands. The unit
 * is a hundredth of a soldier that has not crossed the river.
 *
 * The numbers are our own, written by hand from general principles (chariots want
 * open central lines, horses the middle of the board, soldiers the enemy palace,
 * advisors and elephants their usual posts). They come from no other engine.
 */

import { FILES, RANKS, SQUARES } from '../coords.js';
import type { Board } from './board.js';
import {
  ADVISOR,
  CANNON,
  CHARIOT,
  ELEPHANT,
  GENERAL,
  HORSE,
  RED,
  SOLDIER,
  type Side,
} from './codes.js';

/** Material by piece type code. The general is never captured, so it counts nothing. */
export const MATERIAL: readonly number[] = (() => {
  const out = new Array<number>(8).fill(0);
  out[ADVISOR] = 200;
  out[ELEPHANT] = 200;
  out[HORSE] = 420;
  out[CHARIOT] = 950;
  out[CANNON] = 460;
  out[SOLDIER] = 100;
  return out;
})();

/**
 * Bonuses as Red sees the board: rank 9 at the top, files a to e. Files f to i
 * mirror d to a. `.` marks squares the piece cannot reach.
 */
export const PLACEMENT: Readonly<Record<number, string>> = {
  [GENERAL]: `
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .  -40  -40
      .    .    .  -20  -20
      .    .    .    0    0`,
  [ADVISOR]: `
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .  -10    .
      .    .    .    .   20
      .    .    .    0    .`,
  [ELEPHANT]: `
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .
      .    .    0    .    .
      .    .    .    .    .
    -20    .    .    .   20
      .    .    .    .    .
      .    .    0    .    .`,
  [HORSE]: `
      0   10   20   10   10
     10   30   50   40   20
     20   40   50   60   50
     30   60   60   70   70
     20   50   60   60   70
     10   40   50   60   60
     10   20   40   40   40
      0   10   30   20   20
    -10    0   10   10  -20
    -20  -10    0    0  -10`,
  [CHARIOT]: `
     30   30   30   40   40
     40   50   40   60   70
     30   40   40   50   50
     40   50   50   60   60
     40   50   50   60   60
     30   40   40   50   50
     10   20   20   40   40
      0   10   10   30   30
     10   20   10   40   20
    -20   10    0   30   10`,
  [CANNON]: `
     40   30   10  -10  -10
     20   20   10  -10  -10
     10   10    0  -10    0
      0   10   10   10   20
      0    0   10   10   20
      0    0   10   10   20
      0    0   10   10   20
      0   10   10   20   40
      0   10   10   10   10
      0    0   10   10    0`,
  [SOLDIER]: `
     20   30   40   50   50
     90  110  130  150  160
     90  110  130  150  150
     80  100  110  120  130
     70   80   90   90  100
      0    .   10    .   20
      0    .    0    .   10
      .    .    .    .    .
      .    .    .    .    .
      .    .    .    .    .`,
};

/**
 * What a piece is worth on a square, by `(code + 7) * SQUARES + square`: positive
 * for Red, negative for Black, so that the sum over the board is Red's advantage.
 */
export const VALUE: Int16Array = (() => {
  const out = new Int16Array(15 * SQUARES);
  for (const [key, table] of Object.entries(PLACEMENT)) {
    const type = Number(key);
    const cells = table.trim().split(/\s+/);
    for (let rank = 0; rank < RANKS; rank++) {
      for (let file = 0; file < FILES; file++) {
        const cell = cells[(RANKS - 1 - rank) * 5 + Math.min(file, FILES - 1 - file)]!;
        const value = MATERIAL[type]! + (cell === '.' ? 0 : Number(cell));
        // Black's pieces see the board turned by half a circle (contract §2.4).
        out[(type + 7) * SQUARES + rank * FILES + file] = value;
        out[(-type + 7) * SQUARES + (RANKS - 1 - rank) * FILES + file] = -value;
      }
    }
  }
  return out;
})();

/** The evaluation from the side to move's point of view. */
export function evaluate(board: Board): number {
  let red = 0;
  for (let sq = 0; sq < SQUARES; sq++) red += VALUE[(board.squares[sq]! + 7) * SQUARES + sq]!;
  return board.side === RED ? red : 0 - red;
}

/** How much a move changes the evaluation for `side`, which plays it. Call before the move. */
export function gain(board: Board, side: Side, from: number, to: number): number {
  const row = (board.squares[from]! + 7) * SQUARES;
  const captured = (board.squares[to]! + 7) * SQUARES;
  return side * (VALUE[row + to]! - VALUE[row + from]! - VALUE[captured + to]!);
}
