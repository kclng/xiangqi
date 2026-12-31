import { describe, expect, it } from 'vitest';
import {
  FenError,
  INITIAL_FEN,
  formatFen,
  initialPosition,
  parseFen,
  parseSquare,
} from '../src/index.js';
import { type FenFixture, loadFixture } from './fixtures.js';

const fixture = loadFixture<FenFixture>('fen', 'xiangqi-fixtures/fen');

describe('FEN parsing (shared/fixtures/fen.json)', () => {
  for (const c of fixture.cases) {
    it(`${c.id}: ${c.note}`, () => {
      if (c.expect === 'accept') {
        const result = parseFen(c.input, { mode: c.mode });
        expect(formatFen(result.position)).toBe(c.canonical);
        expect(result.normalizations.map((n) => n.kind)).toEqual(c.normalizations);
      } else {
        expect(() => parseFen(c.input, { mode: c.mode })).toThrow(FenError);
      }
    });
  }

  it('covers every normalization kind and both modes', () => {
    const kinds = new Set(fixture.cases.flatMap((c) => c.normalizations ?? []));
    expect([...kinds].sort()).toEqual(
      [
        'alias_piece',
        'alias_side',
        'filled_counters',
        'filled_side',
        'merged_digits',
        'whitespace',
      ].sort(),
    );
    expect(new Set(fixture.cases.map((c) => c.mode))).toEqual(new Set(['strict', 'permissive']));
  });
});

describe('FEN details', () => {
  it('strict is the default mode', () => {
    expect(() => parseFen(`${INITIAL_FEN}\n`)).toThrow(FenError);
  });

  it('FenError is a SyntaxError with a reason code', () => {
    try {
      parseFen('4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(SyntaxError);
      expect((e as FenError).code).toBe('check');
    }
  });

  it('gives the reason each zone rule fails', () => {
    const code = (fen: string) => {
      try {
        parseFen(fen, { mode: 'permissive' });
        return null;
      } catch (e) {
        return (e as FenError).code;
      }
    };
    expect(code('4k4/9/9/9/9/9/3K5/9/9/9 w - - 0 1')).toBe('palace');
    expect(code('3k5/9/9/9/9/9/9/9/9/4AK3 w - - 0 1')).toBe('advisor');
    expect(code('3k5/9/9/9/2B6/9/9/9/9/4K4 w - - 0 1')).toBe('elephant');
    expect(code('3k5/9/9/9/9/9/9/9/4K4/5K3 w - - 0 1')).toBe('generals');
  });

  it('rejects an unknown mode', () => {
    expect(() => parseFen(INITIAL_FEN, { mode: 'loose' as never })).toThrow(RangeError);
  });

  it('reads pieces onto the right squares', () => {
    const p = initialPosition();
    expect(p.pieceAt(parseSquare('e0'))).toEqual({ color: 'red', type: 'general' });
    expect(p.pieceAt(parseSquare('b2'))).toEqual({ color: 'red', type: 'cannon' });
    expect(p.pieceAt(parseSquare('c9'))).toEqual({ color: 'black', type: 'elephant' });
    expect(p.pieceAt(parseSquare('e5'))).toBeNull();
    expect(p.sideToMove).toBe('red');
    expect(p.pieces()).toHaveLength(32);
  });

  it('round-trips canonical FEN exactly', () => {
    for (const c of fixture.cases) {
      if (c.expect === 'accept') {
        expect(formatFen(parseFen(c.canonical!, { mode: c.mode }).position)).toBe(c.canonical);
      }
    }
  });
});
