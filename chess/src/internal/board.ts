/**
 * Internal mutable board for move generation, legality and perft, as engine/src/internal/board.ts.
 * Not exported from the package: callers use the immutable Position.
 *
 * Moves are packed integers in 15 bits: from | (to << 6) | (promotion << 12), where promotion is
 * 0 or the code of the new piece. Castling and en passant are not marked in the move: the board
 * tells them apart, so a packed move is exactly the public `Move`.
 *
 * Unlike Xiangqi's board, which hands the captured piece back to the caller, this one keeps its
 * own stack of what `unmake` needs: chess has four such values, not two.
 */

import { SQUARES } from '../coords.js';
import type { Side } from './codes.js';
import {
  BISHOP,
  BLACK,
  KING,
  KNIGHT,
  PAWN,
  PROMOTION_ORDER,
  QUEEN,
  ROOK,
  WHITE,
  WHITE_LONG,
  WHITE_SHORT,
  BLACK_LONG,
  BLACK_SHORT,
  sideIndex,
} from './codes.js';
import {
  CASTLING_KEPT,
  DIAGONAL,
  KING_MOVES,
  KNIGHT_MOVES,
  PAWN_CAPTURES,
  RAYS,
  STRAIGHT,
  rankOfSq,
} from './geometry.js';

export const packMove = (from: number, to: number, promotion = 0): number =>
  from | (to << 6) | (promotion << 12);
export const moveFrom = (m: number): number => m & 63;
export const moveTo = (m: number): number => (m >> 6) & 63;
export const movePromotion = (m: number): number => m >> 12;

const ALL = [...STRAIGHT, ...DIAGONAL];

/** Where the king and rook go when castling, by the king's target square. */
const ROOK_FOR_CASTLING: Readonly<Record<number, readonly [number, number]>> = {
  6: [7, 5],
  2: [0, 3],
  62: [63, 61],
  58: [56, 59],
};

/** Index into `counts` for a side and a piece type (1..6). */
export const countIndex = (side: Side, type: number): number => sideIndex(side) * 7 + type;

export class Board {
  readonly squares: Int8Array;
  side: Side;
  /** Castling rights as bits: 1 White short, 2 White long, 4 Black short, 8 Black long. */
  castling: number;
  /**
   * The square a pawn has just passed over with a double step, or -1. Set after every double
   * step, whether or not a capture there is possible: FEN and keys write it only when one is.
   */
  enPassant: number;
  halfmove: number;
  fullmove: number;
  /** kings[0] = White king's square, kings[1] = Black's; -1 if absent. */
  readonly kings: [number, number];
  /** How many pieces of each side and type: `countIndex(side, type)`. */
  readonly counts: Int8Array;
  /** What `unmake` restores, one number for each `make`. */
  readonly #undo: number[] = [];

  /**
   * Kings and counts are found by scanning. With more than one king of a color, the scan keeps
   * the last; such boards never become a Position (see validate.ts).
   */
  constructor(
    squares: Int8Array,
    side: Side,
    castling: number,
    enPassant: number,
    halfmove: number,
    fullmove: number,
  ) {
    if (squares.length !== SQUARES) throw new RangeError('board must have 64 squares');
    this.squares = squares;
    this.side = side;
    this.castling = castling;
    this.enPassant = enPassant;
    this.halfmove = halfmove;
    this.fullmove = fullmove;
    this.kings = [-1, -1];
    this.counts = new Int8Array(14);
    for (let sq = 0; sq < SQUARES; sq++) {
      const code = squares[sq]!;
      if (code === 0) continue;
      this.counts[countIndex(code > 0 ? WHITE : BLACK, Math.abs(code))]!++;
      if (code === KING) this.kings[0] = sq;
      else if (code === -KING) this.kings[1] = sq;
    }
  }

  /**
   * A copy. With `withUndo`, it can also take back the moves played before the copy, as a game's
   * Track needs; without, its undo stack starts empty, so that positions stay small.
   */
  clone(withUndo = false): Board {
    const copy = new Board(
      new Int8Array(this.squares),
      this.side,
      this.castling,
      this.enPassant,
      this.halfmove,
      this.fullmove,
    );
    if (withUndo) copy.#undo.push(...this.#undo);
    return copy;
  }

  /** Play a move without any legality check. `unmake` takes it back. */
  make(m: number): void {
    const from = moveFrom(m);
    const to = moveTo(m);
    const promotion = movePromotion(m);
    const sq = this.squares;
    const s = this.side;
    const moving = sq[from]!;
    const type = moving * s;
    let captured = sq[to]!;
    if (type === PAWN && to === this.enPassant) {
      // The pawn taken stands beside the target square, which is empty.
      captured = sq[to - 8 * s]!;
      sq[to - 8 * s] = 0;
    }
    // Captured piece (code + 6, 4 bits), castling (4 bits), en passant + 1 (7 bits), then halfmove.
    this.#undo.push(
      (captured + 6) | (this.castling << 4) | ((this.enPassant + 1) << 8) | (this.halfmove << 15),
    );
    sq[to] = promotion ? promotion * s : moving;
    sq[from] = 0;
    if (captured !== 0) this.counts[countIndex(-s as Side, -captured * s)]!--;
    if (promotion) {
      this.counts[countIndex(s, PAWN)]!--;
      this.counts[countIndex(s, promotion)]!++;
    }
    if (type === KING) {
      this.kings[sideIndex(s)] = to;
      const rook = to - from === 2 || from - to === 2 ? ROOK_FOR_CASTLING[to] : undefined;
      if (rook) {
        sq[rook[1]] = sq[rook[0]]!;
        sq[rook[0]] = 0;
      }
    }
    this.castling &= CASTLING_KEPT[from]! & CASTLING_KEPT[to]!;
    this.enPassant = type === PAWN && (to - from === 16 || from - to === 16) ? (from + to) / 2 : -1;
    this.halfmove = type === PAWN || captured !== 0 ? 0 : this.halfmove + 1;
    if (s === BLACK) this.fullmove++;
    this.side = -s as Side;
  }

  /** Take back the last `make(m)`. */
  unmake(m: number): void {
    const from = moveFrom(m);
    const to = moveTo(m);
    const promotion = movePromotion(m);
    const sq = this.squares;
    const s = -this.side as Side;
    this.side = s;
    if (s === BLACK) this.fullmove--;
    const undo = this.#undo.pop()!;
    const captured = (undo & 15) - 6;
    this.castling = (undo >> 4) & 15;
    this.enPassant = ((undo >> 8) & 127) - 1;
    this.halfmove = undo >>> 15;
    const moving = promotion ? PAWN * s : sq[to]!;
    sq[from] = moving;
    if (promotion) {
      this.counts[countIndex(s, promotion)]!--;
      this.counts[countIndex(s, PAWN)]!++;
    }
    if (moving === KING * s) {
      this.kings[sideIndex(s)] = from;
      const rook = to - from === 2 || from - to === 2 ? ROOK_FOR_CASTLING[to] : undefined;
      if (rook) {
        sq[rook[0]] = sq[rook[1]]!;
        sq[rook[1]] = 0;
      }
    }
    if (moving === PAWN * s && to === this.enPassant) {
      sq[to] = 0;
      sq[to - 8 * s] = captured;
    } else {
      sq[to] = captured;
    }
    if (captured !== 0) this.counts[countIndex(-s as Side, -captured * s)]!++;
  }

  /**
   * True when `by` attacks sq: a piece of `by` could capture on sq, ignoring whether that would
   * expose its own king. Pawns count by their captures, not their steps forward.
   */
  isAttacked(sq: number, by: Side): boolean {
    const b = this.squares;
    // A pawn of `by` attacks sq from where a pawn of the other side on sq would capture.
    for (const from of PAWN_CAPTURES[sideIndex(-by as Side)][sq]!) {
      if (b[from] === by * PAWN) return true;
    }
    for (const from of KNIGHT_MOVES[sq]!) if (b[from] === by * KNIGHT) return true;
    for (const from of KING_MOVES[sq]!) if (b[from] === by * KING) return true;
    const rays = RAYS[sq]!;
    for (const d of STRAIGHT) {
      for (const from of rays[d]!) {
        const p = b[from]!;
        if (p === 0) continue;
        if (p === by * ROOK || p === by * QUEEN) return true;
        break;
      }
    }
    for (const d of DIAGONAL) {
      for (const from of rays[d]!) {
        const p = b[from]!;
        if (p === 0) continue;
        if (p === by * BISHOP || p === by * QUEEN) return true;
        break;
      }
    }
    return false;
  }

  /** True when `side`'s king is attacked. */
  inCheck(side: Side): boolean {
    const king = this.kings[sideIndex(side)];
    return king >= 0 && this.isAttacked(king, -side as Side);
  }

  /**
   * Append the side to move's pseudo-legal moves to `out`: moves that follow each piece's rules
   * and do not land on a friendly piece or take a king. Castling is only added when the king is
   * not in check and does not pass an attacked square; whether a move leaves the mover's own king
   * attacked, also on its target square, is not checked here.
   */
  pseudoLegal(out: number[]): void {
    const b = this.squares;
    const s = this.side;
    for (let from = 0; from < SQUARES; from++) {
      const type = b[from]! * s;
      if (type <= 0) continue;
      switch (type) {
        case PAWN:
          this.#pawn(out, from);
          break;
        case KNIGHT:
          for (const to of KNIGHT_MOVES[from]!) this.#push(out, from, to);
          break;
        case KING:
          for (const to of KING_MOVES[from]!) this.#push(out, from, to);
          this.#castling(out, from);
          break;
        default: {
          const rays = RAYS[from]!;
          const dirs = type === ROOK ? STRAIGHT : type === BISHOP ? DIAGONAL : ALL;
          for (const d of dirs) {
            for (const to of rays[d]!) {
              this.#push(out, from, to);
              if (b[to] !== 0) break;
            }
          }
        }
      }
    }
  }

  #pawn(out: number[], from: number): void {
    const b = this.squares;
    const s = this.side;
    const last = s === WHITE ? 7 : 0;
    const add = (to: number): void => {
      if (rankOfSq(to) !== last) out.push(packMove(from, to));
      else for (const code of PROMOTION_ORDER) out.push(packMove(from, to, code));
    };
    const one = from + 8 * s;
    if (b[one] === 0) {
      add(one);
      const home = s === WHITE ? 1 : 6;
      if (rankOfSq(from) === home && b[one + 8 * s] === 0) out.push(packMove(from, one + 8 * s));
    }
    for (const to of PAWN_CAPTURES[sideIndex(s)][from]!) {
      const target = b[to]! * s;
      if ((target < 0 && target !== -KING) || to === this.enPassant) add(to);
    }
  }

  #castling(out: number[], from: number): void {
    const s = this.side;
    const home = s === WHITE ? 4 : 60;
    if (from !== home || this.castling === 0 || this.inCheck(s)) return;
    const b = this.squares;
    const them = -s as Side;
    const [short, long] = s === WHITE ? [WHITE_SHORT, WHITE_LONG] : [BLACK_SHORT, BLACK_LONG];
    const free = (...squares: number[]): boolean => squares.every((sq) => b[sq] === 0);
    const safe = (...squares: number[]): boolean =>
      squares.every((sq) => !this.isAttacked(sq, them));
    if ((this.castling & short) !== 0 && b[home + 3] === ROOK * s) {
      if (free(home + 1, home + 2) && safe(home + 1)) out.push(packMove(home, home + 2));
    }
    if ((this.castling & long) !== 0 && b[home - 4] === ROOK * s) {
      if (free(home - 1, home - 2, home - 3) && safe(home - 1)) out.push(packMove(home, home - 2));
    }
  }

  /** Push from→to unless it lands on a friendly piece or takes a king. */
  #push(out: number[], from: number, to: number): void {
    const target = this.squares[to]! * this.side;
    if (target > 0 || target === -KING) return;
    out.push(packMove(from, to));
  }

  /** Whether a pseudo-legal move leaves the mover's own king safe. */
  isSafe(m: number): boolean {
    const s = this.side;
    this.make(m);
    const safe = !this.inCheck(s);
    this.unmake(m);
    return safe;
  }

  /** Append the side to move's legal moves to `out`. */
  legal(out: number[]): void {
    const pseudo: number[] = [];
    this.pseudoLegal(pseudo);
    for (const m of pseudo) if (this.isSafe(m)) out.push(m);
  }

  /** Whether the side to move has any legal move; stops at the first one. */
  hasLegalMove(): boolean {
    const pseudo: number[] = [];
    this.pseudoLegal(pseudo);
    return pseudo.some((m) => this.isSafe(m));
  }

  /** Whether the side to move can take en passant now, legally. */
  canTakeEnPassant(): boolean {
    const ep = this.enPassant;
    if (ep < 0) return false;
    const s = this.side;
    // The pawns that could take stand where a pawn of the other side on ep would capture.
    return PAWN_CAPTURES[sideIndex(-s as Side)][ep]!.some(
      (from) => this.squares[from] === PAWN * s && this.isSafe(packMove(from, ep)),
    );
  }
}
