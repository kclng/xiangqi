import { describe, expect, it } from 'vitest';
import {
  colorSwapMove,
  colorSwapPosition,
  formatFen,
  formatIccsMove,
  mirrorMove,
  mirrorPosition,
  parseFen,
  parseIccsMove,
} from '../src/index.js';
import { type TransformsFixture, loadFixture } from './fixtures.js';

const fixture = loadFixture<TransformsFixture>('transforms', 'xiangqi-fixtures/transforms');

describe('transforms (contract §2.4, shared/fixtures/transforms.json)', () => {
  for (const c of fixture.positions) {
    it(`position ${c.id}`, () => {
      const p = parseFen(c.fen).position;
      expect(formatFen(mirrorPosition(p))).toBe(c.mirror);
      expect(formatFen(colorSwapPosition(p))).toBe(c.color_swap);
      // Involutions; transformed positions are still strict-valid.
      expect(formatFen(mirrorPosition(mirrorPosition(p)))).toBe(c.fen);
      expect(formatFen(colorSwapPosition(colorSwapPosition(p)))).toBe(c.fen);
      expect(formatFen(parseFen(c.mirror).position)).toBe(c.mirror);
      expect(formatFen(parseFen(c.color_swap).position)).toBe(c.color_swap);
    });
  }

  for (const c of fixture.moves) {
    it(`move ${c.move}`, () => {
      const m = parseIccsMove(c.move);
      expect(formatIccsMove(mirrorMove(m))).toBe(c.mirror);
      expect(formatIccsMove(colorSwapMove(m))).toBe(c.color_swap);
    });
  }
});
