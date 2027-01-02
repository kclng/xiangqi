/**
 * Immutable positions and board-level move rules, as engine/src/position.ts.
 *
 * A Position is the board, the side to move, castling rights, the en passant square and the two
 * FEN counters. It knows the movement rules, check and legality, but not how a game ends by
 * repetition or the 50-move rule: that belongs to the game state (PR 2), which keeps the moves.
 *
 * So the functions here are **board-legal**. Every Position passed the checks of
 * docs/chess-contract.md §4.2, so movement is always defined.
 */

import type { Move, Square } from './coords.js';
import { PROMOTIONS, SQUARES, fileOf, formatUciMove, isSquare, rankOf } from './coords.js';
import { Board, moveFrom, movePromotion, moveTo, packMove } from './internal/board.js';
import {
  BISHOP,
  CASTLING_LETTERS,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  colorFromSide,
  pieceFromCode,
  sideFromColor,
  sideIndex,
} from './internal/codes.js';
import { placementKey } from './internal/placement.js';
import type { Color, Piece } from './pieces.js';

/** Largest halfmove counter a position may hold: at 100 the game is drawn. */
export const MAX_HALFMOVE = 100;
/** Largest fullmove number a FEN may hold: at most 6 digits. */
export const MAX_FULLMOVE = 999_999;

let wrap: (board: Board) => Position;
let unwrap: (position: Position) => Board;

export class Position {
  readonly #board: Board;

  static {
    wrap = (board) => new Position(board);
    unwrap = (position) => position.#board;
  }

  private constructor(board: Board) {
    this.#board = board;
    Object.freeze(this);
  }

  get sideToMove(): Color {
    return colorFromSide(this.#board.side);
  }

  /** The castling rights, as in a FEN: some of `KQkq` in that order, or `''`. */
  get castling(): string {
    let out = '';
    for (let i = 0; i < 4; i++) {
      if ((this.#board.castling & (1 << i)) !== 0) out += CASTLING_LETTERS[i];
    }
    return out;
  }

  /** The square a pawn can be taken on en passant now, or null, as in a FEN. */
  get enPassant(): Square | null {
    return this.#board.canTakeEnPassant() ? this.#board.enPassant : null;
  }

  /** Plies since the last capture or pawn move, 0–100. */
  get halfmove(): number {
    return this.#board.halfmove;
  }

  /** Starts at 1 and increases after each Black move. */
  get fullmove(): number {
    return this.#board.fullmove;
  }

  pieceAt(square: Square): Piece | null {
    if (!isSquare(square)) throw new RangeError(`square out of range: ${square}`);
    return pieceFromCode(this.#board.squares[square]!);
  }

  /** Every piece on the board, in square order (a1, b1, … h8). */
  pieces(): { square: Square; piece: Piece }[] {
    const out: { square: Square; piece: Piece }[] = [];
    const squares = this.#board.squares;
    for (let sq = 0; sq < SQUARES; sq++) {
      const piece = pieceFromCode(squares[sq]!);
      if (piece) out.push({ square: sq, piece });
    }
    return out;
  }

  /** Square of the given side's king (every Position has exactly one). */
  kingSquare(color: Color): Square {
    return this.#board.kings[sideIndex(sideFromColor(color))];
  }

  /**
   * Full equality: the same FEN, counters included. This is not repetition identity, which
   * ignores the counters: use `positionKey` for that.
   */
  equals(other: Position): boolean {
    const a = this.#board;
    const b = other.#board;
    return (
      a.halfmove === b.halfmove && a.fullmove === b.fullmove && placementKey(a) === placementKey(b)
    );
  }
}

/**
 * Position identity for repetition: board, side to move, castling rights, and the en passant
 * square if a capture there is legal. The first four fields of the canonical FEN, so it is exact.
 */
export function positionKey(position: Position): string {
  return placementKey(unwrap(position));
}

/** Package-internal: wrap a board the caller has just built and will not keep or change. */
export function positionFromBoard(board: Board): Position {
  return wrap(board);
}

/** Package-internal: the position's board. Callers must not change it. */
export function boardOf(position: Position): Board {
  return unwrap(position);
}

const PROMOTION_CODES = { queen: QUEEN, rook: ROOK, bishop: BISHOP, knight: KNIGHT } as const;
const PROMOTION_BY_CODE = [undefined, undefined, 'knight', 'bishop', 'rook', 'queen'] as const;

/** Package-internal: the public move for a packed one. */
export function unpackMove(m: number): Move {
  const from = moveFrom(m);
  const to = moveTo(m);
  const promotion = PROMOTION_BY_CODE[movePromotion(m)];
  return promotion ? { from, to, promotion } : { from, to };
}

/**
 * Board-legal moves for the side to move, in canonical order (contract §3). A position whose
 * game is over by the 50-move rule still lists its moves; the game state decides that.
 *
 * With `color` other than the side to move, the moves that side would have if it were its turn:
 * without en passant and castling, which depend on whose turn it is. They never take a king.
 */
export function legalMoves(position: Position, color: Color = position.sideToMove): Move[] {
  const board = unwrap(position).clone();
  const side = sideFromColor(color);
  if (side !== board.side) {
    board.side = side;
    board.enPassant = -1;
    board.castling = 0;
  }
  const packed: number[] = [];
  board.legal(packed);
  return sortMoves(packed.map(unpackMove));
}

/**
 * The canonical order of moves (contract §3): by the from square, then the to square, each by
 * its name as text (file, then rank), then promotion to queen, rook, bishop, knight.
 */
export function compareMoves(a: Move, b: Move): number {
  return orderKey(a) - orderKey(b);
}

const orderKey = (m: Move): number =>
  ((fileOf(m.from) * 8 + rankOf(m.from)) * 64 + fileOf(m.to) * 8 + rankOf(m.to)) * 5 +
  (m.promotion === undefined ? 0 : PROMOTIONS.indexOf(m.promotion) + 1);

/**
 * Sort moves in place into canonical order. Throws RangeError, leaving the array as it was, if a
 * move has an invalid square or promotion, or identical from and to squares.
 */
export function sortMoves(moves: Move[]): Move[] {
  for (const move of moves) formatUciMove(move); // validates the move
  return moves.sort(compareMoves);
}

/**
 * True when `move` is board-legal (in `legalMoves`). As in engine/, this can be true for a move
 * that `playMove` refuses: at a halfmove counter of 100, or a Black move at fullmove 999,999.
 */
export function isLegalMove(position: Position, move: Move): boolean {
  const packed: number[] = [];
  unwrap(position).clone().legal(packed);
  return packed.includes(packOrInvalid(move));
}

/**
 * The position after a board-legal move. Throws RangeError if the move is not legal, or if the
 * result could not be written as a FEN: at a halfmove counter of 100 the game is already drawn,
 * and the fullmove number cannot pass 999,999.
 */
export function playMove(position: Position, move: Move): Position {
  if (position.halfmove >= MAX_HALFMOVE) {
    throw new RangeError(`no move can follow a halfmove counter of ${MAX_HALFMOVE}`);
  }
  if (position.sideToMove === 'black' && position.fullmove >= MAX_FULLMOVE) {
    throw new RangeError(`fullmove number would exceed ${MAX_FULLMOVE}`);
  }
  const board = unwrap(position).clone();
  const packed: number[] = [];
  board.legal(packed);
  const m = packOrInvalid(move);
  if (!packed.includes(m)) throw new RangeError(`illegal move: ${describeMove(move)}`);
  board.make(m);
  return wrap(board);
}

/** True when the side to move (or `color`) is in check. */
export function isInCheck(position: Position, color: Color = position.sideToMove): boolean {
  return unwrap(position).inCheck(sideFromColor(color));
}

/**
 * True when `by` attacks `square`: one of its pieces could capture there, ignoring whether that
 * would expose its own king.
 */
export function isSquareAttacked(position: Position, square: Square, by: Color): boolean {
  if (!isSquare(square)) throw new RangeError(`square out of range: ${square}`);
  return unwrap(position).isAttacked(square, sideFromColor(by));
}

/**
 * The piece that `move` takes, also by en passant, where it stands beside the target square; null
 * if none. Does not check that the move is legal.
 */
export function capturedBy(position: Position, move: Move): Piece | null {
  if (!isSquare(move.from) || !isSquare(move.to)) {
    throw new RangeError(`square out of range: ${describeMove(move)}`);
  }
  const board = unwrap(position);
  const s = board.side;
  const b = board.squares;
  if (b[move.from]! * s <= 0) return null;
  if (b[move.from] === PAWN * s && move.to === board.enPassant) {
    return pieceFromCode(b[move.to - 8 * s]!);
  }
  return b[move.to]! * s < 0 ? pieceFromCode(b[move.to]!) : null;
}

/**
 * Package-internal: the packed move, or -1 (never a legal move) for anything malformed, including
 * a missing move from plain JavaScript.
 */
export function packOrInvalid(move: Move | null | undefined): number {
  if (!move || !isSquare(move.from) || !isSquare(move.to) || move.from === move.to) return -1;
  if (move.promotion === undefined) return packMove(move.from, move.to);
  if (!Object.hasOwn(PROMOTION_CODES, move.promotion)) return -1;
  return packMove(move.from, move.to, PROMOTION_CODES[move.promotion]);
}

/** Package-internal: a move for error messages, whatever it is. */
export function describeMove(move: Move): string {
  try {
    return formatUciMove(move);
  } catch {
    return JSON.stringify(move);
  }
}
