import { describe, expect, it } from 'vitest';
import {
  colorSwapMove,
  colorSwapPosition,
  formatIccsMove,
  isInCheck,
  isLegalMove,
  isSquareAttacked,
  legalMoves,
  mirrorMove,
  mirrorPosition,
  parseFen,
  parseIccsMove,
  parseSquare,
} from '../src/index.js';
import { type MovegenFixture, loadFixture } from './fixtures.js';

const fixture = loadFixture<MovegenFixture>('movegen', 'xiangqi-fixtures/movegen');
const iccs = (fen: string): string[] => legalMoves(parseFen(fen).position).map(formatIccsMove);

describe('legal moves and in_check (shared/fixtures/movegen.json)', () => {
  for (const c of fixture.cases) {
    it(`${c.id}: ${c.note}`, () => {
      const position = parseFen(c.fen, { mode: c.fen_mode ?? 'strict' }).position;
      expect(legalMoves(position).map(formatIccsMove)).toEqual(c.legal_moves);
      expect(isInCheck(position)).toBe(c.in_check);
    });
  }

  it('gives the moves of the other side as if it were its turn', () => {
    for (const c of fixture.cases) {
      const { position } = parseFen(c.fen, { mode: c.fen_mode ?? 'strict' });
      const other = position.sideToMove === 'red' ? 'black' : 'red';
      if (isInCheck(position)) continue; // no position could have the other side to move
      const turned = parseFen(c.fen.replace(/ [wb] /, other === 'red' ? ' w ' : ' b '), {
        mode: c.fen_mode ?? 'strict',
      }).position;
      expect(legalMoves(position, other)).toEqual(legalMoves(turned));
      expect(legalMoves(position, position.sideToMove)).toEqual(legalMoves(position));
    }
    // A chariot giving check: its other moves, not the general.
    const check = parseFen('3k5/9/9/9/9/9/9/9/4r4/4K4 w - - 0 1').position;
    const moves = legalMoves(check, 'black').map(formatIccsMove);
    expect(moves).toContain('e1d1');
    expect(moves).not.toContain('e1e0');
    // Nor a move that leaves the generals facing each other.
    const between = parseFen('4k4/9/9/4r4/9/9/9/9/9/4K4 w - - 0 1').position;
    const along = legalMoves(between, 'black').map(formatIccsMove);
    expect(along).toContain('e6e5');
    expect(along).not.toContain('e6d6');
  });

  it('fixture move lists are in canonical order', () => {
    for (const c of fixture.cases) expect(c.legal_moves).toEqual([...c.legal_moves].sort());
  });

  it('every fixture is invariant under mirror and color swap', () => {
    for (const c of fixture.cases) {
      const p = parseFen(c.fen, { mode: c.fen_mode ?? 'strict' }).position;
      for (const [tp, tm] of [
        [mirrorPosition, mirrorMove],
        [colorSwapPosition, colorSwapMove],
      ] as const) {
        const expected = c.legal_moves.map((m) => formatIccsMove(tm(parseIccsMove(m)))).sort();
        expect(legalMoves(tp(p)).map(formatIccsMove)).toEqual(expected);
        expect(isInCheck(tp(p))).toBe(c.in_check);
      }
    }
  });
});

describe('legality helpers', () => {
  const p = parseFen('4k4/9/9/9/9/9/4C4/9/9/4K4 w - - 0 1').position;

  it('isLegalMove agrees with legalMoves', () => {
    expect(isLegalMove(p, parseIccsMove('e3e8'))).toBe(true);
    expect(isLegalMove(p, parseIccsMove('e3d3'))).toBe(false); // exposes facing generals
    expect(isLegalMove(p, { from: 4, to: 4 })).toBe(false);
    expect(isLegalMove(p, { from: 4, to: 99 })).toBe(false);
  });

  it('isSquareAttacked: a cannon attacks only beyond exactly one screen', () => {
    // Red cannon a3, red horse d3 as the screen, black horse g3 as a second piece.
    const q = parseFen('4k4/9/9/9/9/9/C2N2n2/9/9/5K3 w - - 0 1').position;
    const at = (sq: string) => isSquareAttacked(q, parseSquare(sq), 'red');
    expect(at('b3')).toBe(false); // before the screen
    expect(at('c3')).toBe(false);
    expect(at('e3')).toBe(true); // beyond the screen
    expect(at('g3')).toBe(true); // first piece beyond the screen
    expect(at('h3')).toBe(false); // behind a second piece
  });
});

describe('elephant and advisor attacks in isSquareAttacked', () => {
  // Red elephant e2 with its eye d3 blocked by a black horse; red advisor e1.
  const q = parseFen('5k3/9/9/9/9/9/3n5/4B4/4A4/3K5 w - - 0 1').position;
  const at = (sq: string) => isSquareAttacked(q, parseSquare(sq), 'red');

  it('an elephant attacks through an empty eye only', () => {
    expect(at('g4')).toBe(true); // eye f3 empty
    expect(at('g0')).toBe(true); // eye f1 empty
    expect(at('c4')).toBe(false); // eye d3 blocked
  });

  it('an advisor attacks its diagonal advisor points only', () => {
    expect(at('f2')).toBe(true);
    expect(at('f0')).toBe(true);
    expect(at('e3')).toBe(false); // outside the palace (and not an elephant target)
  });
});

describe('flying general in isSquareAttacked', () => {
  it('counts only against the enemy general', () => {
    const p = parseFen('3k5/9/9/9/9/9/9/9/9/4K4 w - - 0 1').position;
    expect(isSquareAttacked(p, parseSquare('e9'), 'red')).toBe(false); // empty square
    expect(isSquareAttacked(p, parseSquare('e1'), 'red')).toBe(true); // one step in palace
    expect(isSquareAttacked(p, parseSquare('e3'), 'red')).toBe(false); // outside the palace
  });

  it('moving onto the open file is illegal', () => {
    expect(iccs('4k4/9/9/9/9/9/9/9/9/3K5 w - - 0 1')).toEqual(['d0d1']);
  });
});
