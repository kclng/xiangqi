import { describe, expect, it } from 'vitest';
import {
  type Move,
  capturedBy,
  compareMoves,
  formatFen,
  formatUciMove,
  initialPosition,
  isInCheck,
  isLegalMove,
  isSquareAttacked,
  legalMoves,
  parseFen,
  parseSquare,
  parseUciMove,
  playMove,
  sortMoves,
} from '../src/index.js';
import { type MovegenFixture, loadCases } from './fixtures.js';

const { cases } = loadCases<MovegenFixture>('movegen', 'chess-fixtures/movegen');
const at = (fen: string) => parseFen(fen).position;
const uci = (moves: readonly Move[]): string[] => moves.map(formatUciMove);
const play = (fen: string, ...moves: string[]): string =>
  formatFen(moves.reduce((p, m) => playMove(p, parseUciMove(m)), at(fen)));

describe('legal moves (test/cases/movegen.json)', () => {
  for (const c of cases) {
    it(`${c.id}: ${c.note}`, () => {
      const position = at(c.fen);
      expect(uci(legalMoves(position))).toEqual(c.legal_moves);
      expect(isInCheck(position)).toBe(c.in_check);
    });
  }
});

describe('the order of legal moves', () => {
  it('goes by the from square as text, file first, and not by its number', () => {
    const moves = uci(legalMoves(initialPosition()));
    // b1 is square 1 and a2 square 8, but a2 comes first.
    expect(moves.slice(0, 4)).toEqual(['a2a3', 'a2a4', 'b1a3', 'b1c3']);
    expect(moves).toEqual([...moves].sort());
  });

  it('puts promotions in the order queen, rook, bishop, knight', () => {
    const moves = uci(legalMoves(at('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1')));
    expect(moves.slice(0, 8)).toEqual([
      ...['a7a8q', 'a7a8r', 'a7a8b', 'a7a8n'],
      ...['a7b8q', 'a7b8r', 'a7b8b', 'a7b8n'],
    ]);
  });

  it('sorts any list into that order, and refuses a broken move', () => {
    const moves = ['a7a8n', 'a7a8q', 'b1c3', 'a2a3'].map(parseUciMove);
    expect(uci(sortMoves(moves))).toEqual(['a2a3', 'a7a8q', 'a7a8n', 'b1c3']);
    expect(compareMoves(parseUciMove('h1h2'), parseUciMove('a8a7'))).toBeGreaterThan(0);
    expect(() => sortMoves([{ from: 0, to: 0 }])).toThrow(RangeError);
    expect(() => sortMoves([{ from: 0, to: 64 }])).toThrow(RangeError);
  });
});

describe('moves for the side that is not to move', () => {
  it('have no en passant and no castling, and never take the king', () => {
    // White to move could take en passant; Black could castle if it were its turn.
    const position = at('r3k2r/8/8/3pP3/8/8/8/4K2R w Kkq d6 0 2');
    expect(uci(legalMoves(position))).toContain('e5d6');
    const black = uci(legalMoves(position, 'black'));
    expect(black).not.toContain('e8g8');
    expect(black).not.toContain('e8c8');
    const white = uci(legalMoves(at('4k3/8/8/8/8/8/8/R3K2R b K - 0 1'), 'white'));
    expect(white).not.toContain('e1g1');
    expect(uci(legalMoves(at('4k3/8/8/8/8/8/8/4RK2 b - - 0 1'), 'white'))).not.toContain('e1e8');
  });
});

describe('playing a move', () => {
  it('castles with the rook, and loses the rights of the king that moved', () => {
    expect(play('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1')).toBe(
      'r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1',
    );
    expect(play('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', 'e8c8')).toBe(
      '2kr3r/8/8/8/8/8/8/R3K2R w KQ - 1 2',
    );
  });

  it('loses the right to castle on a side whose rook moved or was taken', () => {
    expect(play('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'a1a8')).toBe(
      'R3k2r/8/8/8/8/8/8/4K2R b Kk - 0 1',
    );
    expect(play('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'h1h2', 'h8h7')).toBe(
      'r3k3/7r/8/8/8/8/7R/R3K3 w Qq - 2 2',
    );
  });

  it('takes en passant, and names the square only where a capture is legal', () => {
    // The three cases of the plan, each after d7d5.
    expect(play('4k3/3p4/8/K3P2r/8/8/8/8 b - - 0 1', 'd7d5')).toBe(
      '4k3/8/8/K2pP2r/8/8/8/8 w - - 0 2',
    );
    expect(play('4k3/3p4/8/4P3/4K3/8/8/8 b - - 0 1', 'd7d5')).toBe(
      '4k3/8/8/3pP3/4K3/8/8/8 w - d6 0 2',
    );
    expect(play('2r4k/3p4/8/2P1P3/8/8/8/2K5 b - - 0 1', 'd7d5')).toBe(
      '2r4k/8/8/2PpP3/8/8/8/2K5 w - d6 0 2',
    );
    expect(play('4k3/3p4/8/4P3/4K3/8/8/8 b - - 0 1', 'd7d5', 'e5d6')).toBe(
      '4k3/8/3P4/8/4K3/8/8/8 b - - 0 2',
    );
    const position = at('2r4k/8/8/2PpP3/8/8/8/2K5 w - d6 0 2');
    expect(position.enPassant).toBe(parseSquare('d6'));
    expect(isLegalMove(position, parseUciMove('c5d6'))).toBe(false);
    expect(capturedBy(position, parseUciMove('e5d6'))).toEqual({ color: 'black', type: 'pawn' });
  });

  it('promotes to the piece chosen, and refuses a promotion without a piece', () => {
    expect(play('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7b8n')).toBe(
      '1N2k3/8/8/8/8/8/8/4K3 b - - 0 1',
    );
    const position = at('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    expect(() => playMove(position, { from: parseSquare('a7'), to: parseSquare('a8') })).toThrow(
      RangeError,
    );
    const bogus = { from: parseSquare('e1'), to: parseSquare('e2'), promotion: 'queen' } as const;
    expect(isLegalMove(position, bogus)).toBe(false);
    expect(isLegalMove(position, { ...bogus, promotion: 'king' as 'queen' })).toBe(false);
  });

  it('restarts the counter after a pawn move or a capture, and counts moves after Black', () => {
    expect(play('4k3/8/8/8/8/8/4P3/R3K3 w - - 7 10', 'a1a2')).toBe(
      '4k3/8/8/8/8/8/R3P3/4K3 b - - 8 10',
    );
    expect(play('4k3/8/8/8/8/8/4P3/R3K3 w - - 7 10', 'e2e3', 'e8d8')).toBe(
      '3k4/8/8/8/8/4P3/8/R3K3 w - - 1 11',
    );
  });

  it('refuses every move at a counter of 100, and a Black move at move 999,999', () => {
    const drawn = at('4k3/8/8/8/8/8/8/R3K3 w - - 100 80');
    expect(legalMoves(drawn).length).toBeGreaterThan(0);
    expect(() => playMove(drawn, parseUciMove('a1a2'))).toThrow(RangeError);
    const late = at('4k3/8/8/8/8/8/8/R3K3 b - - 0 999999');
    expect(() => playMove(late, parseUciMove('e8d8'))).toThrow(RangeError);
  });

  it('refuses an illegal or broken move, and keeps the position as it was', () => {
    const position = initialPosition();
    expect(() => playMove(position, parseUciMove('e2e5'))).toThrow(RangeError);
    expect(() => playMove(position, { from: 12, to: 12 })).toThrow(RangeError);
    expect(() => playMove(position, null as unknown as Move)).toThrow(RangeError);
    expect(formatFen(position)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  });
});

describe('attacks and check', () => {
  it('counts pawns by their captures, and pieces up to the first one in the way', () => {
    const position = at('4k3/8/8/3p4/8/8/8/R3K3 w - - 0 1');
    expect(isSquareAttacked(position, parseSquare('c4'), 'black')).toBe(true);
    expect(isSquareAttacked(position, parseSquare('d4'), 'black')).toBe(false);
    expect(isSquareAttacked(position, parseSquare('a8'), 'white')).toBe(true);
    expect(isSquareAttacked(position, parseSquare('e1'), 'white')).toBe(true);
    expect(isSquareAttacked(position, parseSquare('f1'), 'white')).toBe(true);
    expect(isInCheck(at('4k3/8/8/8/8/8/8/R3K2q w - - 0 1'))).toBe(true);
  });

  it('tells what a move takes, and nothing for a quiet move', () => {
    const position = at('4k3/8/8/8/8/8/8/R3K2q w - - 0 1');
    expect(capturedBy(position, parseUciMove('e1f1'))).toBeNull();
    expect(capturedBy(position, parseUciMove('a1a8'))).toBeNull();
    expect(capturedBy(at('4k3/8/8/8/8/8/8/R3K1q1 w - - 0 1'), parseUciMove('e1f1'))).toBeNull();
    expect(capturedBy(at('4k3/8/8/8/8/8/8/R2qK3 w - - 0 1'), parseUciMove('a1d1'))).toEqual({
      color: 'black',
      type: 'queen',
    });
  });
});
