/** Sides and pieces, per docs/chess-contract.md §1. */

import { PIECE_LETTERS, codeFromPiece, colorFromSide, sideFromColor } from './internal/codes.js';
import type { Side } from './internal/codes.js';

export type Color = 'white' | 'black';

export type PieceType = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';

export interface Piece {
  readonly color: Color;
  readonly type: PieceType;
}

/** The other side. Throws RangeError for an unknown color. */
export function opposite(color: Color): Color {
  return colorFromSide(-sideFromColor(color) as Side);
}

/**
 * FEN letter for a piece: uppercase White, lowercase Black. Throws RangeError for an unknown
 * color or type.
 */
export function pieceLetter(piece: Piece): string {
  return PIECE_LETTERS[codeFromPiece(piece) + 6]!;
}
