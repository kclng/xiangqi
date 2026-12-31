/**
 * Generated regression evidence: random games from the initial position, where
 * at every ply the engine must agree with the independent reference generator
 * in test/reference.ts on the legal moves and on check. Also checks FEN
 * round-trips and transform invariance along the way.
 */
import { describe, expect, it } from 'vitest';
import {
  colorSwapMove,
  colorSwapPosition,
  formatFen,
  formatIccsMove,
  initialPosition,
  isInCheck,
  legalMoves,
  mirrorMove,
  mirrorPosition,
  parseFen,
  playMove,
} from '../src/index.js';
import { gridFromFen, inCheck, legal } from './reference.js';

/** mulberry32: small seeded PRNG, so failures are reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GAMES = 120;
const MAX_PLIES = 200;

describe('random playouts against the reference generator', () => {
  it(`${GAMES} seeded games agree at every ply`, { timeout: 120_000 }, () => {
    let plies = 0;
    let checks = 0;
    let terminal = 0;
    for (let game = 0; game < GAMES; game++) {
      const rand = rng(1000 + game);
      let p = initialPosition();
      for (let ply = 0; ply < MAX_PLIES; ply++) {
        const fen = formatFen(p);
        const where = `game ${game}, ply ${ply}, ${fen}`;
        const moves = legalMoves(p).map(formatIccsMove);
        const { grid, red } = gridFromFen(fen);
        expect(moves, where).toEqual(legal(grid, red));
        expect(isInCheck(p), where).toBe(inCheck(grid, red));
        expect(formatFen(parseFen(fen).position), where).toBe(fen);
        if (ply % 10 === 0) {
          const m = legalMoves(mirrorPosition(p)).map(formatIccsMove);
          expect(m, where).toEqual(
            legalMoves(p)
              .map((x) => formatIccsMove(mirrorMove(x)))
              .sort(),
          );
          const c = legalMoves(colorSwapPosition(p)).map(formatIccsMove);
          expect(c, where).toEqual(
            legalMoves(p)
              .map((x) => formatIccsMove(colorSwapMove(x)))
              .sort(),
          );
        }
        if (isInCheck(p)) checks++;
        plies++;
        const list = legalMoves(p);
        if (list.length === 0 || p.halfmove >= 120) {
          terminal++;
          break;
        }
        p = playMove(p, list[Math.floor(rand() * list.length)]!);
      }
    }
    console.info(`random playouts: ${plies} plies, ${checks} in check, ${terminal} ended`);
    // Sanity: the games exercised checks and some reached a terminal position.
    expect(plies).toBeGreaterThan(GAMES * 50);
    expect(checks).toBeGreaterThan(100);
    expect(terminal).toBeGreaterThan(0);
  });
});
