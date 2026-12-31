import { describe, expect, it } from 'vitest';
import {
  SQUARES,
  colorSwapSquare,
  fileOf,
  formatIccsMove,
  makeSquare,
  mirrorSquare,
  parseIccsMove,
  parseSquare,
  rankOf,
  squareName,
} from '../src/index.js';

describe('square indexing (contract §2)', () => {
  it('matches the anchor squares in the contract', () => {
    expect(parseSquare('a0')).toBe(0);
    expect(parseSquare('i0')).toBe(8);
    expect(parseSquare('a9')).toBe(81);
    expect(parseSquare('i9')).toBe(89);
    expect(parseSquare('e0')).toBe(4); // Red general's start square
    expect(parseSquare('e9')).toBe(85); // Black general's start square
  });

  it('round-trips every square through its name', () => {
    for (let sq = 0; sq < SQUARES; sq++) {
      expect(parseSquare(squareName(sq))).toBe(sq);
      expect(makeSquare(fileOf(sq), rankOf(sq))).toBe(sq);
    }
  });

  it('rejects malformed square names', () => {
    for (const bad of ['', 'j0', 'a10', 'A0', 'a', 'e-1', ' a0']) {
      expect(() => parseSquare(bad)).toThrow(SyntaxError);
    }
  });

  it('rejects out-of-range coordinates', () => {
    expect(() => makeSquare(9, 0)).toThrow(RangeError);
    expect(() => makeSquare(0, 10)).toThrow(RangeError);
    expect(() => makeSquare(-1, 0)).toThrow(RangeError);
    expect(() => squareName(90)).toThrow(RangeError);
  });
});

describe('transforms (contract §2.3)', () => {
  it('mirror maps file → 8 - file and is an involution', () => {
    expect(squareName(mirrorSquare(parseSquare('a0')))).toBe('i0');
    expect(squareName(mirrorSquare(parseSquare('h2')))).toBe('b2');
    expect(squareName(mirrorSquare(parseSquare('e5')))).toBe('e5');
    for (let sq = 0; sq < SQUARES; sq++) {
      expect(mirrorSquare(mirrorSquare(sq))).toBe(sq);
    }
  });

  it('color-swap maps rank → 9 - rank and is an involution', () => {
    expect(squareName(colorSwapSquare(parseSquare('e0')))).toBe('e9');
    expect(squareName(colorSwapSquare(parseSquare('h2')))).toBe('h7');
    for (let sq = 0; sq < SQUARES; sq++) {
      expect(colorSwapSquare(colorSwapSquare(sq))).toBe(sq);
    }
  });
});

describe('ICCS moves (contract §2.2)', () => {
  it('parses and formats the spec example h2e2', () => {
    const move = parseIccsMove('h2e2');
    expect(move).toEqual({ from: parseSquare('h2'), to: parseSquare('e2') });
    expect(formatIccsMove(move)).toBe('h2e2');
  });

  it('refuses to format a move that could not be parsed back', () => {
    expect(() => formatIccsMove({ from: 4, to: 4 })).toThrow(RangeError);
    expect(() => formatIccsMove({ from: 4, to: 90 })).toThrow(RangeError);
    expect(() => formatIccsMove({ from: -1, to: 4 })).toThrow(RangeError);
  });

  it('round-trips every from/to pair through ICCS', () => {
    for (let from = 0; from < SQUARES; from++) {
      for (let to = 0; to < SQUARES; to++) {
        if (from === to) continue;
        expect(parseIccsMove(formatIccsMove({ from, to }))).toEqual({ from, to });
      }
    }
  });

  it('rejects malformed moves', () => {
    for (const bad of ['', 'h2e', 'h2e2 ', 'H2E2', 'h2-e2', 'e2e2', 'j2e2']) {
      expect(() => parseIccsMove(bad)).toThrow(SyntaxError);
    }
  });
});
