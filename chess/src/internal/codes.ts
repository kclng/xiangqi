/**
 * Internal piece codes, as in engine/src/internal/codes.ts. A square holds 0 when empty, +type
 * for White and -type for Black, so `code * side > 0` means "belongs to side" when side is +1
 * (White) or -1 (Black).
 */

import { PROMOTIONS, type Promotion } from '../coords.js';
import type { Color, Piece, PieceType } from '../pieces.js';

export type Side = 1 | -1;
export const WHITE: Side = 1;
export const BLACK: Side = -1;

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

/** FEN letter by piece code + 6: Black (lowercase), empty, White (uppercase). */
export const PIECE_LETTERS = 'kqrbnp.PNBRQK';

const TYPES: readonly PieceType[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

/** Frozen Piece objects, indexed by code + 6. */
const PIECES: readonly (Piece | null)[] = (() => {
  const out: (Piece | null)[] = [];
  for (let code = -6; code <= 6; code++) {
    if (code === 0) out.push(null);
    else {
      const type = TYPES[Math.abs(code) - 1]!;
      out.push(Object.freeze({ color: code > 0 ? 'white' : 'black', type }));
    }
  }
  return out;
})();

export function pieceFromCode(code: number): Piece | null {
  return PIECES[code + 6] ?? null;
}

export function codeFromPiece(piece: Piece): number {
  const type = TYPES.indexOf(piece.type) + 1;
  if (type === 0) throw new RangeError(`unknown piece type: ${String(piece.type)}`);
  return sideFromColor(piece.color) * type;
}

/** Throws RangeError for anything but the two colors (plain JavaScript callers). */
export function sideFromColor(color: Color): Side {
  if (color === 'white') return WHITE;
  if (color === 'black') return BLACK;
  throw new RangeError(`invalid color: ${String(color)}`);
}

export function colorFromSide(side: Side): Color {
  return side === WHITE ? 'white' : 'black';
}

/** Index 0 for White, 1 for Black, for per-side tables. */
export function sideIndex(side: Side): 0 | 1 {
  return side === WHITE ? 0 : 1;
}

/** The code of the piece a pawn becomes. */
export const PROMOTION_CODES: Readonly<Record<Promotion, number>> = {
  queen: QUEEN,
  rook: ROOK,
  bishop: BISHOP,
  knight: KNIGHT,
};

/** Promotion codes in the order of legal moves: queen, rook, bishop, knight. */
export const PROMOTION_ORDER: readonly number[] = PROMOTIONS.map((p) => PROMOTION_CODES[p]);

/** The promotion for a code, or undefined for 0. */
export function promotionFromCode(code: number): Promotion | undefined {
  return PROMOTIONS.find((p) => PROMOTION_CODES[p] === code);
}

/** Castling rights as bits, in the order of the FEN field `KQkq`: bit i is letter i. */
export const WHITE_SHORT = 1;
export const WHITE_LONG = 2;
export const BLACK_SHORT = 4;
export const BLACK_LONG = 8;
export const ALL_CASTLING = WHITE_SHORT | WHITE_LONG | BLACK_SHORT | BLACK_LONG;
const CASTLING_LETTERS = 'KQkq';

/** The rights as in a FEN, without the `-`: some of `KQkq` in that order, or `''`. */
export function castlingText(mask: number): string {
  let out = '';
  for (let i = 0; i < 4; i++) if ((mask & (1 << i)) !== 0) out += CASTLING_LETTERS[i];
  return out;
}

/** The bits for a text that has some of `KQkq`; the caller checks the form. */
export function castlingMask(text: string): number {
  let mask = 0;
  for (let i = 0; i < 4; i++) if (text.includes(CASTLING_LETTERS[i]!)) mask |= 1 << i;
  return mask;
}
