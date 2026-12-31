import { describe, expect, it } from 'vitest';
import {
  MAX_HALFMOVE,
  Position,
  formatFen,
  initialPosition,
  isCapture,
  parseFen,
  parseIccsMove,
  parseSquare,
  playMove,
} from '../src/index.js';

const play = (p: Position, ...moves: string[]): Position =>
  moves.reduce((q, m) => playMove(q, parseIccsMove(m)), p);

describe('playMove', () => {
  it('updates side, counters and board', () => {
    const p = play(initialPosition(), 'h2e2', 'h9g7');
    expect(formatFen(p)).toBe(
      'rnbakab1r/9/1c4nc1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w - - 2 2',
    );
  });

  it('resets the halfmove counter on a capture only (contract §5.2)', () => {
    // Soldier moves do not reset it; the cannon capture b2b9 does.
    const p = play(initialPosition(), 'e3e4', 'e6e5', 'b2b9');
    expect(p.halfmove).toBe(0);
    expect(play(initialPosition(), 'e3e4', 'e6e5').halfmove).toBe(2);
  });

  it('leaves the original position unchanged', () => {
    const p = initialPosition();
    playMove(p, parseIccsMove('h2e2'));
    expect(formatFen(p)).toBe(formatFen(initialPosition()));
    expect(Object.isFrozen(p)).toBe(true);
  });

  it('throws RangeError for an illegal move', () => {
    expect(() => playMove(initialPosition(), parseIccsMove('e0e2'))).toThrow(RangeError);
    expect(() => playMove(initialPosition(), parseIccsMove('h9g7'))).toThrow(RangeError); // Black's move
  });

  it('throws once the halfmove counter is 120', () => {
    const fen = `rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - ${MAX_HALFMOVE} 61`;
    expect(() => playMove(parseFen(fen).position, parseIccsMove('h2e2'))).toThrow(RangeError);
  });

  it('isCapture', () => {
    expect(isCapture(initialPosition(), parseIccsMove('b2b9'))).toBe(true);
    expect(isCapture(initialPosition(), parseIccsMove('h2e2'))).toBe(false);
  });
});

describe('Position.fromPieces', () => {
  it('builds a position and validates squares and counters', () => {
    const p = Position.fromPieces(
      [
        { square: parseSquare('e0'), piece: { color: 'red', type: 'general' } },
        { square: parseSquare('d9'), piece: { color: 'black', type: 'general' } },
      ],
      'black',
      5,
      9,
    );
    expect(formatFen(p)).toBe('3k5/9/9/9/9/9/9/9/9/4K4 b - - 5 9');
    expect(p.generalSquare('red')).toBe(parseSquare('e0'));
    const g = { color: 'red', type: 'general' } as const;
    expect(() => Position.fromPieces([{ square: 90, piece: g }], 'red')).toThrow(RangeError);
    expect(() =>
      Position.fromPieces(
        [
          { square: 4, piece: g },
          { square: 4, piece: g },
        ],
        'red',
      ),
    ).toThrow(RangeError);
    expect(() => Position.fromPieces([], 'red', 121)).toThrow(RangeError);
    expect(() => Position.fromPieces([], 'red', 0, 0)).toThrow(RangeError);
  });

  it('equals compares board, side and counters', () => {
    expect(initialPosition().equals(initialPosition())).toBe(true);
    expect(initialPosition().equals(play(initialPosition(), 'h2e2'))).toBe(false);
  });
});
