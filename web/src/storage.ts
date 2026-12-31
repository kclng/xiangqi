/** Keeps the current game in the browser, so closing the page does not lose it. */

import { readGameRecord, toGameRecord } from '@xiangqi/engine';
import { type Session, currentGame, sessionOf } from './session.js';

const KEY = 'xiangqi.game';
/** Where a saved game that cannot be read is moved, instead of being overwritten. */
const UNREADABLE_KEY = 'xiangqi.game.unreadable';
/** Raise when the shape below changes, and convert older versions in `parse`. */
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

/**
 * Save the game and return the text saved, or null if the browser refuses, for
 * example when storage is full. The game then goes on unsaved.
 */
export function saveSession(store: Store | null, session: Session): string | null {
  if (!store) return null;
  const text = JSON.stringify({
    version: VERSION,
    flipped: session.flipped,
    record: toGameRecord(currentGame(session), {}),
  });
  try {
    store.setItem(KEY, text);
    return text;
  } catch {
    return null;
  }
}

/**
 * The saved game, if another tab has changed it since this one saved `lastSaved`.
 * Null if it has not, or if this tab could not save: then its own game is the newer.
 */
export function loadChange(store: Store | null, lastSaved: string | null): Session | null {
  if (lastSaved === null) return null;
  try {
    const text = store?.getItem(KEY) ?? null;
    return text === null || text === lastSaved ? null : parse(text);
  } catch {
    return null;
  }
}

export interface Loaded {
  /** Null when nothing is saved, or what is saved cannot be read. */
  readonly session: Session | null;
  readonly unreadable: boolean;
}

export function loadSession(store: Store | null): Loaded {
  let text: string | null = null;
  try {
    text = store?.getItem(KEY) ?? null;
    if (text === null) return { session: null, unreadable: false };
    return { session: parse(text), unreadable: false };
  } catch {
    // Whatever is wrong with it, the app must still start.
    if (text === null) return { session: null, unreadable: false };
    try {
      store?.setItem(UNREADABLE_KEY, text);
    } catch {
      // No room for the copy.
    }
    return { session: null, unreadable: true };
  }
}

function parse(text: string): Session {
  const saved = JSON.parse(text) as { version?: unknown; flipped?: unknown; record?: unknown };
  if (saved.version !== VERSION) throw new RangeError('unknown version of the saved game');
  // The engine checks the record in full by replaying it.
  return sessionOf(readGameRecord(saved.record), saved.flipped === true);
}
