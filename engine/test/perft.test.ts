import { describe, expect, it } from 'vitest';
import { initialPosition, parseFen, perft, perftDivide } from '../src/index.js';
import { type PerftFixture, loadFixture } from './fixtures.js';

const fixture = loadFixture<PerftFixture>('perft', 'xiangqi-fixtures/perft');

describe('perft against published counts (shared/fixtures/perft.json)', () => {
  for (const c of fixture.cases) {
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
  it('depth 0 is one node', () => {
    expect(perft(initialPosition(), 0)).toBe(1);
  });

  it('divide sums to perft and lists every first move', () => {
    const split = perftDivide(initialPosition(), 2);
    expect(split.size).toBe(44);
    expect([...split.values()].reduce((a, b) => a + b, 0)).toBe(1920);
    expect([...split.keys()]).toEqual([...split.keys()].sort());
  });

  it('rejects bad depths', () => {
    expect(() => perft(initialPosition(), -1)).toThrow(RangeError);
    expect(() => perft(initialPosition(), 1.5)).toThrow(RangeError);
    expect(() => perftDivide(initialPosition(), 0)).toThrow(RangeError);
  });
});
