/**
 * Immutable positions and board-level move rules (docs/contract.md, spec §4.2).
 *
 * A Position is the board, the side to move and the two FEN counters. It knows
 * the movement rules, check and legality, but not game adjudication: repetition,
 * the no-capture draw and the ply cap belong to the game state (Milestone 1,
 * PR 2b), which keeps the move history those rules need.
 */

import type { Move, Square } from './coords.js';
import { SQUARES, formatIccsMove, isSquare } from './coords.js';
import type { Color, Piece } from './pieces.js';
import { Board, moveFrom, moveTo, packMove } from './internal/board.js';
import {
  codeFromPiece,
  colorFromSide,
  pieceFromCode,
  sideFromColor,
  type Side,
} from './internal/codes.js';

/** Largest halfmove counter a position may hold (contract §5.2). */
export const MAX_HALFMOVE = 120;
/** Largest fullmove number a FEN may hold: at most 6 digits (contract §3.1). */
export const MAX_FULLMOVE = 999_999;

const BOARD = Symbol('board');

export class Position {
  /** @internal */
  readonly [BOARD]: Board;

  /** @internal Use parseFen, initialPosition or Position.fromPieces. */
  private constructor(board: Board) {
    this[BOARD] = board;
    Object.freeze(this);
  }

  /** @internal Wrap a board; the caller must not mutate it afterwards. */
  static fromBoard(board: Board): Position {
    return new Position(board);
  }

  /**
   * Build a position from a list of pieces. Checks only that squares and
   * counters are in range and no square is used twice; FEN-level validity
   * (generals, zones, check) is checked by parseFen, not here.
   */
  static fromPieces(
    pieces: Iterable<{ readonly square: Square; readonly piece: Piece }>,
    sideToMove: Color,
    halfmove = 0,
    fullmove = 1,
  ): Position {
    const squares = new Int8Array(SQUARES);
    for (const { square, piece } of pieces) {
      if (!isSquare(square)) throw new RangeError(`square out of range: ${square}`);
      if (squares[square] !== 0) throw new RangeError(`square used twice: ${square}`);
      squares[square] = codeFromPiece(piece);
    }
    checkCounters(halfmove, fullmove);
    return new Position(new Board(squares, sideFromColor(sideToMove), halfmove, fullmove));
  }

  get sideToMove(): Color {
    return colorFromSide(this[BOARD].side);
  }

  /** Plies since the last capture, 0–120. */
  get halfmove(): number {
    return this[BOARD].halfmove;
  }

  /** Starts at 1 and increases after each Black move. */
  get fullmove(): number {
    return this[BOARD].fullmove;
  }

  pieceAt(square: Square): Piece | null {
    if (!isSquare(square)) throw new RangeError(`square out of range: ${square}`);
    return pieceFromCode(this[BOARD].squares[square]!);
  }

  /** Every piece on the board, in square order (a0, b0, … i9). */
  pieces(): { square: Square; piece: Piece }[] {
    const out: { square: Square; piece: Piece }[] = [];
    const squares = this[BOARD].squares;
    for (let sq = 0; sq < SQUARES; sq++) {
      const piece = pieceFromCode(squares[sq]!);
      if (piece) out.push({ square: sq, piece });
    }
    return out;
  }

  /** Square of the given side's general, or null if it has none. */
  generalSquare(color: Color): Square | null {
    const sq = this[BOARD].generals[color === 'red' ? 0 : 1];
    return sq >= 0 ? sq : null;
  }

  /** True when both positions have the same board, side to move and counters. */
  equals(other: Position): boolean {
    const a = this[BOARD];
    const b = other[BOARD];
    if (a.side !== b.side || a.halfmove !== b.halfmove || a.fullmove !== b.fullmove) {
      return false;
    }
    for (let sq = 0; sq < SQUARES; sq++) {
      if (a.squares[sq] !== b.squares[sq]) return false;
    }
    return true;
  }
}

/** @internal Read-only access to a position's board for engine modules. */
export function boardOf(position: Position): Board {
  return position[BOARD];
}

/**
 * Legal moves for the side to move, in canonical order (sorted by ICCS text).
 * Board rules only: a position whose game is already over by repetition or the
 * no-capture rule still lists its moves here; the game state decides that.
 */
export function legalMoves(position: Position): Move[] {
  const board = position[BOARD].clone();
  const packed: number[] = [];
  board.legal(packed);
  return sortMoves(packed.map((m) => ({ from: moveFrom(m), to: moveTo(m) })));
}

/** Sort moves into canonical order: by ICCS text (from square, then to square). */
export function sortMoves(moves: Move[]): Move[] {
  return moves
    .map((m) => ({ m, key: formatIccsMove(m) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ m }) => m);
}

export function isLegalMove(position: Position, move: Move): boolean {
  if (!isSquare(move.from) || !isSquare(move.to) || move.from === move.to) return false;
  const board = position[BOARD].clone();
  const packed: number[] = [];
  board.legal(packed);
  return packed.includes(packMove(move.from, move.to));
}

/**
 * The position after a legal move. Throws RangeError if the move is not legal,
 * or if the position's halfmove counter is already 120 (the game is over by the
 * no-capture rule, contract §5.2, so no further move exists).
 */
export function playMove(position: Position, move: Move): Position {
  if (!isLegalMove(position, move)) {
    throw new RangeError(`illegal move: ${describe(move)}`);
  }
  if (position.halfmove >= MAX_HALFMOVE) {
    throw new RangeError('no move can follow a halfmove counter of 120');
  }
  if (position.sideToMove === 'black' && position.fullmove >= MAX_FULLMOVE) {
    throw new RangeError(`fullmove number would exceed ${MAX_FULLMOVE}`);
  }
  const board = position[BOARD].clone();
  board.make(packMove(move.from, move.to));
  return Position.fromBoard(board);
}

/** True when the side to move (or `color`) is in check, including facing generals. */
export function isInCheck(position: Position, color: Color = position.sideToMove): boolean {
  return position[BOARD].inCheck(sideFromColor(color));
}

/**
 * True when `by` attacks `square`: one of its pieces could move there and
 * capture, ignoring whether that would expose its own general. The flying
 * general counts only when `square` holds the other side's general.
 */
export function isSquareAttacked(position: Position, square: Square, by: Color): boolean {
  if (!isSquare(square)) throw new RangeError(`square out of range: ${square}`);
  return position[BOARD].isAttacked(square, sideFromColor(by) as Side);
}

/** True when the move captures a piece. Does not check legality. */
export function isCapture(position: Position, move: Move): boolean {
  if (!isSquare(move.to)) throw new RangeError(`square out of range: ${move.to}`);
  return position[BOARD].squares[move.to] !== 0;
}

export function checkCounters(halfmove: number, fullmove: number): void {
  if (!Number.isInteger(halfmove) || halfmove < 0 || halfmove > MAX_HALFMOVE) {
    throw new RangeError(`halfmove out of range: ${halfmove}`);
  }
  if (!Number.isInteger(fullmove) || fullmove < 1 || fullmove > MAX_FULLMOVE) {
    throw new RangeError(`fullmove out of range: ${fullmove}`);
  }
}

function describe(move: Move): string {
  try {
    return formatIccsMove(move);
  } catch {
    return JSON.stringify(move);
  }
}
