/**
 * The checks of docs/chess-contract.md §4.2, run by parseFen. Chess has one strict form, so there
 * is one level, where engine/src/internal/validate.ts has two.
 */

import { SQUARES } from '../coords.js';
import type { Board } from './board.js';
import type { Side } from './codes.js';
import { countIndex } from './board.js';
import {
  BISHOP,
  BLACK,
  BLACK_LONG,
  BLACK_SHORT,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  WHITE,
  WHITE_LONG,
  WHITE_SHORT,
} from './codes.js';
import { fileOfSq, rankOfSq } from './geometry.js';

export type PositionProblemCode =
  'kings' | 'check' | 'pawn_rank' | 'piece_count' | 'castling' | 'en_passant';

/** How many of each type a side starts with, by code. */
const START = [0, 8, 2, 2, 2, 1, 1];

/** The first problem found, or null if the position may stand in a game. */
export function positionProblem(
  board: Board,
): { code: PositionProblemCode; message: string } | null {
  for (const [side, who] of [
    [WHITE, 'White'],
    [BLACK, 'Black'],
  ] as const) {
    const count = (type: number): number => board.counts[countIndex(side, type)]!;
    if (count(KING) !== 1) {
      return { code: 'kings', message: `${who} has ${count(KING)} kings; 1 expected` };
    }
    if (count(PAWN) > 8) return { code: 'piece_count', message: `${who} has more than 8 pawns` };
    // Each piece beyond those at the start came from a pawn.
    let extra = 0;
    for (const type of [KNIGHT, BISHOP, ROOK, QUEEN])
      extra += Math.max(0, count(type) - START[type]!);
    if (extra > 8 - count(PAWN)) {
      return { code: 'piece_count', message: `${who} has more promoted pieces than missing pawns` };
    }
  }
  for (let sq = 0; sq < SQUARES; sq++) {
    const rank = rankOfSq(sq);
    if (Math.abs(board.squares[sq]!) === PAWN && (rank === 0 || rank === 7)) {
      return { code: 'pawn_rank', message: 'a pawn on rank 1 or 8' };
    }
  }
  const castling = castlingProblem(board);
  if (castling) return { code: 'castling', message: castling };
  if (board.inCheck(-board.side as Side)) {
    return { code: 'check', message: 'the side not to move is in check' };
  }
  const enPassant = enPassantProblem(board);
  if (enPassant) return { code: 'en_passant', message: enPassant };
  return null;
}

function castlingProblem(board: Board): string | null {
  const b = board.squares;
  const rights = [
    [WHITE_SHORT, 4, 7, KING, ROOK, 'K'],
    [WHITE_LONG, 4, 0, KING, ROOK, 'Q'],
    [BLACK_SHORT, 60, 63, -KING, -ROOK, 'k'],
    [BLACK_LONG, 60, 56, -KING, -ROOK, 'q'],
  ] as const;
  for (const [bit, king, rook, kingCode, rookCode, letter] of rights) {
    if ((board.castling & bit) !== 0 && (b[king] !== kingCode || b[rook] !== rookCode)) {
      return `castling right ${letter} without king and rook at home`;
    }
  }
  return null;
}

/**
 * The square must be one a pawn of the other side has just passed over, with the counter at 0,
 * and a capture there must be legal: a FEN names it only then.
 */
function enPassantProblem(board: Board): string | null {
  const ep = board.enPassant;
  if (ep < 0) return null;
  const s = board.side;
  const b = board.squares;
  const name = `${'abcdefgh'[fileOfSq(ep)]}${rankOfSq(ep) + 1}`;
  // White to move: a Black pawn went from rank 7 over rank 6 (index 5) to rank 5.
  const rank = s === WHITE ? 5 : 2;
  if (rankOfSq(ep) !== rank || b[ep] !== 0 || b[ep + 8 * s] !== 0 || b[ep - 8 * s] !== -s * PAWN) {
    return `no pawn can just have passed over ${name}`;
  }
  if (board.halfmove !== 0) return `en passant square ${name} with a counter other than 0`;
  if (!board.canTakeEnPassant()) return `en passant square ${name} where no capture is legal`;
  return null;
}
