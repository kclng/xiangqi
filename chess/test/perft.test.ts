import { describe, expect, it } from 'vitest';
import { initialPosition, parseFen, perft, perftDivide } from '../src/index.js';
import { type PerftFixture, loadCases } from './fixtures.js';

const { cases } = loadCases<PerftFixture>('perft', 'chess-fixtures/perft');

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

  it('splits by first move into parts that add up, in the order of the moves as text', () => {
    const split = perftDivide(initialPosition(), 2);
    expect(split.size).toBe(20);
    expect([...split.values()].reduce((a, b) => a + b, 0)).toBe(400);
    expect([...split.keys()]).toEqual([...split.keys()].sort());
  });

  it('refuses bad depths', () => {
    expect(() => perft(initialPosition(), -1)).toThrow(RangeError);
    expect(() => perft(initialPosition(), 1.5)).toThrow(RangeError);
    expect(() => perftDivide(initialPosition(), 0)).toThrow(RangeError);
  });
});
