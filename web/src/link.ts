/** Links to a position: `#fen=<FEN>`, with `_` for spaces. The position only, not the moves. */

import { GameState, type Position, formatFen, parseFen } from '@xiangqi/engine';
import { type Session, currentGame, newSession } from './session.js';

const PREFIX = '#fen=';

/**
 * No real game gets near this: 60 moves each without a capture is a draw. The
 * engine stops at 999,999, and a link must not open a game that runs into that.
 */
const MAX_MOVE_NUMBER = 9999;
/** Several times the longest FEN, even fully escaped. Parsing very long text is slow. */
const MAX_LENGTH = 500;

export function positionLink(position: Position, page: string): string {
  const url = new URL(page);
  url.search = '';
  url.hash = PREFIX + formatFen(position).replaceAll(' ', '_');
  return url.href;
}

/** The position in a URL's hash; null if the hash is not a position link. Throws if it is broken. */
export function readPositionLink(hash: string): Position | null {
  if (!hash.startsWith(PREFIX)) return null;
  if (hash.length > MAX_LENGTH) throw new RangeError('link too long');
  const fen = decodeURIComponent(hash.slice(PREFIX.length)).replace(/[_+]/g, ' ');
  const { position } = parseFen(fen, { mode: 'permissive' });
  // Saved games must start from a position that strict parsing accepts (contract §6).
  parseFen(formatFen(position));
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
 * when that would lose a game in progress.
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
