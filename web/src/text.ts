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
import type { BotView } from './bot-player.js';
import { BOTS } from './bots.js';
import type { Opponent } from './session.js';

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
export function statusText(
  game: GameState,
  opponent: Opponent | null = null,
  botState: BotView['state'] = 'waiting',
): string {
  const { result, reason } = game.status;
  if (result === 'ongoing') {
    if (opponent?.color === game.position.sideToMove) {
      const { name } = BOTS[opponent.bot];
      return botState === 'failed' ? `${name} ran into a problem` : `${name} is thinking…`;
    }
    if (opponent) return game.inCheck ? 'Your move, you are in check' : 'Your move';
    const side = colorName(game.position.sideToMove);
    return game.inCheck ? `${side} to move, in check` : `${side} to move`;
  }
  if (result === 'draw') return `Draw: ${DRAWS[reason] ?? reason}`;
  const winner: Color = result === 'red_win' ? 'red' : 'black';
  const name = (side: Color): string => {
    if (!opponent) return colorName(side);
    return side === opponent.color ? BOTS[opponent.bot].name : 'You';
  };
  const wins = `${name(winner)} ${name(winner) === 'You' ? 'win' : 'wins'}`;
  const loser = name(opposite(winner));
  const has = loser === 'You' ? 'you have' : `${loser} has`;
  const who = loser === 'You' ? 'you' : loser;
  switch (reason) {
    case 'checkmate':
      return `${wins} by checkmate`;
    case 'stalemate':
      return `${wins}: ${has} no legal move`;
    case 'perpetual_check':
      return `${wins}: ${who} gave perpetual check`;
    case 'resignation':
      return `${wins}: ${who} resigned`;
  }
}

/** Who plays what, and how long the bot's last move took. */
export function opponentText({ bot, color }: Opponent, tookMs: number | null): string {
  const text = `${BOTS[bot].name} plays ${colorName(color)}`;
  // Not worth mentioning when it rounds to nothing.
  return tookMs === null || tookMs < 50 ? text : `${text} · ${(tookMs / 1000).toFixed(1)} s`;
}

/** What to do first, shown until there are moves. */
export function hintText(game: GameState, opponent: Opponent | null): string {
  const side = colorName(game.position.sideToMove);
  if (!opponent) return `${side} moves first. Tap a piece, or New game to play a bot.`;
  if (opponent.color === game.position.sideToMove) return `${BOTS[opponent.bot].name} moves first.`;
  return `You play ${side}. Tap a piece to start.`;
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
