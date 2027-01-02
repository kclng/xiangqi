import { describe, expect, it } from 'vitest';
import {
  FILES,
  RANKS,
  fileOf,
  formatUciMove,
  initialPosition,
  makeSquare,
  opposite,
  parseSquare,
  parseUciMove,
  pieceLetter,
  rankOf,
  sameMove,
  squareName,
} from '../src/index.js';

describe('squares', () => {
  it('number a1 as 0, h1 as 7 and h8 as 63, and name them back', () => {
    expect([FILES, RANKS]).toEqual([8, 8]);
    expect(['a1', 'h1', 'a2', 'h8'].map(parseSquare)).toEqual([0, 7, 8, 63]);
    for (let sq = 0; sq < 64; sq++) {
      expect(parseSquare(squareName(sq))).toBe(sq);
      expect(makeSquare(fileOf(sq), rankOf(sq))).toBe(sq);
    }
  });

  it('refuse bad names with SyntaxError and bad numbers with RangeError', () => {
    for (const name of ['', 'i1', 'a9', 'a0', 'A1', 'a1 ']) {
      expect(() => parseSquare(name)).toThrow(SyntaxError);
    }
    expect(() => makeSquare(8, 0)).toThrow(RangeError);
    expect(() => fileOf(64)).toThrow(RangeError);
    expect(() => squareName(-1)).toThrow(RangeError);
    expect(() => squareName(1.5)).toThrow(RangeError);
  });
});

describe('UCI moves', () => {
  it('read and write plain moves and promotions', () => {
    expect(parseUciMove('e2e4')).toEqual({ from: 12, to: 28 });
    expect(parseUciMove('a7a8n')).toEqual({ from: 48, to: 56, promotion: 'knight' });
    for (const text of ['e2e4', 'e1g1', 'a7a8q', 'h2h1r', 'b7c8b']) {
      expect(formatUciMove(parseUciMove(text))).toBe(text);
    }
  });

  it('refuse text that is not a move, and moves that cannot be written', () => {
    for (const text of ['', 'e2e2', 'e2e4k', 'e2e4Q', 'e2-e4', 'O-O', 'e2e4 ']) {
      expect(() => parseUciMove(text)).toThrow(SyntaxError);
    }
    expect(() => formatUciMove({ from: 0, to: 0 })).toThrow(RangeError);
    expect(() => formatUciMove({ from: 0, to: 64 })).toThrow(RangeError);
    const king = { from: 48, to: 56, promotion: 'king' } as unknown as Parameters<
      typeof formatUciMove
    >[0];
    expect(() => formatUciMove(king)).toThrow(RangeError);
  });

  it('are the same only with the same promotion', () => {
    expect(sameMove(parseUciMove('a7a8q'), parseUciMove('a7a8q'))).toBe(true);
    expect(sameMove(parseUciMove('a7a8q'), parseUciMove('a7a8n'))).toBe(false);
    expect(sameMove(parseUciMove('a7a8q'), { from: 48, to: 56 })).toBe(false);
  });
});

describe('pieces', () => {
  it('have FEN letters, and each side has an opposite', () => {
    expect(pieceLetter({ color: 'white', type: 'knight' })).toBe('N');
    expect(pieceLetter({ color: 'black', type: 'king' })).toBe('k');
    expect(opposite('white')).toBe('black');
    expect(opposite('black')).toBe('white');
    expect(() => opposite('red' as 'white')).toThrow(RangeError);
  });

  it('stand where the start puts them, and the kings are found', () => {
    const position = initialPosition();
    expect(position.pieceAt(parseSquare('d1'))).toEqual({ color: 'white', type: 'queen' });
    expect(position.pieceAt(parseSquare('e4'))).toBeNull();
    expect(position.pieces()).toHaveLength(32);
    expect(squareName(position.kingSquare('white'))).toBe('e1');
    expect(squareName(position.kingSquare('black'))).toBe('e8');
    expect(Object.isFrozen(position)).toBe(true);
    expect(() => position.pieceAt(64)).toThrow(RangeError);
  });
});
