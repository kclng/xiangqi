/** Links to a position: `#fen=<FEN>`, with `_` for spaces. The position only, not the moves. */

import { GameState, type Position, formatFen, parseFen } from '@xiangqi/engine';
import { type Session, currentGame, newSession } from './session.js';

const PREFIX = '#fen=';

/**
 * Links stop at this move number. No real game gets near it, since 60 moves each
 * without a capture is a draw. The engine stops at 999,999, and a link must not open
 * a game that could run into that.
 */
const MAX_MOVE_NUMBER = 9999;
/** Several times the longest FEN, even fully escaped. Parsing very long text is slow. */
const MAX_LENGTH = 500;

export function positionLink(position: Position, page: string): string {
  const url = new URL(page);
  url.search = '';
  const fields = formatFen(position).split(' ');
  // Never make a link that the app would refuse: past the limit, the number stays there.
  fields[5] = String(Math.min(position.fullmove, MAX_MOVE_NUMBER));
  url.hash = PREFIX + fields.join('_');
  return url.href;
}

export const isPositionLink = (hash: string): boolean => hash.startsWith(PREFIX);

/** The position in a URL's hash; null if the hash is not a position link. Throws if it is broken. */
export function readPositionLink(hash: string): Position | null {
  if (!isPositionLink(hash)) return null;
  if (hash.length > MAX_LENGTH) throw new RangeError('link too long');
  const fen = decodeURIComponent(hash.slice(PREFIX.length)).replace(/[_+]/g, ' ');
  // Strict, so that a link cut short is refused rather than filled in with a guess
  // (contract §3.3), and because saved games must start from such a position (§6).
  const { position } = parseFen(fen);
  if (position.fullmove > MAX_MOVE_NUMBER) throw new RangeError('move number too high');
  return position;
}

export interface Opened {
  readonly session: Session;
  /** Something to tell the player, or null. */
  readonly notice: string | null;
}

/**
 * Open the position in `hash`, if there is one, in place of `session`. Asks first
 * when that would lose a game in progress: one with moves, and not over.
 */
export function openLink(
  hash: string,
  session: Session,
  confirm: (question: string) => boolean,
): Opened {
  let position: Position | null;
  try {
    position = readPositionLink(hash);
  } catch {
    return { session, notice: 'This link does not contain a valid position.' };
  }
  if (!position) return { session, notice: null };
  const game = currentGame(session);
  const inProgress = session.states.length > 1 && !game.isOver;
  if (
    inProgress &&
    !confirm('Open the position from this link? It replaces your game in progress.')
  ) {
    // Also reached without a question, where the browser blocks dialogs.
    return { session, notice: 'Kept your game. The link was not opened.' };
  }
  return { session: newSession(GameState.start(position), session.flipped), notice: null };
}
