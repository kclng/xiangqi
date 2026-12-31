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

/**
 * Start positions: the initial position for most games, and every few games a
 * permissive-only position (extra pieces, soldiers on unusual squares) of the
 * kind dataset import will feed the engine.
 */
const STARTS = [
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
  'rnbakabnr/9/1c2c2c1/p1p1p1p1p/9/9/PP2P1P1P/1C2N2C1/P8/RNBAKABNR w - - 0 1',
  'rnbakabnr/9/1c5c1/pp2p1p1p/9/9/P1P1P1P1P/1C2R2C1/9/RNBAKABNR b - - 0 1',
];
const startFor = (game: number): string => STARTS[game % 4 === 3 ? 1 + ((game >> 2) % 2) : 0]!;

describe('random playouts against the reference generator', () => {
  it(`${GAMES} seeded games agree at every ply`, { timeout: 120_000 }, () => {
    let plies = 0;
    let checks = 0;
    let terminal = 0;
    for (let game = 0; game < GAMES; game++) {
      const rand = rng(1000 + game);
      let p =
        game % 4 === 3
          ? parseFen(startFor(game), { mode: 'permissive' }).position
          : initialPosition();
      for (let ply = 0; ply < MAX_PLIES; ply++) {
        const fen = formatFen(p);
        const where = `game ${game}, ply ${ply}, ${fen}`;
        const list = legalMoves(p);
        const moves = list.map(formatIccsMove);
        const { grid, red } = gridFromFen(fen);
        expect(moves, where).toEqual(legal(grid, red));
        expect(isInCheck(p), where).toBe(inCheck(grid, red));
        expect(formatFen(parseFen(fen, { mode: 'permissive' }).position), where).toBe(fen);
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
