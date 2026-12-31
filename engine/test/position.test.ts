import { describe, expect, it } from 'vitest';
import {
  MAX_HALFMOVE,
  type Move,
  type Piece,
  Position,
  formatFen,
  initialPosition,
  isCapture,
  isInCheck,
  isLegalMove,
  isSquareAttacked,
  opposite,
  parseFen,
  parseIccsMove,
  parseSquare,
  pieceLetter,
  playMove,
  sortMoves,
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

  it('isCapture: a piece of the side to move landing on an opponent piece', () => {
    expect(isCapture(initialPosition(), parseIccsMove('b2b9'))).toBe(true);
    expect(isCapture(initialPosition(), parseIccsMove('h2e2'))).toBe(false);
    expect(isCapture(initialPosition(), parseIccsMove('a0b0'))).toBe(false); // own piece
    expect(isCapture(initialPosition(), parseIccsMove('e5e9'))).toBe(false); // from empty
    expect(isCapture(initialPosition(), parseIccsMove('b7b0'))).toBe(false); // not Red's piece
  });

  it('throws at fullmove 999,999 after a Black move', () => {
    const fen = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR b - - 0 999999';
    expect(() => playMove(parseFen(fen).position, parseIccsMove('h9g7'))).toThrow(RangeError);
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

  it('accepts only playable positions (contract §3.2), like permissive FEN', () => {
    const at = (sq: string, color: 'red' | 'black', type: Piece['type']) => ({
      square: parseSquare(sq),
      piece: { color, type },
    });
    const generals = [at('e0', 'red', 'general'), at('d9', 'black', 'general')];
    const fails = (extra: ReturnType<typeof at>[], side: 'red' | 'black' = 'red') =>
      expect(() => Position.fromPieces([...generals, ...extra], side)).toThrow(RangeError);
    fails([at('c5', 'red', 'elephant')]); // elephant across the river
    fails([at('e1', 'red', 'elephant')]); // elephant off its points
    fails([at('e2', 'red', 'advisor')]); // advisor off its points
    fails([at('e8', 'black', 'general')]); // two black generals
    fails([at('d8', 'red', 'chariot')]); // Black (not to move) in check
    expect(() => Position.fromPieces([at('e0', 'red', 'general')], 'red')).toThrow(RangeError);
    expect(() =>
      Position.fromPieces([at('e3', 'red', 'general'), at('d9', 'black', 'general')], 'red'),
    ).toThrow(RangeError); // general outside its palace
    expect(() =>
      Position.fromPieces(
        [...generals, { square: 0, piece: { color: 'green' as 'red', type: 'chariot' } }],
        'red',
      ),
    ).toThrow(RangeError); // unknown color
    expect(() => Position.fromPieces(generals, 'blue' as 'red')).toThrow(RangeError);
    // Unrealistic but playable: allowed, as in permissive FEN.
    expect(() =>
      Position.fromPieces(
        [...generals, at('b3', 'red', 'soldier'), at('a1', 'red', 'soldier')],
        'red',
      ),
    ).not.toThrow();
  });

  it('equals compares board, side and counters', () => {
    expect(initialPosition().equals(initialPosition())).toBe(true);
    expect(initialPosition().equals(play(initialPosition(), 'h2e2'))).toBe(false);
  });

  it('sortMoves sorts in place, and rejects invalid moves without reordering', () => {
    const [a, b] = ['h2e2', 'b0c2'].map(parseIccsMove) as [Move, Move];
    const moves = [a, b];
    expect(sortMoves(moves)).toBe(moves);
    expect(moves).toEqual([b, a]);
    for (const bad of [
      { from: 4, to: 4 },
      { from: -1, to: 4 },
      { from: 4, to: 90 },
    ]) {
      const list = [a, b, bad];
      expect(() => sortMoves(list)).toThrow(RangeError);
      expect(list).toEqual([a, b, bad]);
      expect(() => sortMoves([bad])).toThrow(RangeError); // even with nothing to compare
    }
  });

  it('rejects unknown colors instead of reading them as Black', () => {
    const p = initialPosition();
    const green = 'green' as 'red';
    expect(() => isInCheck(p, green)).toThrow(RangeError);
    expect(() => isSquareAttacked(p, 0, green)).toThrow(RangeError);
    expect(() => p.generalSquare(green)).toThrow(RangeError);
    expect(() => opposite(green)).toThrow(RangeError);
    expect(() => pieceLetter({ color: green, type: 'horse' })).toThrow(RangeError);
    expect(() => pieceLetter({ color: 'red', type: 'pawn' as 'soldier' })).toThrow(RangeError);
    expect([opposite('red'), opposite('black')]).toEqual(['black', 'red']);
  });

  it('treats a missing move as an illegal one', () => {
    const none = null as unknown as Move;
    expect(isLegalMove(initialPosition(), none)).toBe(false);
    expect(() => playMove(initialPosition(), none)).toThrow(RangeError);
  });
});
