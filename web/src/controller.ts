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
  sameOpponent,
} from './storage.js';

export interface View {
  readonly session: Session;
  /** Something to tell the player, or null. Goes away with the next action. */
  readonly notice: string | null;
  /** Why the game is not or cannot be saved, or null. Stays until a save works. */
  readonly unsaved: string | null;
}

const UPDATED = 'This game was updated in another tab.';
const REPLACED = 'It replaces what was on the board.';
const LOOK = 'Look at the board, then try again.';
const FOUND = `Your saved game can be read again, so here it is. ${REPLACED}`;
const UNREADABLE = 'Your saved game could not be read, so this is a new one.';
const NOT_SAVED = 'Not being saved: browser storage is full or turned off.';
const LOCKED = 'Not being saved: this page cannot read the game saved before. Try reloading.';

export class Controller {
  readonly #store: Store | null;
  readonly #listeners = new Set<() => void>();
  #view: View = { session: newSession(), notice: null, unsaved: null };
  /** What storage held when this tab last read or wrote it; undefined if it never could. */
  #known: string | null | undefined;
  /**
   * Why storage must not be written now, or null: it could not be read, or it holds
   * something unreadable that has no copy. Either may be a game this tab never saw.
   */
  #blocked: string | null = null;

  constructor(store: Store | null) {
    this.#store = store;
    this.#known = this.#read();
    if (this.#known === undefined) {
      this.#blocked = NOT_SAVED;
      this.#view = { ...this.#view, unsaved: NOT_SAVED };
    }
    if (typeof this.#known !== 'string') return;
    try {
      this.#view = { ...this.#view, session: parseSession(this.#known) };
    } catch {
      // Whatever is wrong with it, the app must still start.
      if (!this.#setAside(this.#known)) {
        this.#blocked = LOCKED;
        this.#known = null; // so that every sync looks at it again
      }
      // Only over what was read. If another tab has just saved, the next sync finds it.
      const now = this.#read();
      if (now === undefined) this.#blocked = NOT_SAVED;
      const save = this.#blocked !== null || now === this.#known;
      this.#show(this.#view.session, UNREADABLE, save);
    }
  }

  // Arrow functions, as React's useSyncExternalStore takes them unbound.
  readonly view = (): View => this.#view;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  dispatch(action: Action): void {
    const updated = this.sync();
    // Turning the board is safe on any game. Everything else was meant for the old one.
    if (updated && action.type !== 'flip') {
      if (action.type !== 'reply') this.notify(join(this.#view.notice, LOOK));
      return;
    }
    const { session, notice } = this.#view;
    const next = reduce(session, action);
    const changed =
      next.states !== session.states ||
      next.flipped !== session.flipped ||
      next.opponent !== session.opponent;
    // Only the player's own actions dismiss a notice.
    this.#show(next, updated || action.type === 'reply' ? notice : null, changed);
  }

  /** Open a position link. Returns false, changing nothing, if `hash` is not one. */
  openLink(hash: string, confirm: (question: string) => boolean): boolean {
    if (!isPositionLink(hash)) return false;
    // Said at the start, just before the link in the address bar is opened.
    const before = this.#view.notice === UNREADABLE ? UNREADABLE : null;
    let updated = this.sync() ? this.#view.notice : null;
    for (;;) {
      const { session } = this.#view;
      const opened = openLink(hash, session, confirm);
      const accepted = opened.session !== session;
      // The game can change in another tab while the question is open. A no stays a no,
      // but a yes was about the old game, so ask again.
      if (this.sync()) {
        updated = this.#view.notice;
        if (accepted) continue;
      }
      if (accepted) this.#show(opened.session, join(before, opened.notice), true);
      else this.notify(join(before, updated, opened.notice));
      return true;
    }
  }

  /**
   * Take over the saved game if another tab has changed it, and say whether that
   * happened. Which way the board is turned stays as it is in this tab, except for a
   * game against another bot. If the last save failed, try again.
   */
  sync(): boolean {
    const text = this.#read();
    this.#blocked = text === undefined ? NOT_SAVED : null;
    if (text !== undefined && text !== this.#known) {
      const { session, unsaved } = this.#view;
      let saved: Session | null = null;
      try {
        if (text !== null) saved = parseSession(text);
      } catch {
        // Perhaps from a newer version of the app, open in another tab.
        this.#blocked = LOCKED;
      }
      if (!this.#blocked) {
        const found = this.#known === undefined || unsaved === LOCKED;
        this.#known = text;
        if (saved && !sameGame(saved, session)) {
          const flipped = sameOpponent(saved, session) ? session.flipped : saved.flipped;
          this.#set({
            session: { ...saved, flipped },
            // Moves that could not be saved are lost now, so say so.
            notice: found ? FOUND : join(UPDATED, unsaved && REPLACED),
            unsaved: null,
          });
          return true;
        }
      }
    }
    // Saves nothing while blocked, but says so.
    if (this.#view.unsaved || this.#blocked) {
      this.#show(this.#view.session, this.#view.notice, true);
    }
    return false;
  }

  notify(notice: string | null): void {
    this.#show(this.#view.session, notice);
  }

  /** `save` only right after a sync. */
  #show(session: Session, notice: string | null, save = false): void {
    const unsaved = save ? this.#save(session) : this.#view.unsaved;
    this.#set({ session, notice, unsaved });
  }

  #set(view: View): void {
    const old = this.#view;
    if (
      view.session === old.session &&
      view.notice === old.notice &&
      view.unsaved === old.unsaved
    ) {
      return;
    }
    this.#view = view;
    for (const listener of this.#listeners) listener();
  }

  /** Returns why the game could not be saved, or null. */
  #save(session: Session): string | null {
    if (this.#blocked) return this.#blocked;
    const text = formatSession(session);
    if (!this.#write(KEY, text)) return NOT_SAVED;
    this.#known = text;
    return null;
  }

  /** Keep an unreadable game under a key of its own, next to any earlier ones. */
  #setAside(text: string): boolean {
    for (let n = 1; ; n++) {
      const key = n === 1 ? UNREADABLE_KEY : `${UNREADABLE_KEY}.${n}`;
      const held = this.#read(key);
      if (held === undefined) return false; // it may hold another one
      if (held === null || held === text) return this.#write(key, text);
    }
  }

  /** The saved text, null if there is none, or undefined if storage cannot be read. */
  #read(key = KEY): string | null | undefined {
    try {
      return this.#store?.getItem(key);
    } catch {
      return undefined;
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
  [...new Set(notices)].filter((notice) => notice !== null).join(' ') || null;
