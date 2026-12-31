/** Words and glyphs shown to the player. */

import {
  type Color,
  type GameReason,
  type GameState,
  type Piece,
  type PieceType,
  type Square,
  formatIccsMove,
  opposite,
  squareName,
} from '@xiangqi/engine';

/** Simplified Chinese piece characters: [Red, Black]. */
const GLYPHS: Readonly<Record<PieceType, readonly [string, string]>> = {
  general: ['帅', '将'],
  advisor: ['仕', '士'],
  elephant: ['相', '象'],
  horse: ['马', '马'],
  chariot: ['车', '车'],
  cannon: ['炮', '炮'],
  soldier: ['兵', '卒'],
};

export const glyph = (piece: Piece): string => GLYPHS[piece.type][piece.color === 'red' ? 0 : 1];

export const colorName = (color: Color): string => (color === 'red' ? 'Red' : 'Black');

export const pieceName = (piece: Piece): string => `${colorName(piece.color)} ${piece.type}`;

const DRAWS: Partial<Record<GameReason, string>> = {
  repetition: 'the position came up three times',
  no_capture: '60 moves each without a capture',
  ply_cap: 'the move limit was reached',
  agreement: 'both sides agreed',
};

/** One line on the state of the game, for the status bar. */
export function statusText(game: GameState): string {
  const { result, reason } = game.status;
  if (result === 'ongoing') {
    const side = colorName(game.position.sideToMove);
    return game.inCheck ? `${side} to move, in check` : `${side} to move`;
  }
  if (result === 'draw') return `Draw: ${DRAWS[reason] ?? reason}`;
  const winner: Color = result === 'red_win' ? 'red' : 'black';
  const loser = colorName(opposite(winner));
  switch (reason) {
    case 'checkmate':
      return `${colorName(winner)} wins by checkmate`;
    case 'stalemate':
      return `${colorName(winner)} wins: ${loser} has no legal move`;
    case 'perpetual_check':
      return `${colorName(winner)} wins: ${loser} gave perpetual check`;
    case 'resignation':
      return `${colorName(winner)} wins: ${loser} resigned`;
  }
}

/** What a tap selected, for screen readers. Empty when nothing is selected. */
export function selectionText(
  game: GameState,
  selected: Square | null,
  targets: readonly Square[],
): string {
  if (selected === null) return '';
  const piece = game.position.pieceAt(selected);
  if (!piece) return '';
  const count = targets.length === 1 ? '1 legal move' : `${targets.length} legal moves`;
  // With the square, so that going to another piece of the same kind is read out too.
  return `${pieceName(piece)} on ${squareName(selected)} selected, ${count}`;
}

/**
 * The moves in ICCS notation, in rows of Red's move then Black's, numbered from
 * `first`. A game that starts with Black to move leaves Red's first cell null.
 */
export function moveRows(game: GameState): { first: number; rows: (string | null)[][] } {
  const start = game.initialPosition;
  const cells: (string | null)[] = game.moves.map(formatIccsMove);
  if (cells.length > 0 && start.sideToMove === 'black') cells.unshift(null);
  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 2) rows.push(cells.slice(i, i + 2));
  return { first: start.fullmove, rows };
}
