/**
 * Links to what is on the board. `#fen=<FEN>`, with `_` for spaces, is only a position. With moves,
 * it is the whole game (see `gameLink`), which can be undone, played on and analyzed.
 */

import {
  GameState,
  INITIAL_FEN,
  type Move,
  type Position,
  formatFen,
  parseFen,
} from '@xiangqi/engine';
import { BOT_IDS } from './bots.js';
import { type Opponent, type Session, currentGame, newSession, sessionOf } from './session.js';
import { sameGame } from './storage.js';

const POSITION = '#fen=';
const GAME = '#game=';
/** Raise when the fields of a game change, and keep reading the older ones: links stay around. */
const VERSION = '1';
const NONE = '-';

/**
 * Links stop at this move number. No real game gets near it, since 60 moves each
 * without a capture is a draw. The engine stops at 999,999, and a link must not open
 * a game that could run into that.
 */
const MAX_MOVE_NUMBER = 9999;
/** Several times the longest FEN, even fully escaped. Parsing very long text is slow. */
const MAX_LENGTH = 500;
/** Real games stay below 300. Longer ones are only shared as a position. */
const MAX_MOVES = 1000;

export interface Link {
  readonly url: string;
  readonly to: 'game' | 'position';
}

/** The link that Share gives. */
export function linkTo(session: Session, page: string): Link {
  const game = currentGame(session);
  const { length } = game.moves;
  // Games of the app have no ply cap, and a link could not say so.
  return (length > 0 || game.reason === 'resignation') && length <= MAX_MOVES && !game.plyCap
    ? { url: gameLink(session, page), to: 'game' }
    : { url: positionLink(game.position, page), to: 'position' };
}

/**
 * `#game=` and then, with a dot in between: the version, the bot, the FEN of the start, the moves,
 * who resigned, and a checksum. `-` is for no bot, the normal start, and nobody. Only what other
 * apps leave alone in a link: no `*`, and no punctuation at the end.
 */
function gameLink(session: Session, page: string): string {
  const { opponent } = session;
  const game = currentGame(session);
  const start = formatFen(game.initialPosition);
  let moves = '';
  let state = GameState.start(game.initialPosition);
  for (const move of game.moves) {
    const index = inOrder(state).findIndex(({ from, to }) => from === move.from && to === move.to);
    moves += index.toString(36).padStart(2, '0');
    state = state.applyMove(move);
  }
  const fields = [
    VERSION,
    opponent ? [opponent.bot, opponent.color, opponent.seed.toString(36)].join('~') : NONE,
    start === INITIAL_FEN ? NONE : start.replaceAll(' ', '_'),
    moves || NONE,
    game.reason === 'resignation' ? (game.result === 'red_win' ? 'black' : 'red') : NONE,
  ].join('.');
  return hashLink(`${GAME}${fields}.${checksum(fields)}`, page);
}

/**
 * The legal moves by their squares. A link has the number of each move in this list, which takes
 * two characters. So the list must not depend on how the engine happens to find the moves.
 */
const inOrder = (game: GameState): Move[] =>
  [...game.legalMoves()].sort((a, b) => a.from - b.from || a.to - b.to);

/** FNV-1a. A link that was cut short or changed could still be a game, but another one. */
function checksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function hashLink(hash: string, page: string): string {
  const url = new URL(page);
  url.search = '';
  url.hash = hash;
  return url.href;
}

export function positionLink(position: Position, page: string): string {
  const fields = formatFen(position).split(' ');
  // Never make a link that the app would refuse: past the limit, the number stays there.
  fields[5] = String(Math.min(position.fullmove, MAX_MOVE_NUMBER));
  return hashLink(POSITION + fields.join('_'), page);
}

const isPositionLink = (hash: string): boolean => hash.startsWith(POSITION);
const isGameLink = (hash: string): boolean => hash.startsWith(GAME);
export const isLink = (hash: string): boolean => isPositionLink(hash) || isGameLink(hash);

/** The position in a URL's hash; null if the hash is not a position link. Throws if it is broken. */
export function readPositionLink(hash: string): Position | null {
  if (!isPositionLink(hash)) return null;
  if (hash.length > MAX_LENGTH) throw new RangeError('link too long');
  return readStart(decodeURIComponent(hash.slice(POSITION.length)).replace(/[_+]/g, ' '));
}

function readStart(fen: string): Position {
  // Strict, so that a link cut short is refused rather than filled in with a guess
  // (contract §3.3), and because saved games must start from such a position (§6).
  const { position } = parseFen(fen);
  if (position.fullmove > MAX_MOVE_NUMBER) throw new RangeError('move number too high');
  return position;
}

/**
 * The game in a URL's hash; null if the hash is not a link to a game. Throws if it is broken. The
 * player gets the side that they had, or `flipped` between two people.
 */
export function readGameLink(hash: string, flipped = false): Session | null {
  if (!isGameLink(hash)) return null;
  // Escaping can make every character three.
  if (hash.length > MAX_LENGTH + 3 * 2 * MAX_MOVES) throw new RangeError('link too long');
  const text = decodeURIComponent(hash.slice(GAME.length)).replace(/[ +]/g, '_');
  const fields = text.split('.');
  const [version, bot, start, moves, resigned, check] = fields;
  if (version !== VERSION) throw new RangeError('unknown version of the link');
  if (fields.length !== 6 || check !== checksum(fields.slice(0, -1).join('.'))) {
    throw new RangeError('part of the link is missing');
  }
  const opponent = bot === NONE ? null : readOpponent(bot!);
  const fen = start === NONE ? INITIAL_FEN : start!.replaceAll('_', ' ');
  let game = GameState.start(readStart(fen));
  const numbers = moves === NONE ? '' : moves!;
  if (!/^(?:[0-9a-z]{2})*$/.test(numbers) || numbers.length > 2 * MAX_MOVES) {
    throw new RangeError('invalid moves');
  }
  for (const number of numbers.match(/../g) ?? []) {
    // `applyMove` refuses to go on after the end.
    const move = game.isOver ? undefined : inOrder(game)[parseInt(number, 36)];
    if (!move) throw new RangeError(`no such move: ${number}`);
    game = game.applyMove(move);
  }
  if (resigned === 'red' || resigned === 'black') game = game.resign(resigned);
  else if (resigned !== NONE) throw new RangeError('invalid end');
  return { ...sessionOf(game, opponent ? opponent.color === 'red' : flipped), opponent };
}

function readOpponent(text: string): Opponent {
  const [id, color, number, ...more] = text.split('~');
  const bot = BOT_IDS.find((known) => known === id);
  const seed = parseInt(number ?? '', 36);
  if (
    !bot ||
    (color !== 'red' && color !== 'black') ||
    !(seed >= 0 && seed <= 0xffff_ffff) ||
    more.length > 0
  ) {
    throw new RangeError('unknown opponent');
  }
  return { bot, color, seed };
}

export interface Opened {
  readonly session: Session;
  /** Something to tell the player, or null. */
  readonly notice: string | null;
}

/**
 * Open the game or position in `hash`, if there is one, in place of `session`. Asks first
 * when that would lose a game in progress: one with moves, and not over.
 */
export function openLink(
  hash: string,
  session: Session,
  confirm: (question: string) => boolean,
): Opened {
  let found: Session | null;
  try {
    const position = readPositionLink(hash);
    found = position
      ? newSession(GameState.start(position), session.flipped)
      : readGameLink(hash, session.flipped);
  } catch {
    return { session, notice: 'This link does not work. Perhaps a part of it is missing.' };
  }
  if (!found || sameGame(found, session)) return { session, notice: null };
  const game = currentGame(session);
  const inProgress = session.states.length > 1 && !game.isOver;
  if (inProgress && !confirm('Open the game from this link? It replaces your game in progress.')) {
    // Also reached without a question, where the browser blocks dialogs.
    return { session, notice: 'Kept your game. The link was not opened.' };
  }
  return { session: found, notice: null };
}
