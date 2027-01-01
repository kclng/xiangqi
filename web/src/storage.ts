/** How the game is kept in the browser. `controller.ts` decides when to read and write. */

import { readGameRecord, toGameRecord } from '@xiangqi/engine';
import { BOT_IDS } from './bots.js';
import { type Opponent, type Session, currentGame, sessionOf } from './session.js';

export const KEY = 'xiangqi.game';
/** Where a saved game that cannot be read is moved, instead of being lost. More get a number. */
export const UNREADABLE_KEY = 'xiangqi.game.unreadable';
/** Raise when the shape below changes, and convert older versions in `parseSession`. */
const VERSION = 2;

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
  const { flipped, opponent } = session;
  return JSON.stringify({ version: VERSION, flipped, opponent, record: record(session) });
}

/** Throws if the text is not a saved game that this version can read. */
export function parseSession(text: string): Session {
  const saved = JSON.parse(text) as Partial<
    Record<'version' | 'flipped' | 'opponent' | 'record', unknown>
  >;
  // Version 1 had no bots.
  if (saved.version !== VERSION && saved.version !== 1) {
    throw new RangeError('unknown version of the saved game');
  }
  const opponent = saved.version === 1 ? null : readOpponent(saved.opponent);
  // The engine checks the record in full by replaying it.
  const game = readGameRecord(saved.record);
  const { provenance } = saved.record as { provenance: Session['provenance'] };
  return { ...sessionOf(game, saved.flipped === true), opponent, provenance };
}

/** Throws if there is no such bot, side or seed. */
export function readOpponent(value: unknown): Opponent | null {
  if (value === null) return null;
  const { bot, color, seed } = value as Record<keyof Opponent, unknown>;
  const known = BOT_IDS.find((id) => id === bot);
  if (!known || (color !== 'red' && color !== 'black')) throw new RangeError('unknown opponent');
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    throw new RangeError('invalid seed');
  }
  return { bot: known, color, seed };
}

export const sameOpponent = (a: Session, b: Session): boolean =>
  a.opponent?.bot === b.opponent?.bot &&
  a.opponent?.color === b.opponent?.color &&
  a.opponent?.seed === b.opponent?.seed;

/** Whether two sessions hold the same game, whichever way the board is turned. */
export function sameGame(a: Session, b: Session): boolean {
  return sameOpponent(a, b) && JSON.stringify(record(a)) === JSON.stringify(record(b));
}
