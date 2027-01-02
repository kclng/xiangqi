import { describe, expect, it } from 'vitest';
import { FenError, INITIAL_FEN, formatFen, initialPosition, parseFen } from '../src/index.js';
import { type FenFixture, loadCases } from './fixtures.js';

const { accept, refuse } = loadCases<FenFixture>('fen', 'chess-fixtures/fen');

describe('FEN (test/cases/fen.json)', () => {
  for (const c of accept) {
    it(`accepts ${c.id}, and writes it back the same`, () => {
      expect(formatFen(parseFen(c.fen).position)).toBe(c.fen);
    });
  }
  for (const c of refuse) {
    it(`refuses ${c.id} (${c.code})`, () => {
      let error: unknown;
      try {
        parseFen(c.fen);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(FenError);
      expect(error).toBeInstanceOf(SyntaxError);
      expect((error as FenError).code).toBe(c.code);
    });
  }
});

describe('the initial position', () => {
  it('is the FEN of the start, and shared', () => {
    expect(formatFen(initialPosition())).toBe(INITIAL_FEN);
    expect(initialPosition()).toBe(initialPosition());
  });

  it('has the castling rights and no en passant square', () => {
    const position = initialPosition();
    expect([position.castling, position.enPassant, position.sideToMove]).toEqual([
      'KQkq',
      null,
      'white',
    ]);
  });
});
