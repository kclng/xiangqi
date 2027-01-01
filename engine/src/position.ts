/**
 * Immutable positions and board-level move rules (docs/contract.md, spec §4.2).
 *
 * A Position is the board, the side to move and the two FEN counters. It knows
 * the movement rules, check and legality, but not game adjudication: repetition,
 * the no-capture draw and the ply cap belong to GameState (game.ts), which
 * keeps the move history those rules need.
 *
 * So the functions here are **board-legal**: `legalMoves` and `isLegalMove`
 * answer "does this move follow the rules of movement and check?", not "may
 * this move be played in the game right now?". GameState is the API the
 * web app and bots should use for the latter.
 *
 * Every Position passes the "playable" checks of contract §3.2 (one general per
 * side, generals, advisors and elephants in their zones, the side not to move
 * not in check), whichever way it was built, so movement is always defined.
 */

import type { Move, Square } from './coords.js';
import { SQUARES, fileOf, isSquare, rankOf, formatIccsMove } from './coords.js';
import type { Color, Piece } from './pieces.js';
import { Board, moveFrom, moveTo, packMove } from './internal/board.js';
import {
  codeFromPiece,
  colorFromSide,
  pieceFromCode,
  sideFromColor,
  sideIndex,
} from './internal/codes.js';
import { placementKey } from './internal/placement.js';
import { positionProblem } from './internal/validate.js';

/** Largest halfmove counter a position may hold (contract §5.2). */
export const MAX_HALFMOVE = 120;
/** Largest fullmove number a FEN may hold: at most 6 digits (contract §3.1). */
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

  /**
   * Build a position from a list of pieces. Throws RangeError if a square or
   * counter is out of range, a square is used twice, or the position fails the
   * "playable" checks (contract §3.2): exactly one general per side, generals
   * in their palaces, advisors and elephants on their points, and the side not
   * to move not in check. Soldier squares and piece counts are not checked.
   */
  static fromPieces(
    pieces: Iterable<{ readonly square: Square; readonly piece: Piece }>,
    sideToMove: Color,
    halfmove = 0,
    fullmove = 1,
  ): Position {
    const side = sideFromColor(sideToMove);
    const squares = new Int8Array(SQUARES);
    for (const { square, piece } of pieces) {
      if (!isSquare(square)) throw new RangeError(`square out of range: ${square}`);
      if (squares[square] !== 0) throw new RangeError(`square used twice: ${square}`);
      squares[square] = codeFromPiece(piece);
    }
    checkCounters(halfmove, fullmove);
    const board = new Board(squares, side, halfmove, fullmove);
    const problem = positionProblem(board, 'playable');
    if (problem) throw new RangeError(problem.message);
    return new Position(board);
  }

  get sideToMove(): Color {
    return colorFromSide(this.#board.side);
  }

  /** Plies since the last capture, 0–120. */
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

  /** Every piece on the board, in square order (a0, b0, … i9). */
  pieces(): { square: Square; piece: Piece }[] {
    const out: { square: Square; piece: Piece }[] = [];
    const squares = this.#board.squares;
    for (let sq = 0; sq < SQUARES; sq++) {
      const piece = pieceFromCode(squares[sq]!);
      if (piece) out.push({ square: sq, piece });
    }
    return out;
  }

  /** Square of the given side's general (every Position has exactly one). */
  generalSquare(color: Color): Square {
    return this.#board.generals[sideIndex(sideFromColor(color))];
  }

  /**
   * Full equality: same board, side to move **and counters**. This is not
   * repetition identity, which ignores the counters: use `positionKey` for
   * that.
   */
  equals(other: Position): boolean {
    const a = this.#board;
    const b = other.#board;
    if (a.side !== b.side || a.halfmove !== b.halfmove || a.fullmove !== b.fullmove) {
      return false;
    }
    for (let sq = 0; sq < SQUARES; sq++) {
      if (a.squares[sq] !== b.squares[sq]) return false;
    }
    return true;
  }
}

/**
 * Position identity for repetition (contract §5.1): the board and side to move,
 * without the counters. Two positions are the same for repetition exactly when
 * their keys are equal. The key is the first two fields of the canonical FEN,
 * so it is exact (not a hash) and the same in every implementation.
 */
export function positionKey(position: Position): string {
  return placementKey(unwrap(position));
}

/**
 * Package-internal: wrap a board the caller has just built and will not keep
 * or mutate. Not exported from the package entry point.
 */
export function positionFromBoard(board: Board): Position {
  return wrap(board);
}

/** Package-internal: the position's board. Callers must not mutate it. */
export function boardOf(position: Position): Board {
  return unwrap(position);
}

/**
 * Board-legal moves for the side to move, in canonical order (sorted by ICCS
 * text). A position whose game is already over (repetition, the no-capture
 * rule) still lists its moves here; the game state decides that.
 *
 * With `color`, the moves that side would have if it were its turn. They never take the
 * other general, even one that is in check.
 */
export function legalMoves(position: Position, color: Color = position.sideToMove): Move[] {
  const packed: number[] = [];
  const board = unwrap(position).clone();
  board.side = sideFromColor(color);
  board.legal(packed);
  return sortMoves(packed.map((m) => ({ from: moveFrom(m), to: moveTo(m) })));
}

/** ICCS text order is file, then rank, of the from square, then of the to square. */
const iccsKey = (m: Move): number =>
  ((fileOf(m.from) * 10 + rankOf(m.from)) * 9 + fileOf(m.to)) * 10 + rankOf(m.to);

/**
 * Sort moves in place into canonical order: by ICCS text (from square, then to
 * square). Throws RangeError, leaving the array as it was, if a move has an
 * invalid square or identical from and to squares.
 */
export function sortMoves(moves: Move[]): Move[] {
  for (const move of moves) formatIccsMove(move); // validates the move
  return moves.sort((a, b) => iccsKey(a) - iccsKey(b));
}

/**
 * True when `move` is board-legal (in `legalMoves`).
 *
 * Intended behavior (docs/decisions.md, PR 2a decision 1): this can be true
 * for a move that `playMove` refuses, namely when the halfmove counter is
 * already 120 (or for a Black move at fullmove 999,999). That is deliberate.
 * Board legality and "may this move be played in the game now" are separate
 * questions: the first belongs here, the second to GameState (game.ts),
 * which is the only API the web app and bots should use to play moves.
 */
export function isLegalMove(position: Position, move: Move): boolean {
  const packed: number[] = [];
  unwrap(position).clone().legal(packed);
  return packed.includes(packOrInvalid(move));
}

/**
 * The position after a board-legal move. Throws RangeError if the move is not
 * legal, or if the result could not be written as a FEN: a halfmove counter of
 * 120 means the game is already over by the no-capture rule (contract §5.2), and
 * the fullmove number cannot pass 999,999.
 */
export function playMove(position: Position, move: Move): Position {
  // Intended behavior (docs/decisions.md, PR 2a decision 1): these two checks
  // run even for a board-legal move, so `isLegalMove` may be true here while
  // this throws. A Position only refuses what no FEN could represent (halfmove
  // 121, fullmove 1,000,000). Ending the game at halfmove 120 is
  // GameState's job; its own move list is empty once the game is over.
  if (position.halfmove >= MAX_HALFMOVE) {
    throw new RangeError('no move can follow a halfmove counter of 120');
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

/** True when the side to move (or `color`) is in check, including facing generals. */
export function isInCheck(position: Position, color: Color = position.sideToMove): boolean {
  return unwrap(position).inCheck(sideFromColor(color));
}

/**
 * True when `by` attacks `square`: one of its pieces could move there and
 * capture, ignoring whether that would expose its own general. The flying
 * general counts only when `square` holds the other side's general.
 */
export function isSquareAttacked(position: Position, square: Square, by: Color): boolean {
  if (!isSquare(square)) throw new RangeError(`square out of range: ${square}`);
  return unwrap(position).isAttacked(square, sideFromColor(by));
}

/**
 * True when `move` starts on a piece of the side to move and ends on a piece of
 * the other side. Does not check that the move is legal.
 */
export function isCapture(position: Position, move: Move): boolean {
  if (!isSquare(move.from) || !isSquare(move.to)) {
    throw new RangeError(`square out of range: ${describeMove(move)}`);
  }
  const board = unwrap(position);
  const side = board.side;
  return board.squares[move.from]! * side > 0 && board.squares[move.to]! * side < 0;
}

export function checkCounters(halfmove: number, fullmove: number): void {
  if (!Number.isInteger(halfmove) || halfmove < 0 || halfmove > MAX_HALFMOVE) {
    throw new RangeError(`halfmove out of range: ${halfmove}`);
  }
  if (!Number.isInteger(fullmove) || fullmove < 1 || fullmove > MAX_FULLMOVE) {
    throw new RangeError(`fullmove out of range: ${fullmove}`);
  }
}

/**
 * Package-internal: the packed move, or -1 (never a legal move) for anything
 * malformed, including a missing move from plain JavaScript.
 */
export function packOrInvalid(move: Move | null | undefined): number {
  if (!move || !isSquare(move.from) || !isSquare(move.to) || move.from === move.to) return -1;
  return packMove(move.from, move.to);
}

/** Package-internal: a move for error messages, whatever it is. */
export function describeMove(move: Move): string {
  try {
    return formatIccsMove(move);
  } catch {
    return JSON.stringify(move);
  }
}
