/** Sides and pieces, per docs/contract.md §1. */

export type Color = 'red' | 'black';

export type PieceType =
  'general' | 'advisor' | 'elephant' | 'horse' | 'chariot' | 'cannon' | 'soldier';

export interface Piece {
  readonly color: Color;
  readonly type: PieceType;
}

export function opposite(color: Color): Color {
  return color === 'red' ? 'black' : 'red';
}

/** FEN letter for a piece: uppercase Red, lowercase Black (contract §1). */
export function pieceLetter(piece: Piece): string {
  const letter = TYPE_LETTER[piece.type];
  return piece.color === 'red' ? letter.toUpperCase() : letter;
}

const TYPE_LETTER: Readonly<Record<PieceType, string>> = {
  general: 'k',
  advisor: 'a',
  elephant: 'b',
  horse: 'n',
  chariot: 'r',
  cannon: 'c',
  soldier: 'p',
};
