/**
 * Internal piece codes. A square holds 0 when empty, +type for Red and -type
 * for Black, so `code * side > 0` means "belongs to side" when side is +1 (Red)
 * or -1 (Black).
 */

import type { Color, Piece, PieceType } from '../pieces.js';

export type Side = 1 | -1;
export const RED: Side = 1;
export const BLACK: Side = -1;

export const GENERAL = 1;
export const ADVISOR = 2;
export const ELEPHANT = 3;
export const HORSE = 4;
export const CHARIOT = 5;
export const CANNON = 6;
export const SOLDIER = 7;

/** FEN letter by piece code + 7: Black (lowercase), empty, Red (uppercase). */
export const PIECE_LETTERS = 'pcrnbak.KABNRCP';

const TYPES: readonly PieceType[] = [
  'general',
  'advisor',
  'elephant',
  'horse',
  'chariot',
  'cannon',
  'soldier',
];

/** Frozen Piece objects, indexed by code + 7. */
const PIECES: readonly (Piece | null)[] = (() => {
  const out: (Piece | null)[] = [];
  for (let code = -7; code <= 7; code++) {
    if (code === 0) {
      out.push(null);
    } else {
      const type = TYPES[Math.abs(code) - 1]!;
      out.push(Object.freeze({ color: code > 0 ? 'red' : 'black', type }));
    }
  }
  return out;
})();

export function pieceFromCode(code: number): Piece | null {
  return PIECES[code + 7] ?? null;
}

export function codeFromPiece(piece: Piece): number {
  const type = TYPES.indexOf(piece.type) + 1;
  if (type === 0) {
    throw new RangeError(`unknown piece type: ${String(piece.type)}`);
  }
  if (piece.color !== 'red' && piece.color !== 'black') {
    throw new RangeError(`unknown piece color: ${String(piece.color)}`);
  }
  return piece.color === 'red' ? type : -type;
}

/** Throws RangeError for anything but the two colors (plain JavaScript callers). */
export function sideFromColor(color: Color): Side {
  if (color === 'red') return RED;
  if (color === 'black') return BLACK;
  throw new RangeError(`invalid color: ${String(color)}`);
}

export function colorFromSide(side: Side): Color {
  return side === RED ? 'red' : 'black';
}

/** Index 0 for Red, 1 for Black, for per-side tables. */
export function sideIndex(side: Side): 0 | 1 {
  return side === RED ? 0 : 1;
}
