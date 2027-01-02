import { describe, expect, it } from 'vitest';
import {
  formatUciMove,
  initialPosition,
  legalMoves,
  parseFen,
  perft,
  perftDivide,
} from '../src/index.js';
import { perftCases } from './fixtures.js';

const cases = perftCases();

describe('perft against published counts (test/cases/perft.json)', () => {
  for (const c of cases) {
    for (const [depth, expected] of Object.entries(c.depths)) {
      it(
        `${c.id} depth ${depth} = ${expected.toLocaleString('en-US')}`,
        { timeout: 60_000 },
        () => {
          expect(perft(parseFen(c.fen).position, Number(depth))).toBe(expected);
        },
      );
    }
  }
});

describe('perft helpers', () => {
  it('counts one node at depth 0', () => {
    expect(perft(initialPosition(), 0)).toBe(1);
  });

  it('splits by first move into parts that add up, in the order of legal moves', () => {
    const split = perftDivide(initialPosition(), 2);
    expect(split.size).toBe(20);
    expect([...split.values()].reduce((a, b) => a + b, 0)).toBe(400);
    expect([...split.keys()]).toEqual(legalMoves(initialPosition()).map(formatUciMove));
  });

  it('puts promotions in the order queen, rook, bishop, knight, not by their letters', () => {
    const position = parseFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1').position;
    expect([...perftDivide(position, 1).keys()].slice(0, 4)).toEqual([
      'a7a8q',
      'a7a8r',
      'a7a8b',
      'a7a8n',
    ]);
  });

  it('refuses bad depths', () => {
    expect(() => perft(initialPosition(), -1)).toThrow(RangeError);
    expect(() => perft(initialPosition(), 1.5)).toThrow(RangeError);
    expect(() => perftDivide(initialPosition(), 0)).toThrow(RangeError);
  });
});
