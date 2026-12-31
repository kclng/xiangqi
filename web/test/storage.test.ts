import { describe, expect, it } from 'vitest';
import { GameState, formatFen, parseFen, parseSquare } from '@xiangqi/engine';
import { type Session, currentGame, newSession, reduce } from '../src/session.js';
import { type Store, loadChange, loadSession, saveSession } from '../src/storage.js';

const KEY = 'xiangqi.game';
const UNREADABLE_KEY = 'xiangqi.game.unreadable';

class FakeStore implements Store {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

const tap = (session: Session, ...squares: string[]): Session =>
  squares.reduce((s, name) => reduce(s, { type: 'tap', square: parseSquare(name) }), session);
const undo = (session: Session): Session => reduce(session, { type: 'undo' });

/** Every state's position and status: what undo and the rules depend on. */
const history = (session: Session): string[] =>
  session.states.map((game) => `${formatFen(game.position)} ${game.result} ${game.reason}`);

const reload = (session: Session): Session => {
  const store = new FakeStore();
  saveSession(store, session);
  const loaded = loadSession(store);
  expect(loaded.unreadable).toBe(false);
  return loaded.session!;
};

const SHUFFLE = ['b0', 'c2', 'b9', 'c7', 'c2', 'b0', 'c7', 'b9'];

describe('saving and loading', () => {
  const black = parseFen('5k3/9/9/9/9/9/9/9/9/3K4R b - - 7 31').position;
  const mate = parseFen('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90').position;
  const played = tap(newSession(), 'h2', 'e2', 'h9', 'g7');
  it.each<[string, Session]>([
    ['a new game', newSession()],
    ['a game in progress', played],
    ['a flipped board', reduce(played, { type: 'flip' })],
    ['a position with Black to move', tap(newSession(GameState.start(black)), 'f9', 'f8')],
    ['a checkmate', tap(newSession(GameState.start(mate)), 'b7', 'b9')],
    ['a resignation', reduce(played, { type: 'resign', color: 'red' })],
    ['a resignation before any move', reduce(newSession(), { type: 'resign', color: 'red' })],
    ['an agreed draw', newSession(GameState.start().agreeDraw())],
    ['a repetition draw', tap(newSession(), ...SHUFFLE, ...SHUFFLE)],
  ])('brings back %s, and undo', (_, session) => {
    const back = reload(session);
    expect(back.flipped).toBe(session.flipped);
    expect(back.selected).toBe(null);
    expect(currentGame(back).status).toEqual(currentGame(session).status);
    // The agreed draw above was made without its first state, so it has one more.
    expect(history(back).slice(-session.states.length)).toEqual(history(session));
    if (session.states.length > 1) expect(history(undo(back))).toEqual(history(undo(session)));
  });

  it('still counts repetitions from before the reload', () => {
    const back = reload(tap(newSession(), ...SHUFFLE, ...SHUFFLE.slice(0, 6)));
    expect(currentGame(back).isOver).toBe(false);
    expect(currentGame(tap(back, 'c7', 'b9')).reason).toBe('repetition');
  });
});

describe('another tab', () => {
  const played = tap(newSession(), 'h2', 'e2');
  const further = tap(played, 'h9', 'g7');

  it('is noticed when it changed the game, and only then', () => {
    const store = new FakeStore();
    const mine = saveSession(store, played);
    expect(loadChange(store, mine)).toBe(null);
    saveSession(store, further);
    expect(history(loadChange(store, mine)!)).toEqual(history(further));
  });

  it('does not replace a game that could not be saved here, nor with something unreadable', () => {
    const store = new FakeStore();
    const mine = saveSession(store, played);
    saveSession(store, further);
    expect(loadChange(store, null)).toBe(null);
    store.setItem(KEY, '{oops');
    expect(loadChange(store, mine)).toBe(null);
  });
});

describe('recovery', () => {
  const good = (): Record<string, unknown> => {
    const store = new FakeStore();
    saveSession(store, tap(newSession(), 'h2', 'e2'));
    return JSON.parse(store.getItem(KEY)!) as Record<string, unknown>;
  };

  it('finds nothing in an empty store', () => {
    expect(loadSession(new FakeStore())).toEqual({ session: null, unreadable: false });
  });

  it.each([
    ['text that is not JSON', '{"version":1,'],
    ['an empty string', ''],
    ['null', 'null'],
    ['a newer version', JSON.stringify({ ...good(), version: 2 })],
    ['no record', JSON.stringify({ version: 1, flipped: false })],
    [
      'an illegal move',
      JSON.stringify({ ...good(), record: { ...(good().record as object), moves_iccs: ['a0a9'] } }),
    ],
  ])('starts without the saved game, and keeps a copy, given %s', (_, text) => {
    const store = new FakeStore();
    store.setItem(KEY, text);
    expect(loadSession(store)).toEqual({ session: null, unreadable: true });
    expect(store.getItem(UNREADABLE_KEY)).toBe(text);
  });

  it('works without storage, and when storage throws', () => {
    const broken: Store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    for (const store of [null, broken]) {
      expect(loadSession(store)).toEqual({ session: null, unreadable: false });
      expect(saveSession(store, newSession())).toBe(null);
    }
  });
});
