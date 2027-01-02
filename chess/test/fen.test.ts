import { describe, expect, it } from 'vitest';
import { FenError, INITIAL_FEN, formatFen, initialPosition, parseFen } from '../src/index.js';
import { fenCases } from './fixtures.js';

const cases = fenCases();
const accept = cases.filter((c) => c.expect === 'accept');
const refuse = cases.filter((c) => c.expect === 'reject');

describe('FEN (test/cases/fen.json)', () => {
  for (const c of accept) {
    it(`accepts ${c.id}, and writes it back the same`, () => {
      expect(formatFen(parseFen(c.input).position)).toBe(c.input);
    });
  }
  for (const c of refuse) {
    it(`refuses ${c.id} (${c.code})`, () => {
      let error: unknown;
      try {
        parseFen(c.input);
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
