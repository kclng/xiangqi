import { describe, expect, it } from 'vitest';
import { formatFen, formatIccsMove, parseSquare } from '@xiangqi/engine';
import { Controller } from '../src/controller.js';
import { type Action, type Opponent, currentGame, newSession } from '../src/session.js';
import { KEY, type Store, UNREADABLE_KEY, formatSession } from '../src/storage.js';

class FakeStore implements Store {
  readonly items = new Map<string, string>();
  full = false;
  unreadable = false;
  writes = 0;
  getItem(key: string): string | null {
    if (this.unreadable) throw new Error('unreadable');
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.full) throw new Error('full');
    this.writes++;
    this.items.set(key, value);
  }
}

const tap = (tab: Controller, ...squares: string[]): void => {
  for (const name of squares) tab.dispatch({ type: 'tap', square: parseSquare(name) });
};
const moves = (tab: Controller): string =>
  currentGame(tab.view().session).moves.map(formatIccsMove).join(' ');
const notice = (tab: Controller): string | null => tab.view().notice;
const unsaved = (tab: Controller): string | null => tab.view().unsaved;
const BOT: Opponent = { bot: 'easy', color: 'red', seed: 7 };
const NEW: Action = { type: 'new', opponent: null };
/** The moves a page opened now would show. */
const saved = (store: Store): string => moves(new Controller(store));

const never = (): boolean => {
  throw new Error('should not ask');
};
const LINK = '#fen=5k3/9/9/9/9/9/9/9/9/3K4R_b_-_-_7_31';
/** What a later version of the app might save. */
const NEWER = JSON.stringify({ version: 3, game: 'something else' });

describe('one tab', () => {
  it('saves every move at once, and brings the game back', () => {
    const store = new FakeStore();
    const tab = new Controller(store);
    tap(tab, 'h2', 'e2');
    expect(saved(store)).toBe('h2e2');
    tap(tab, 'h9', 'g7');
    tab.dispatch({ type: 'flip' });
    const reopened = new Controller(store);
    expect(moves(reopened)).toBe('h2e2 h9g7');
    expect(reopened.view().session.flipped).toBe(true);
    reopened.dispatch({ type: 'undo' });
    expect(saved(store)).toBe('h2e2');
  });

  it('writes nothing on opening, or on selecting a piece', () => {
    const store = new FakeStore();
    tap(new Controller(store), 'h2');
    expect(store.writes).toBe(0);
  });

  it('tells its listeners about every change', () => {
    const tab = new Controller(null);
    let calls = 0;
    const stop = tab.subscribe(() => calls++);
    tap(tab, 'h2', 'e2');
    expect(calls).toBe(2);
    stop();
    tap(tab, 'h9');
    expect(calls).toBe(2);
  });
});

describe('two tabs', () => {
  const twoTabs = () => {
    const store = new FakeStore();
    const old = new Controller(store);
    tap(old, 'h2', 'e2');
    const other = new Controller(store);
    return { store, old, other };
  };

  it('an old tab that was never told takes the newer game instead of its own move', () => {
    const { store, old, other } = twoTabs();
    tap(old, 'b9'); // selected before the other tab moves
    tap(other, 'h9', 'g7', 'h0', 'g2');
    tap(old, 'c7');
    expect(moves(old)).toBe('h2e2 h9g7 h0g2');
    expect(old.view().session.selected).toBe(null);
    expect(notice(old)).toContain('another tab');
    expect(saved(store)).toBe('h2e2 h9g7 h0g2');
    tap(old, 'b9', 'c7'); // and then play goes on
    expect(notice(old)).toBe(null);
    expect(saved(store)).toBe('h2e2 h9g7 h0g2 b9c7');
  });

  it.each<Action>([{ type: 'undo' }, NEW, { type: 'resign' }])(
    'an old tab cannot overwrite with $type, and says so',
    (action) => {
      const { store, old, other } = twoTabs();
      tap(other, 'h9', 'g7');
      old.dispatch(action);
      expect(saved(store)).toBe('h2e2 h9g7');
      expect(moves(old)).toBe('h2e2 h9g7');
      expect(currentGame(old.view().session).isOver).toBe(false);
      expect(notice(old)).toContain('try again');
    },
  );

  it('an old tab can still turn its board, and takes the newer game', () => {
    const { store, old, other } = twoTabs();
    tap(other, 'h9', 'g7');
    old.dispatch({ type: 'flip' });
    expect(old.view().session.flipped).toBe(true);
    expect(notice(old)).toBe('This game was updated in another tab.');
    expect(moves(old)).toBe('h2e2 h9g7');
    expect(saved(store)).toBe('h2e2 h9g7');
  });

  it("follows into a game against a bot, with the player's side at the bottom", () => {
    const { old, other } = twoTabs();
    other.dispatch({ type: 'new', opponent: BOT });
    old.sync();
    expect(old.view().session).toMatchObject({ opponent: BOT, flipped: true });
    other.dispatch({ type: 'flip' });
    old.sync();
    expect(old.view().session.flipped).toBe(true); // only turned: each tab keeps its way
  });

  it('a tab that has not moved since it loaded does not overwrite either', () => {
    const { store, old, other } = twoTabs();
    tap(old, 'h9', 'g7');
    tap(other, 'b9', 'c7');
    expect(saved(store)).toBe('h2e2 h9g7');
    expect(moves(other)).toBe('h2e2 h9g7');
  });

  it('follows on being told, but keeps its own way round', () => {
    const { old, other } = twoTabs();
    old.dispatch({ type: 'flip' });
    tap(old, 'h9');
    expect(other.sync()).toBe(false); // only turned
    expect(other.view().session.flipped).toBe(false);
    tap(other, 'b9', 'c7');
    expect(old.sync()).toBe(true);
    expect(moves(old)).toBe('h2e2 b9c7');
    expect(old.view().session.flipped).toBe(true);
    expect(old.sync()).toBe(false);
  });

  it('a failed save does not stop it from following', () => {
    const { store, old, other } = twoTabs();
    store.full = true;
    tap(old, 'h9', 'g7');
    expect(unsaved(old)).toContain('Not being saved');
    store.full = false;
    tap(other, 'b9', 'c7');
    tap(old, 'h0', 'g2');
    expect(saved(store)).toBe('h2e2 b9c7');
    expect(moves(old)).toBe('h2e2 b9c7');
  });

  it('never overwrites a game from a newer version, and keeps saying so', () => {
    const { store, old } = twoTabs();
    store.setItem(KEY, NEWER);
    tap(old, 'h9', 'g7');
    expect(unsaved(old)).toContain('Try reloading');
    expect(moves(old)).toBe('h2e2 h9g7'); // play goes on, unsaved
    tap(old, 'h0', 'g2');
    old.sync();
    expect(unsaved(old)).toContain('Try reloading');
    expect(store.getItem(KEY)).toBe(NEWER);
  });

  it('saves again once the unreadable game is gone', () => {
    const { store, old } = twoTabs();
    const before = store.getItem(KEY)!;
    store.setItem(KEY, NEWER);
    tap(old, 'h9', 'g7');
    store.setItem(KEY, before);
    tap(old, 'h0', 'g2');
    expect(saved(store)).toBe('h2e2 h9g7 h0g2');
    expect(unsaved(old)).toBe(null);
  });

  it('starts saving again after the saved game was deleted', () => {
    const { store, old } = twoTabs();
    store.items.clear();
    tap(old, 'h9', 'g7');
    expect(saved(store)).toBe('h2e2 h9g7');
  });
});

describe('links', () => {
  it('leaves other hashes and any notice alone', () => {
    const tab = new Controller(null);
    tab.notify('Hello');
    expect(tab.openLink('#top', never)).toBe(false);
    expect(notice(tab)).toBe('Hello');
  });

  it('drops what was said before about another link', () => {
    const tab = new Controller(new FakeStore());
    tab.openLink('#fen=nonsense', never);
    expect(notice(tab)).toContain('valid position');
    tab.openLink(LINK, never);
    expect(notice(tab)).toBe(null);
  });

  it('saves the opened position', () => {
    const store = new FakeStore();
    expect(new Controller(store).openLink(LINK, never)).toBe(true);
    const game = currentGame(new Controller(store).view().session);
    expect(formatFen(game.position)).toBe('5k3/9/9/9/9/9/9/9/9/3K4R b - - 7 31');
  });

  it('asks about the game another tab started, not the empty board on screen', () => {
    const store = new FakeStore();
    const old = new Controller(store);
    tap(new Controller(store), 'h2', 'e2');
    old.openLink(LINK, () => false);
    expect(saved(store)).toBe('h2e2');
    expect(moves(old)).toBe('h2e2');
    expect(notice(old)).toContain('Kept your game');
  });

  it('asks again if another tab moves while the question is open', () => {
    const store = new FakeStore();
    const tab = new Controller(store);
    tap(tab, 'h2', 'e2');
    const other = new Controller(store);
    const answers = [true, false];
    tab.openLink(LINK, () => {
      if (answers.length === 2) tap(other, 'h9', 'g7');
      return answers.shift()!;
    });
    expect(answers).toEqual([]);
    expect(saved(store)).toBe('h2e2 h9g7');
    expect(moves(tab)).toBe('h2e2 h9g7');
  });
});

describe('links while another tab plays', () => {
  const setUp = () => {
    const store = new FakeStore();
    const tab = new Controller(store);
    tap(tab, 'h2', 'e2');
    return { store, tab, other: new Controller(store) };
  };

  it.each<[string, (other: Controller) => void]>([
    ['starts a new game', (other) => other.dispatch(NEW)],
    ['resigns', (other) => other.dispatch({ type: 'resign' })],
    ['moves', (other) => tap(other, 'h9', 'g7')],
  ])('a declined link stays closed when the other tab %s', (_, change) => {
    const { store, tab, other } = setUp();
    let asked = 0;
    tab.openLink(LINK, () => {
      asked++;
      change(other);
      return false;
    });
    expect(asked).toBe(1);
    expect(store.getItem(KEY)).toBe(formatSession(other.view().session));
    expect(formatSession(tab.view().session)).toBe(formatSession(other.view().session));
    expect(notice(tab)).toMatch(/another tab.*Kept your game/);
  });

  it('opens after a yes if the other tab has left nothing to lose', () => {
    const { store, tab, other } = setUp();
    let asked = 0;
    tab.openLink(LINK, () => {
      asked++;
      other.dispatch(NEW);
      return true;
    });
    expect(asked).toBe(1);
    expect(notice(tab)).toBe(null);
    expect(currentGame(new Controller(store).view().session).position.fullmove).toBe(31);
  });
});

describe('storage that fails for a while', () => {
  it('does not overwrite a game it could not read, and shows it once it can', () => {
    const store = new FakeStore();
    tap(new Controller(store), 'h2', 'e2');
    store.unreadable = true;
    const tab = new Controller(store);
    tap(tab, 'b2', 'e2');
    expect(unsaved(tab)).toContain('Not being saved');
    store.unreadable = false;
    expect(saved(store)).toBe('h2e2');
    tap(tab, 'h9');
    expect(moves(tab)).toBe('h2e2');
    expect(notice(tab)).toContain('try again');
    expect(unsaved(tab)).toBe(null);
    expect(saved(store)).toBe('h2e2');
  });

  it('says that the saved game replaces the one on the board', () => {
    const store = new FakeStore();
    tap(new Controller(store), 'h2', 'e2');
    store.unreadable = true;
    const tab = new Controller(store);
    tap(tab, 'b2', 'e2');
    store.unreadable = false;
    tab.sync();
    expect(moves(tab)).toBe('h2e2');
    expect(notice(tab)).toContain('replaces what was on the board');
  });

  it('says so too when the saved game was in a format it could not read', () => {
    const store = new FakeStore();
    tap(new Controller(store), 'h2', 'e2');
    const text = store.getItem(KEY)!;
    const tab = new Controller(store);
    store.setItem(KEY, NEWER);
    tap(tab, 'h9', 'g7');
    expect(unsaved(tab)).toContain('cannot read the game');
    store.setItem(KEY, text.replace('h2e2', 'b2e2'));
    tab.sync();
    expect(moves(tab)).toBe('b2e2');
    expect(notice(tab)).toMatch(/can be read again.*replaces what was on the board/);
  });

  it('says so too when moves that did not fit in storage give way to another tab', () => {
    const store = new FakeStore();
    const tab = new Controller(store);
    const other = new Controller(store);
    store.full = true;
    tap(tab, 'h2', 'e2');
    store.full = false;
    tap(other, 'b2', 'e2');
    tap(tab, 'h9');
    expect(moves(tab)).toBe('b2e2');
    expect(notice(tab)).toMatch(/another tab.*replaces what was.*try again/);
  });

  it('says at once that saving has stopped, not only at the next move', () => {
    const store = new FakeStore();
    const tab = new Controller(store);
    store.unreadable = true;
    tab.sync();
    expect(unsaved(tab)).toContain('Not being saved');
    store.unreadable = false;
    tab.sync();
    expect(unsaved(tab)).toBe(null);
  });

  it('does not write while it cannot read, even in the middle of a game', () => {
    const { store, tab, other } = (() => {
      const store = new FakeStore();
      const tab = new Controller(store);
      tap(tab, 'h2', 'e2');
      return { store, tab, other: new Controller(store) };
    })();
    tap(other, 'h9', 'g7');
    store.unreadable = true;
    tap(tab, 'b9', 'c7');
    store.unreadable = false;
    expect(saved(store)).toBe('h2e2 h9g7');
    tab.sync();
    expect(moves(tab)).toBe('h2e2 h9g7');
  });

  it('tries again on coming back, not only at the next move', () => {
    const store = new FakeStore();
    const tab = new Controller(store);
    store.full = true;
    tap(tab, 'h2', 'e2');
    tap(tab, 'h9'); // selecting does not hide it
    expect(unsaved(tab)).toContain('Not being saved');
    store.full = false;
    tab.sync();
    expect(unsaved(tab)).toBe(null);
    expect(saved(store)).toBe('h2e2');
  });
});

describe('recovery', () => {
  const good = JSON.parse(formatSession(newSession())) as { record: object };
  it.each([
    ['text that is not JSON', '{"version":1,'],
    ['an empty string', ''],
    ['null', 'null'],
    ['a newer version', NEWER],
    ['no record', JSON.stringify({ version: 1, flipped: false })],
    [
      'an illegal move',
      JSON.stringify({ ...good, record: { ...good.record, moves_iccs: ['a0a9'] } }),
    ],
  ])('sets it aside and starts a new game, given %s', (_, text) => {
    const store = new FakeStore();
    store.setItem(KEY, text);
    const tab = new Controller(store);
    expect(notice(tab)).toContain('could not be read');
    expect(store.getItem(UNREADABLE_KEY)).toBe(text);
    expect(notice(new Controller(store))).toBe(null); // said once
    tap(tab, 'h2', 'e2');
    expect(saved(store)).toBe('h2e2');
  });

  it('does not write over a game saved while it sets the unreadable one aside', () => {
    const store = new FakeStore();
    store.setItem(KEY, '{oops');
    const other = formatSession(newSession());
    const tab = new Controller({
      getItem: (key) => store.getItem(key),
      setItem: (key, value) => {
        store.setItem(key, value);
        if (key === UNREADABLE_KEY) store.setItem(KEY, other);
      },
    });
    expect(notice(tab)).toContain('could not be read');
    expect(store.getItem(KEY)).toBe(other);
  });

  it('says at once if storage fails while it sets the unreadable one aside', () => {
    const store = new FakeStore();
    store.setItem(KEY, '{oops');
    const tab = new Controller({
      getItem: (key) => store.getItem(key),
      setItem: (key, value) => {
        store.setItem(key, value);
        store.unreadable = true;
      },
    });
    expect(unsaved(tab)).toContain('Not being saved');
    store.unreadable = false;
    tab.sync();
    expect(unsaved(tab)).toBe(null);
    expect(saved(store)).toBe('');
  });

  it('keeps every unreadable game it sets aside', () => {
    const store = new FakeStore();
    for (const text of [NEWER, '{oops', NEWER]) {
      store.setItem(KEY, text);
      new Controller(store);
    }
    expect(store.getItem(UNREADABLE_KEY)).toBe(NEWER);
    expect(store.getItem(`${UNREADABLE_KEY}.2`)).toBe('{oops');
    expect(store.items.size).toBe(3);
  });

  it('does not set a game aside over another one that it cannot read just then', () => {
    const store = new FakeStore();
    store.setItem(KEY, '{oops');
    store.setItem(UNREADABLE_KEY, NEWER);
    const getItem = (key: string): string | null => {
      store.unreadable = key !== KEY;
      return store.getItem(key);
    };
    const tab = new Controller({ getItem, setItem: store.setItem.bind(store) });
    expect(unsaved(tab)).toContain('Not being saved');
    expect([...store.items.values()]).toEqual(['{oops', NEWER]);
  });

  it('does not overwrite it when there is no room to set it aside', () => {
    const store = new FakeStore();
    store.setItem(KEY, NEWER);
    store.full = true;
    const tab = new Controller(store);
    expect(notice(tab)).toContain('could not be read');
    expect(unsaved(tab)).toContain('Not being saved');
    store.full = false;
    tap(tab, 'h2', 'e2');
    expect(moves(tab)).toBe('h2e2');
    expect(store.getItem(KEY)).toBe(NEWER);
  });

  it('tells about both the lost game and a broken link', () => {
    const store = new FakeStore();
    store.setItem(KEY, '{oops');
    const tab = new Controller(store);
    tab.openLink('#fen=nonsense', never);
    expect(notice(tab)).toMatch(/could not be read.*valid position/);
  });

  it('plays without storage, and says that the game is not saved', () => {
    const blocked: Store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    for (const store of [null, blocked]) {
      const tab = new Controller(store);
      expect(notice(tab)).toBe(null);
      expect(unsaved(tab)).toContain('Not being saved'); // before anything is lost
      tap(tab, 'h2', 'e2');
      tap(tab, 'h9', 'g7');
      expect(unsaved(tab)).toContain('Not being saved');
      expect(moves(tab)).toBe('h2e2 h9g7');
    }
  });
});
