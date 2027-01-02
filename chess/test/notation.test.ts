import { describe, expect, it } from 'vitest';
import { initialPosition, moveName, parseFen, parseUciMove, playMove } from '../src/index.js';

/** The names of moves played from `fen`, each from the position before it. */
function names(fen: string, moves: string): string[] {
  let position = parseFen(fen).position;
  return moves.split(' ').map((text) => {
    const move = parseUciMove(text);
    const name = moveName(position, move);
    position = playMove(position, move);
    return name;
  });
}

describe('names of moves', () => {
  // The table of docs/chess-plan.md, PR 2.
  it.each([
    ['4k3/8/8/8/1b6/2N5/8/4K1N1 w - - 0 1', 'g1e2', 'Ne2'],
    ['4k3/8/8/8/8/5N2/3n4/1N2K3 w - - 0 1', 'b1d2', 'Nbxd2'],
    ['7k/8/8/R7/8/8/8/R3K3 w - - 0 1', 'a1a3', 'R1a3'],
    ['1k6/8/8/8/4Q2Q/K7/8/7Q w - - 0 1', 'h4e1', 'Qh4e1'],
    ['3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1', 'e7d8q', 'exd8=Q+'],
    ['6k1/4Pppp/8/8/8/8/8/4K3 w - - 0 1', 'e7e8q', 'e8=Q#'],
    ['3k4/8/8/8/8/8/8/R3K3 w Q - 0 1', 'e1c1', 'O-O-O+'],
    ['4k3/3p4/8/4P3/4K3/8/8/8 b - - 0 1', 'd7d5 e5d6', 'd5+ exd6'],
  ])('%s: %s is %s', (fen, moves, expected) => {
    expect(names(fen, moves).join(' ')).toBe(expected);
  });

  it('give pawns no letter, and a pawn that takes its file', () => {
    expect(
      names('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4 d7d5 e4d5'),
    ).toEqual(['e4', 'd5', 'exd5']);
  });

  it('name each promotion, and short castling', () => {
    expect(names('4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8n')).toEqual(['a8=N']);
    expect(names('1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7b8b')).toEqual(['axb8=B']);
    expect(names('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'e1g1')).toEqual(['O-O']);
    expect(names('r3k3/8/8/8/8/8/8/4K3 b q - 0 1', 'e8c8')).toEqual(['O-O-O']);
  });

  it('tell pieces apart by file first, then rank, and pawns never', () => {
    // Two knights that can both go to d2: the file is enough.
    expect(names('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1', 'b1d2')).toEqual(['Nbd2']);
    // Rooks on one file: the rank.
    expect(names('4k3/8/8/R7/8/8/8/R3K3 w - - 0 1', 'a5a3')).toEqual(['R5a3']);
    // Two pawns that can take on d5 differ by their file anyway.
    expect(names('4k3/8/8/3p4/2P1P3/8/8/4K3 w - - 0 1', 'c4d5')).toEqual(['cxd5']);
    // A king and a queen can both go to e2, but they are not of one kind.
    expect(names('7k/8/8/8/8/8/8/3QK3 w - - 0 1', 'd1e2')).toEqual(['Qe2']);
  });

  it('put nothing after a move that draws, such as stalemate', () => {
    expect(names('k7/2K5/8/8/8/8/8/1Q6 w - - 0 1', 'b1b6')).toEqual(['Qb6']);
    expect(names('k7/2K5/8/8/8/8/8/1Q6 w - - 0 1', 'b1a1')).toEqual(['Qa1#']);
  });

  it('refuse a move that is not legal', () => {
    expect(() => moveName(initialPosition(), parseUciMove('e2e5'))).toThrow(RangeError);
    expect(() =>
      moveName(parseFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1').position, parseUciMove('a7a8')),
    ).toThrow(RangeError);
  });
});
