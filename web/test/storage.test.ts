import { describe, expect, it } from 'vitest';
import { GameState, formatFen, parseFen, parseSquare } from '@xiangqi/engine';
import { type Session, currentGame, newSession, reduce } from '../src/session.js';
import { formatSession, parseSession, sameGame } from '../src/storage.js';

const tap = (session: Session, ...squares: string[]): Session =>
  squares.reduce((s, name) => reduce(s, { type: 'tap', square: parseSquare(name) }), session);
const undo = (session: Session): Session => reduce(session, { type: 'undo' });
const reload = (session: Session): Session => parseSession(formatSession(session));

/** Every state's position and status: what undo and the rules depend on. */
const history = (session: Session): string[] =>
  session.states.map((game) => `${formatFen(game.position)} ${game.result} ${game.reason}`);

const SHUFFLE = ['b0', 'c2', 'b9', 'c7', 'c2', 'b0', 'c7', 'b9'];
const played = tap(newSession(), 'h2', 'e2', 'h9', 'g7');

describe('the saved form of a session', () => {
  const black = parseFen('5k3/9/9/9/9/9/9/9/9/3K4R b - - 7 31').position;
  const mate = parseFen('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90').position;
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

  it('keeps the provenance through moves and undo, but not into a new game', () => {
    const provenance = { black: 'bot-1' };
    const back = reload(undo(tap(reload({ ...played, provenance }), 'h0', 'g2')));
    expect(back.provenance).toEqual(provenance);
    expect(reduce(back, { type: 'new' }).provenance).toEqual({});
  });
});

describe('sameGame', () => {
  it('compares the moves and the result, not the way the board is turned', () => {
    expect(sameGame(played, reduce(played, { type: 'flip' }))).toBe(true);
    expect(sameGame(played, undo(played))).toBe(false);
    expect(sameGame(played, reduce(played, { type: 'resign', color: 'red' }))).toBe(false);
  });
});
