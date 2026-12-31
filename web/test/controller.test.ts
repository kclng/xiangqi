import { describe, expect, it } from 'vitest';
import { formatFen, formatIccsMove, parseSquare } from '@xiangqi/engine';
import { Controller } from '../src/controller.js';
import { currentGame, newSession } from '../src/session.js';
import { KEY, type Store, UNREADABLE_KEY, formatSession } from '../src/storage.js';

class FakeStore implements Store {
  readonly items = new Map<string, string>();
  full = false;
  writes = 0;
  getItem(key: string): string | null {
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
/** The moves a page opened now would show. */
const saved = (store: Store): string => moves(new Controller(store));

const never = (): boolean => {
  throw new Error('should not ask');
};
const LINK = '#fen=5k3/9/9/9/9/9/9/9/9/3K4R_b_-_-_7_31';
/** What a later version of the app might save. */
const NEWER = JSON.stringify({ version: 2, game: 'something else' });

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

  it.each(['undo', 'new', 'flip'] as const)('an old tab cannot overwrite with %s', (type) => {
    const { store, old, other } = twoTabs();
    tap(other, 'h9', 'g7');
    old.dispatch({ type });
    expect(saved(store)).toBe('h2e2 h9g7');
    expect(moves(old)).toBe('h2e2 h9g7');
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
    expect(notice(old)).toContain('not being saved');
    store.full = false;
    tap(other, 'b9', 'c7');
    tap(old, 'h0', 'g2');
    expect(saved(store)).toBe('h2e2 b9c7');
    expect(moves(old)).toBe('h2e2 b9c7');
  });

  it('never overwrites a game from a newer version, and says so once', () => {
    const { store, old } = twoTabs();
    store.setItem(KEY, NEWER);
    tap(old, 'h9', 'g7');
    expect(notice(old)).toContain('Try reloading');
    expect(moves(old)).toBe('h2e2 h9g7'); // play goes on, unsaved
    tap(old, 'h0', 'g2');
    expect(notice(old)).toBe(null);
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

  it('does not overwrite it when there is no room to set it aside', () => {
    const store = new FakeStore();
    store.setItem(KEY, NEWER);
    store.full = true;
    const tab = new Controller(store);
    expect(notice(tab)).toContain('could not be read');
    expect(notice(tab)).toContain('not being saved');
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

  it('plays without storage, saying once that the game is not saved', () => {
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
      tap(tab, 'h2', 'e2');
      expect(notice(tab)).toContain('not being saved');
      tap(tab, 'h9', 'g7');
      expect(notice(tab)).toBe(null);
      expect(moves(tab)).toBe('h2e2 h9g7');
    }
  });
});
