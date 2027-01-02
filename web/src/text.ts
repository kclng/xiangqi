/** Words and glyphs shown to the player. */

import {
  type Color,
  type GameReason,
  type GameState,
  type Move,
  type Piece,
  type PieceType,
  type Square,
  WIN_SCORE,
  formatIccsMove,
  isForced,
  opposite,
  squareName,
} from '@xiangqi/engine';
import type { Ply } from './analysis.js';
import type { BotView } from './bot-player.js';
import { BOTS, type BotId } from './bots.js';
import type { Opponent } from './session.js';
import type { Placed, Reason, Sight, Tip } from './tips.js';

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

/**
 * What to say when a bot is not simply thinking, to show next to the board. A network has to be
 * downloaded first.
 */
export function botText(bot: BotId, state: BotView['state']): string | null {
  const { name } = BOTS[bot];
  // Usually only the first time, but the browser decides how long it keeps the files.
  if (state === 'loading') return `Downloading ${name}, about 5 MB.`;
  if (state === 'offline') return `${name} could not be downloaded. Are you online?`;
  return state === 'failed' ? `${name} ran into a problem` : null;
}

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
      return botText(opponent.bot, botState) ?? `${name} is thinking…`;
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

/** What to call a side: the bot's name and "user", or the color between two people. */
export function playerName(side: Color, opponent: Opponent | null): string {
  if (!opponent) return colorName(side);
  return side === opponent.color ? BOTS[opponent.bot].name : 'user';
}

const CHINESE_ENDS: Record<GameReason, string> = {
  checkmate: '被将死',
  stalemate: '被困毙',
  perpetual_check: '长将判负',
  resignation: '认输',
  repetition: '局面重复三次',
  no_capture: '双方六十回合无吃子',
  ply_cap: '达到步数上限',
  agreement: '双方同意',
};

interface Action {
  readonly piece: Piece | null;
  readonly english: string;
  readonly chinese: string;
}

/**
 * What just happened, in English and in Chinese: how the game ended, or else `lastMove`,
 * from `lastMoveText`. Null if nothing has happened yet.
 */
export function actionText(
  game: GameState,
  lastMove: Action | null,
  opponent: Opponent | null,
): Action | null {
  const { result, reason } = game.status;
  if (!reason) return lastMove;
  const [winner, loser] = result === 'red_win' ? ['红', '黑'] : ['黑', '红'];
  const end = CHINESE_ENDS[reason];
  const chinese = result === 'draw' ? `和棋：${end}` : `${loser}方${end}，${winner}方胜`;
  return { piece: null, english: statusText(game, opponent), chinese };
}

/**
 * The last move, also if it ended the game. `before` is the state before it. Null if there is
 * none, or if the game ended otherwise.
 */
export function lastMoveText(game: GameState, before: GameState | undefined): Action | null {
  const move = game.moves.at(-1);
  const piece = move && game.position.pieceAt(move.to);
  const { reason } = game.status;
  if (!piece || !before || reason === 'resignation' || reason === 'agreement') return null;
  const taken = before.position.pieceAt(move.to);
  const way = `${squareName(move.from)} → ${squareName(move.to)}`;
  const english = `${pieceName(piece)} ${way}${taken ? ` takes ${taken.type}` : ''}`;
  const chinese = `${piece.color === 'red' ? '红' : '黑'}${glyph(piece)} ${way}${taken ? ` 吃${glyph(taken)}` : ''}`;
  return {
    piece,
    english: game.inCheck ? `${english}, check` : english,
    chinese: game.inCheck ? `${chinese}，将军` : chinese,
  };
}

/** The last move in the box. The color is left out, since the piece is shown next to it. */
export const withoutColor = (english: string): string =>
  english.replace(/^(?:Red|Black) (.)/, (_, first: string) => first.toUpperCase());

/** A hint of learning mode: first an idea, then the reason, then which piece. */
export function tipText(tip: Tip, step: number): readonly [string, string] {
  const { move, piece, reason, hurried } = tip;
  const [idea, why] = reasonText(reason, piece);
  const more = 'Tap Hint again for more.';
  if (step <= 1) return [idea, hurried ? `Time ran out. ${more}` : more];
  return [idea, step === 2 ? why : `Look at your ${piece.type} on ${squareName(move.from)}.`];
}

/** The suggested move, with the reason, unless it has to be taken with caution. */
export function suggestionText({ move, piece, reason, hurried }: Tip): readonly [string, string] {
  const way = `${squareName(move.from)} → ${squareName(move.to)}`;
  const why = hurried ? 'Time ran out: it may not be the best.' : reasonText(reason, piece)[1];
  return [`Try your ${piece.type}: ${way}`, why];
}

function reasonText(reason: Reason, mover: Piece): readonly [string, string] {
  const on = ({ piece, square }: Placed): string => `${piece.type} on ${squareName(square)}`;
  const them = colorName(opposite(mover.color));
  switch (reason.kind) {
    case 'only':
      return ['There is only one legal move.', 'So there is nothing to choose.'];
    case 'win':
      return [
        'You can force a win.',
        reason.check ? 'Start with a check.' : 'It starts without a check.',
      ];
    case 'lost':
      return [`${them} can force a win.`, 'This holds out the longest.'];
    case 'escape':
      return [
        'You are in check.',
        {
          general: 'Move your general to safety.',
          capture: 'You can take a piece and stop the check.',
          other: 'You can stop the check with another piece.',
        }[reason.how],
      ];
    case 'threat':
      return ["Stop the opponent's threat.", `The ${on(reason.by)} threatens to win at once.`];
    case 'draw':
      return ['Look for a draw.', 'One move ends the game in a draw.'];
    case 'tempo':
      return ['Look for a check.', `Take the ${on(reason.target)} with check.`];
    case 'hanging':
      return ['Look for a hanging piece.', `The ${on(reason.target)} is not protected.`];
    case 'trade':
      return ['Look for a good trade.', `The ${on(reason.target)} is worth more than it costs.`];
    case 'even':
      return ['Look for an even trade.', `You can trade for the ${on(reason.target)}.`];
    case 'sacrifice':
      return ['Look for a bold capture.', `Take the ${on(reason.target)}, even at a cost.`];
    case 'protect':
      return [
        'Protect your own pieces.',
        `Your ${on(reason.piece)} is attacked by a ${reason.by.piece.type}.`,
      ];
    case 'check':
      return ['Look for a check.', `Moving your ${mover.type} gives one.`];
    case 'attack':
      return [
        'Put some pressure on.',
        mover.type === 'cannon'
          ? `A cannon can aim at the ${on(reason.target)}.`
          : `You can attack the ${on(reason.target)}.`,
      ];
    case 'develop':
      return ['Develop your pieces.', `A ${mover.type} is still where it started.`];
    case 'soldier':
      return [
        'Think about your soldiers.',
        {
          forward: 'One can step forward.',
          across: 'Across the river, one can also go sideways.',
          sideways: 'One can step sideways.',
        }[reason.way],
      ];
    case 'guard':
      return ['Look around your general.', `Your ${mover.type} has a good move.`];
    case 'improve':
      return ['Find a better place for a piece.', `Your ${mover.type} has a good move.`];
  }
}

/** What learning mode shows on the board when a cannon or a horse is selected. */
export function sightText(sight: Sight): readonly [string, string] {
  if (sight.kind === 'cannon') {
    const some = sight.lines.length > 0;
    return ['A cannon jumps a screen to take.', some ? 'The screen is circled.' : 'None now.'];
  }
  const some = sight.legs.some(({ blocked }) => blocked);
  return ['A neighbor can block a horse.', some ? '✕ marks where.' : 'None does now.'];
}

/** What a side is doing, next to its name. `statusText` says the same in a sentence. */
export function playerText(
  game: GameState,
  side: Color,
  opponent: Opponent | null,
  bot: BotView,
): string {
  const { result } = game;
  const isBot = side === opponent?.color;
  // Not worth mentioning when it rounds to nothing.
  const { tookMs } = bot;
  const time = isBot && tookMs !== null && tookMs >= 50 ? `${(tookMs / 1000).toFixed(1)} s` : '';
  if (result !== 'ongoing') {
    if (result === 'draw') return 'draw';
    const won = (result === 'red_win') === (side === 'red');
    return [won ? 'won' : 'lost', time].filter(Boolean).join(' · ');
  }
  if (side !== game.position.sideToMove) return time;
  // Short, to leave room for the captured pieces. The bar is lit up as well.
  if (isBot)
    return (
      { failed: 'stopped', offline: 'stopped', loading: 'downloading…' }[bot.state as string] ??
      'thinking…'
    );
  if (game.inCheck) return 'in check';
  return opponent ? 'your move' : 'to move';
}

/** For screen readers. */
export function capturedText(pieces: readonly Piece[]): string {
  const counts = new Map<PieceType, number>();
  for (const { type } of pieces) counts.set(type, (counts.get(type) ?? 0) + 1);
  const parts = [...counts].map(([type, n]) => (n === 1 ? `1 ${type}` : `${n} ${type}s`));
  return `Captured: ${parts.join(', ')}`;
}

/** What to do first, shown until there are moves. */
export function hintText(game: GameState, opponent: Opponent | null): string {
  const side = colorName(game.position.sideToMove);
  if (!opponent) return 'Tap a piece, or New game to play a bot.';
  if (opponent.color === game.position.sideToMove) return `${BOTS[opponent.bot].name} moves first.`;
  return `You play ${side}. Tap a piece to start.`;
}

/** Which move of the game led to `positions[at]`, or the one that could have been played. */
export function moveText(
  positions: readonly GameState[],
  at: number,
  instead: Move | null = null,
): string {
  if (at === 0) return 'Start of the game';
  const { sideToMove, fullmove } = positions[at - 1]!.position;
  const move = formatIccsMove(instead ?? positions[at]!.moves.at(-1)!);
  const text = `${fullmove}. ${colorName(sideToMove)} ${move}`;
  return instead ? `${text} instead` : text;
}

const soldiers = (score: number): string => {
  const count = (Math.abs(score) / 100).toFixed(1);
  return `${count} ${count === '1.0' ? 'soldier' : 'soldiers'}`;
};

/** Who is ahead. `lead` is Red's, in hundredths of a soldier, or a forced result. */
export function leadText(lead: number): string {
  const side = colorName(lead > 0 ? 'red' : 'black');
  if (Math.abs(lead) === WIN_SCORE) return `${side} has won`;
  if (isForced(lead)) {
    // Counts only the winner's own moves.
    const moves = Math.ceil((WIN_SCORE - Math.abs(lead)) / 2);
    return `${side} can force a win in ${moves} ${moves === 1 ? 'move' : 'moves'}`;
  }
  // Less than half a soldier says little.
  return Math.abs(lead) < 50 ? 'About even' : `${side} is ahead by ${soldiers(lead)}`;
}

/** In tenths, and never rounded up to where the next rating starts. */
const roundLoss = (loss: number): number => Math.floor(loss / 10) * 10;

/** What a poor move cost. Follows `leadText`, which has said who can force a win. */
export function mistakeText({ loss, mistake }: Ply): string {
  if (!mistake) return '';
  const { better, missedWin, allowedWin, lost } = mistake;
  let what = `This cost about ${soldiers(roundLoss(loss ?? 0))}`;
  if (allowedWin) what = lost ? 'This move lost the game' : 'This move allowed it';
  if (missedWin)
    what = allowedWin ? `${what}, and missed a forced win` : 'This missed a forced win';
  return `${what}. Better: ${formatIccsMove(better)}`;
}

/** What a move gave away, short enough for a badge on the board. */
export function lossText({ loss, mistake }: Ply): string {
  if (mistake?.missedWin || mistake?.allowedWin) return '??';
  const given = roundLoss(loss ?? 0) / 100;
  if (given === 0) return '0';
  return `−${given < 10 ? given.toFixed(1) : Math.floor(given)}`;
}

/** What a tap selected, for screen readers. Empty when nothing is selected. */
export function selectionText(
  game: GameState,
  selected: Square | null,
  targets: readonly Square[],
  peek = false,
): string {
  if (selected === null) return '';
  const piece = game.position.pieceAt(selected);
  if (!piece) return '';
  const count = targets.length === 1 ? '1 legal move' : `${targets.length} legal moves`;
  if (peek)
    return `${pieceName(piece)} on ${squareName(selected)}: ${count}, not yours to play now`;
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

/** In tens, as the last digit is never certain, or in hundreds if it is `rough`. */
export function ratingText({ rating, rough }: { rating: number; rough?: boolean }): string {
  const step = rough ? 100 : 10;
  return (rough ? '≈' : '') + String(Math.round(rating / step) * step).replace('-', '−');
}
