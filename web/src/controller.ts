/**
 * The app's one source of truth: the session on screen, kept in step with the saved
 * game, which all tabs share. No React and no DOM here.
 *
 * The rule that keeps an old tab from overwriting a newer game: look at storage
 * right before every change. If another tab has saved since, take its game and drop
 * the action, which was meant for a board that is out of date.
 */

import { isPositionLink, openLink } from './link.js';
import { type Action, type Session, newSession, reduce } from './session.js';
import {
  KEY,
  type Store,
  UNREADABLE_KEY,
  formatSession,
  parseSession,
  sameGame,
} from './storage.js';

export interface View {
  readonly session: Session;
  /** Something to tell the player, or null. */
  readonly notice: string | null;
}

const UPDATED = 'This game was updated in another tab.';
const UNREADABLE = 'Your saved game could not be read, so this is a new one.';
const NOT_SAVED = 'This game is not being saved: browser storage is full or turned off.';
const LOCKED =
  'This game is not being saved: there is a saved game that this page cannot read. Try reloading.';

export class Controller {
  readonly #store: Store | null;
  readonly #listeners = new Set<() => void>();
  #view: View = { session: newSession(), notice: null };
  /** What storage held when this tab last read or wrote it. */
  #known: string | null;
  /** Storage holds something unreadable that has no copy, so it must not be overwritten. */
  #locked = false;
  /** Why the last save failed, so that the player is told once and not at every move. */
  #problem: string | null = null;

  constructor(store: Store | null) {
    this.#store = store;
    this.#known = this.#read();
    if (this.#known === null) return;
    try {
      this.#view = { session: parseSession(this.#known), notice: null };
    } catch {
      // Whatever is wrong with it, the app must still start.
      if (!this.#write(UNREADABLE_KEY, this.#known)) {
        this.#known = null;
        this.#locked = true;
      }
      this.#view = {
        session: this.#view.session,
        notice: join(UNREADABLE, this.#save(this.#view.session)),
      };
    }
  }

  // Arrow functions, as React's useSyncExternalStore takes them unbound.
  readonly view = (): View => this.#view;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  dispatch(action: Action): void {
    if (this.sync()) return;
    const { session } = this.#view;
    const next = reduce(session, action);
    const changed = next.states !== session.states || next.flipped !== session.flipped;
    this.#show(next, changed ? this.#save(next) : null);
  }

  /** Open a position link. Returns false, changing nothing, if `hash` is not one. */
  openLink(hash: string, confirm: (question: string) => boolean): boolean {
    if (!isPositionLink(hash)) return false;
    const before = this.#view.notice;
    this.sync();
    let opened = openLink(hash, this.#view.session, confirm);
    // The game can change in another tab while the question is open. Then ask again.
    while (this.sync()) opened = openLink(hash, this.#view.session, confirm);
    const changed = opened.session !== this.#view.session;
    const problem = changed ? this.#save(opened.session) : null;
    this.#show(opened.session, join(before, opened.notice, problem));
    return true;
  }

  /**
   * Take over the saved game if another tab has changed it, and say whether that
   * happened. Which way the board is turned stays as it is in this tab.
   */
  sync(): boolean {
    const text = this.#read();
    this.#locked = false;
    if (text === this.#known) return false;
    const { session } = this.#view;
    let saved: Session | null = null;
    try {
      if (text !== null) saved = parseSession(text);
    } catch {
      // Perhaps from a newer version of the app, open in another tab.
      this.#locked = true;
      return false;
    }
    this.#known = text;
    if (!saved || sameGame(saved, session)) return false;
    this.#show({ ...saved, flipped: session.flipped }, UPDATED);
    return true;
  }

  notify(notice: string | null): void {
    this.#show(this.#view.session, notice);
  }

  #show(session: Session, notice: string | null): void {
    this.#view = { session, notice };
    for (const listener of this.#listeners) listener();
  }

  /** Save, right after a sync. Returns what to tell the player if that newly fails. */
  #save(session: Session): string | null {
    const text = formatSession(session);
    let problem: string | null = null;
    if (this.#locked) problem = LOCKED;
    else if (this.#write(KEY, text)) this.#known = text;
    else problem = NOT_SAVED;
    const isNew = problem !== this.#problem;
    this.#problem = problem;
    return isNew ? problem : null;
  }

  #read(): string | null {
    try {
      return this.#store?.getItem(KEY) ?? null;
    } catch {
      return null;
    }
  }

  #write(key: string, text: string): boolean {
    if (!this.#store) return false;
    try {
      this.#store.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  }
}

const join = (...notices: (string | null)[]): string | null =>
  notices.filter((notice) => notice !== null).join(' ') || null;
