/** How the game is kept in the browser. `controller.ts` decides when to read and write. */

import { readGameRecord, toGameRecord } from '@xiangqi/engine';
import { type Session, currentGame, sessionOf } from './session.js';

export const KEY = 'xiangqi.game';
/** Where a saved game that cannot be read is moved, instead of being lost. */
export const UNREADABLE_KEY = 'xiangqi.game.unreadable';
/** Raise when the shape below changes, and convert older versions in `parseSession`. */
const VERSION = 1;

/** The part of `localStorage` used here. */
export type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** `localStorage`, or null where the browser blocks it (even reading the property can throw). */
export function browserStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const record = (session: Session) => toGameRecord(currentGame(session), session.provenance);

export function formatSession(session: Session): string {
  return JSON.stringify({ version: VERSION, flipped: session.flipped, record: record(session) });
}

/** Throws if the text is not a saved game that this version can read. */
export function parseSession(text: string): Session {
  const saved = JSON.parse(text) as { version?: unknown; flipped?: unknown; record?: unknown };
  if (saved.version !== VERSION) throw new RangeError('unknown version of the saved game');
  // The engine checks the record in full by replaying it.
  const game = readGameRecord(saved.record);
  const { provenance } = saved.record as { provenance: Session['provenance'] };
  return { ...sessionOf(game, saved.flipped === true), provenance };
}

/** Whether two sessions hold the same game, whichever way the board is turned. */
export function sameGame(a: Session, b: Session): boolean {
  return JSON.stringify(record(a)) === JSON.stringify(record(b));
}
