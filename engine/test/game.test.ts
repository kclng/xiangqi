import { describe, expect, it } from 'vitest';
import type { Move } from '../src/index.js';
import {
  GameState,
  INITIAL_FEN,
  colorSwapMove,
  colorSwapPosition,
  formatFen,
  formatIccsMove,
  initialPosition,
  legalMoves,
  mirrorMove,
  mirrorPosition,
  parseFen,
  parseIccsMove,
  positionKey,
} from '../src/index.js';
import { type GameFixture, loadFixture } from './fixtures.js';
import { adjudicate } from './reference.js';

const { cases } = loadFixture<GameFixture>('game', 'xiangqi-fixtures/game');

const at = (fen: string, plyCap: number | null = null): GameState =>
  GameState.start(parseFen(fen).position, { plyCap });
const play = (game: GameState, ...moves: string[]): GameState =>
  moves.reduce((g, m) => g.applyMove(parseIccsMove(m)), game);
const SHUFFLE = ['b0c2', 'b9c7', 'c2b0', 'c7b9'];

describe('game fixtures', () => {
  it.each(cases)('$id', (c) => {
    const { position, normalizations } = parseFen(c.initial_fen, { mode: c.fen_mode ?? 'strict' });
    expect(normalizations).toEqual([]);
    expect(c.fens).toHaveLength(c.moves_iccs.length);

    let game = GameState.start(position, { plyCap: c.ply_cap });
    c.moves_iccs.forEach((move, i) => {
      expect([game.result, game.reason], `before ply ${i + 1}`).toEqual(['ongoing', null]);
      game = play(game, move);
      expect(formatFen(game.position), `after ply ${i + 1}`).toBe(c.fens[i]);
    });
    expect({
      result: game.result,
      reason: game.reason,
      in_check: game.inCheck,
      occurrences: game.occurrences,
    }).toEqual({
      result: c.result,
      reason: c.reason,
      in_check: c.in_check,
      occurrences: c.occurrences,
    });
    expect(game.moves.map(formatIccsMove)).toEqual(c.moves_iccs);
    expect(game.legalMoves()).toEqual(game.isOver ? [] : legalMoves(game.position));
  });

  it.each(cases)('$id: the reference adjudicator agrees', (c) => {
    const statuses = adjudicate(c.initial_fen, c.moves_iccs, c.ply_cap);
    expect(statuses.pop()).toBe(`${c.result} ${String(c.reason)}`);
    expect(statuses.every((s) => s === 'ongoing null')).toBe(true);
  });

  // Contract §2.4: a transformed game reaches the same result and reason, with
  // Red and Black exchanged by a color swap.
  it.each(cases)('$id: transformed', (c) => {
    const { position } = parseFen(c.initial_fen, { mode: 'permissive' });
    const moves = c.moves_iccs.map(parseIccsMove);
    const run = (start: typeof position, map: (m: Move) => Move): GameState =>
      moves.reduce((g, m) => g.applyMove(map(m)), GameState.start(start, { plyCap: c.ply_cap }));
    const swapped: Record<string, string> = { red_win: 'black_win', black_win: 'red_win' };

    const mirrored = run(mirrorPosition(position), mirrorMove);
    expect([mirrored.result, mirrored.reason]).toEqual([c.result, c.reason]);
    expect(mirrored.occurrences).toBe(c.occurrences);

    const colorSwapped = run(colorSwapPosition(position), colorSwapMove);
    expect(colorSwapped.result).toBe(swapped[c.result] ?? c.result);
    expect(colorSwapped.reason).toBe(c.reason);
    expect(colorSwapped.occurrences).toBe(c.occurrences);
    expect(colorSwapped.inCheck).toBe(c.in_check);
  });
});

describe('reference adjudicator', () => {
  it('refuses to judge past the end of a game', () => {
    const moves = [...SHUFFLE, ...SHUFFLE, 'h2e2'];
    expect(() => adjudicate(INITIAL_FEN, moves, null)).toThrow(/move 9 follows the end/);
  });
});

describe('GameState', () => {
  it('starts from the initial position with no cap', () => {
    const game = GameState.start();
    expect(formatFen(game.position)).toBe(INITIAL_FEN);
    expect(game.ruleset).toBe('house-v1');
    expect(game.plyCap).toBeNull();
    expect(game.moves).toEqual([]);
    expect(game.legalMoves()).toHaveLength(44);
  });

  it('is immutable: applyMove leaves the game it was called on alone', () => {
    const start = GameState.start();
    const a = play(start, 'h2e2');
    const b = play(start, 'b0c2');
    play(a, 'h9g7');
    expect(start.moves).toEqual([]);
    expect(formatFen(start.position)).toBe(INITIAL_FEN);
    expect(a.moves.map(formatIccsMove)).toEqual(['h2e2']);
    expect(b.moves.map(formatIccsMove)).toEqual(['b0c2']);
    a.moves.pop(); // a copy
    expect(a.moves).toHaveLength(1);
    expect(formatFen(a.initialPosition)).toBe(INITIAL_FEN);
  });

  it('branches from one game keep separate histories', () => {
    const twice = play(GameState.start(), ...SHUFFLE);
    expect(twice.occurrences).toBe(2);
    const drawn = play(twice, ...SHUFFLE);
    const other = play(twice, 'h0g2', 'h9g7', 'g2h0', 'g7h9');
    expect([drawn.reason, other.reason]).toEqual(['repetition', 'repetition']);
    expect(twice.isOver).toBe(false);
  });

  it('refuses illegal and malformed moves', () => {
    const game = GameState.start();
    expect(() => play(game, 'a0a5')).toThrow(RangeError);
    expect(() => play(game, 'a9a8')).toThrow(RangeError);
    expect(() => game.applyMove({ from: 4, to: 4 })).toThrow(RangeError);
    // Out-of-range squares must not alias a packed legal move.
    expect(() => game.applyMove({ from: 0, to: 90 })).toThrow(RangeError);
    expect(() => game.applyMove({ from: 128, to: 9 })).toThrow(RangeError);
    expect(() => game.applyMove({ from: 0.5, to: 9 })).toThrow(RangeError);
    for (const nothing of [null, undefined]) {
      expect(() => game.applyMove(nothing as unknown as Move)).toThrow(RangeError);
    }
  });

  it('refuses every action once the game is over', () => {
    const over = [
      play(GameState.start(), ...SHUFFLE, ...SHUFFLE),
      GameState.start().resign('red'),
      GameState.start().agreeDraw(),
      at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 120 90'),
    ];
    for (const game of over) {
      expect(game.isOver).toBe(true);
      expect(game.legalMoves()).toEqual([]);
      expect(legalMoves(game.position).length).toBeGreaterThan(0); // still board-legal
      expect(() => game.applyMove(legalMoves(game.position)[0]!)).toThrow(/game is over/);
      expect(() => game.resign('black')).toThrow(/game is over/);
      expect(() => game.agreeDraw()).toThrow(/game is over/);
    }
  });

  it('resignation: the other side wins, whoever is to move', () => {
    const game = play(GameState.start(), 'h2e2');
    expect(game.resign('red').status).toEqual({ result: 'black_win', reason: 'resignation' });
    expect(game.resign('black').status).toEqual({ result: 'red_win', reason: 'resignation' });
    expect(game.isOver).toBe(false);
    expect(() => game.resign('green' as 'red')).toThrow(RangeError);
  });

  it('agreement is a draw', () => {
    const drawn = play(GameState.start(), 'h2e2').agreeDraw();
    expect(drawn.status).toEqual({ result: 'draw', reason: 'agreement' });
    expect(drawn.moves).toHaveLength(1);
  });

  it('rejects invalid ply caps', () => {
    for (const plyCap of [0, -1, 1.5, NaN, Infinity, 2 ** 53, '300' as unknown as number]) {
      expect(() => GameState.start(initialPosition(), { plyCap })).toThrow(RangeError);
    }
    expect(GameState.start(initialPosition(), {}).plyCap).toBeNull();
  });

  it('refuses a Black move that would take the fullmove number past 999,999', () => {
    const game = at('5k3/9/9/9/9/9/9/9/9/3K4R b - - 0 999999');
    expect(game.isOver).toBe(false);
    expect(() => play(game, 'f9f8')).toThrow(/fullmove/);
    const red = play(at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 999999'), 'i0i1');
    expect(red.position.fullmove).toBe(999_999);
  });
});

describe('positionKey', () => {
  it('is the board and side of the canonical FEN, without counters', () => {
    expect(positionKey(initialPosition())).toBe(INITIAL_FEN.split(' ').slice(0, 2).join(' '));
    const later = parseFen(INITIAL_FEN.replace('0 1', '50 80')).position;
    expect(positionKey(later)).toBe(positionKey(initialPosition()));
    expect(later.equals(initialPosition())).toBe(false);
    const black = parseFen(INITIAL_FEN.replace(' w ', ' b ')).position;
    expect(positionKey(black)).not.toBe(positionKey(initialPosition()));
  });
});
