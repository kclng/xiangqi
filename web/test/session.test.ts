import { describe, expect, it } from 'vitest';
import { GameState, formatIccsMove, parseFen, parseIccsMove, parseSquare } from '@xiangqi/engine';
import {
  type Opponent,
  type Session,
  botToMove,
  currentGame,
  newSession,
  reduce,
  targets,
  undoTo,
} from '../src/session.js';

const tap = (session: Session, ...squares: string[]): Session =>
  squares.reduce((s, name) => reduce(s, { type: 'tap', square: parseSquare(name) }), session);
const moves = (session: Session): string[] => currentGame(session).moves.map(formatIccsMove);
const selected = (session: Session, name: string | null): void =>
  expect(session.selected).toBe(name === null ? null : parseSquare(name));

describe('tapping', () => {
  it('selects a piece, then plays the move', () => {
    const picked = tap(newSession(), 'h2');
    selected(picked, 'h2');
    expect(targets(picked)).toContain(parseSquare('e2'));
    const played = tap(picked, 'e2');
    expect(moves(played)).toEqual(['h2e2']);
    selected(played, null);
  });

  it('changes the selection to another own piece, and clears it on a second tap', () => {
    selected(tap(newSession(), 'h2', 'b0'), 'b0');
    selected(tap(newSession(), 'h2', 'h2'), null);
  });

  it('clears the selection on an illegal destination, without playing', () => {
    const session = tap(newSession(), 'h2', 'i5');
    selected(session, null);
    expect(moves(session)).toEqual([]);
  });

  it("ignores empty squares and the other side's pieces", () => {
    selected(tap(newSession(), 'e5'), null);
    selected(tap(newSession(), 'h7'), null);
    selected(tap(newSession(), 'h2', 'e2', 'b2'), null); // Black to move
  });

  it('captures', () => {
    const session = tap(newSession(), 'h2', 'h9'); // cannon over the h7 cannon
    expect(moves(session)).toEqual(['h2h9']);
  });

  it('does nothing once the game is over', () => {
    const mated = GameState.start(
      parseFen('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90').position,
    ).applyMove(parseIccsMove('b7b9'));
    const session = newSession(mated);
    expect(tap(session, 'e9')).toBe(session);
    expect(targets(session)).toEqual([]);
  });
});

describe('controls', () => {
  it('undo takes back one move, and stops at the start', () => {
    const two = tap(newSession(), 'h2', 'e2', 'h9', 'g7');
    const one = reduce(two, { type: 'undo' });
    expect(moves(one)).toEqual(['h2e2']);
    const none = reduce(one, { type: 'undo' });
    expect(moves(none)).toEqual([]);
    expect(reduce(none, { type: 'undo' })).toBe(none);
  });

  it('undo clears the selection', () => {
    selected(reduce(tap(newSession(), 'h2', 'e2', 'h9'), { type: 'undo' }), null);
  });

  it('undo takes back a resignation, then a move', () => {
    const played = tap(newSession(), 'h2', 'e2');
    const resigned = reduce(played, { type: 'resign' });
    expect(currentGame(resigned).status).toEqual({ result: 'red_win', reason: 'resignation' });
    expect(reduce(resigned, { type: 'resign' })).toBe(resigned);
    const back = reduce(resigned, { type: 'undo' });
    expect(currentGame(back).isOver).toBe(false);
    expect(moves(back)).toEqual(['h2e2']);
  });

  it('undo takes back a mating move, and play goes on', () => {
    const start = GameState.start(parseFen('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90').position);
    const mated = tap(newSession(start), 'b7', 'b9');
    expect(currentGame(mated).reason).toBe('checkmate');
    const back = reduce(mated, { type: 'undo' });
    expect(currentGame(back).isOver).toBe(false);
    expect(moves(tap(back, 'b7', 'b8'))).toEqual(['b7b8']);
  });

  it('undo forgets the undone occurrence, so repetition is counted correctly', () => {
    const shuffle = ['b0', 'c2', 'b9', 'c7', 'c2', 'b0', 'c7', 'b9'];
    const drawn = tap(newSession(), ...shuffle, ...shuffle);
    expect(currentGame(drawn).reason).toBe('repetition');
    const back = reduce(drawn, { type: 'undo' });
    expect(currentGame(back).isOver).toBe(false);
    expect(currentGame(tap(back, 'c7', 'b9')).reason).toBe('repetition');
  });

  it('flip keeps the game and the selection; a new game keeps the flip', () => {
    const flipped = reduce(tap(newSession(), 'h2', 'e2', 'h9'), { type: 'flip' });
    expect(flipped.flipped).toBe(true);
    selected(flipped, 'h9');
    const fresh = reduce(flipped, { type: 'new', opponent: null });
    expect(fresh.flipped).toBe(true);
    selected(fresh, null);
    expect(moves(fresh)).toEqual([]);
  });
});

describe('against a bot', () => {
  const against = (color: Opponent['color']): Session =>
    reduce(newSession(), { type: 'new', opponent: { bot: 'easy', color, seed: 1 } });
  const reply = (session: Session, move: string): Session => {
    const to = currentGame(session);
    return reduce(session, { type: 'reply', to, next: to.applyMove(parseIccsMove(move)) });
  };
  const undo = (session: Session): Session => reduce(session, { type: 'undo' });
  const round = reply(tap(against('black'), 'h2', 'e2'), 'h9g7');

  it("puts the player's side at the bottom", () => {
    expect(against('black').flipped).toBe(false);
    expect(against('red').flipped).toBe(true);
  });

  it('ignores taps while the bot is to move', () => {
    const waiting = tap(against('black'), 'h2', 'e2');
    expect(botToMove(waiting)).toBe(true);
    expect(tap(waiting, 'h9', 'g7')).toBe(waiting);
    expect(botToMove(round)).toBe(false);
  });

  it('drops an answer to an earlier state', () => {
    const waiting = tap(against('black'), 'h2', 'e2');
    const to = currentGame(waiting);
    const next = to.applyMove(parseIccsMove('h9g7'));
    const other = tap(undo(waiting), 'b2', 'e2');
    expect(reduce(other, { type: 'reply', to, next })).toBe(other);
  });

  it('undo takes back a full round', () => {
    const two = reply(tap(round, 'h0', 'g2'), 'b9c7');
    expect(moves(undo(two))).toEqual(['h2e2', 'h9g7']);
    expect(moves(undo(undo(two)))).toEqual([]);
    expect(undoTo(undo(undo(two)))).toBe(null);
  });

  it("undo takes back only the player's move while the bot is to move", () => {
    expect(moves(undo(tap(round, 'h0', 'g2')))).toEqual(['h2e2', 'h9g7']);
  });

  it("undo stops at the player's first turn when the bot started", () => {
    const first = reply(against('red'), 'h2e2');
    expect(undoTo(first)).toBe(null);
    expect(undo(first)).toBe(first);
    expect(undoTo(against('red'))).toBe(null);
    expect(moves(undo(tap(first, 'h9', 'g7')))).toEqual(['h2e2']);
  });

  it('it is always the player who resigns, and undo takes that back', () => {
    const own = reduce(round, { type: 'resign' });
    expect(currentGame(own).result).toBe('black_win');
    expect(undo(own).states).toEqual(round.states);
    // While the bot is to move, back to the player's last turn.
    const waiting = reduce(tap(round, 'h0', 'g2'), { type: 'resign' });
    expect(currentGame(waiting).result).toBe('black_win');
    expect(botToMove(waiting)).toBe(false);
    expect(moves(undo(waiting))).toEqual(['h2e2', 'h9g7']);
    // Before the bot's first move, there is no such turn.
    const early = undo(reduce(against('red'), { type: 'resign' }));
    expect(botToMove(early)).toBe(true);
  });

  it("undo takes back a mate, the player's or the bot's", () => {
    const from = (fen: string, color: Opponent['color']): Session => ({
      ...newSession(GameState.start(parseFen(fen).position)),
      opponent: { bot: 'easy', color, seed: 1 },
    });
    const won = tap(from('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90', 'black'), 'b7', 'b9');
    expect(currentGame(won).reason).toBe('checkmate');
    expect(undoTo(won)).toBe(1);
    const lost = reply(
      tap(from('4k4/R8/1R7/9/9/9/p8/9/9/3K5 b - - 0 90', 'red'), 'a3', 'a2'),
      'b7b9',
    );
    expect(currentGame(lost).reason).toBe('checkmate');
    expect(moves(undo(lost))).toEqual([]);
  });
});
