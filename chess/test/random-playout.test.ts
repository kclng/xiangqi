/**
 * Generated regression evidence: seeded random games from the six perft positions, where at every
 * ply the package must agree with the independent generator in test/reference.ts, and its board
 * must come back unchanged from make and unmake.
 */
import { describe, expect, it } from 'vitest';
import {
  capturedBy,
  formatFen,
  formatUciMove,
  isInCheck,
  legalMoves,
  parseFen,
  playMove,
  positionKey,
} from '../src/index.js';
import { Board } from '../src/internal/board.js';
import { boardOf, packOrInvalid } from '../src/position.js';
import { type PerftFixture, loadCases } from './fixtures.js';
import { inCheck, legal, refFromFen } from './reference.js';
import { rng } from './rng.js';

const { cases } = loadCases<PerftFixture>('perft', 'chess-fixtures/perft');
const GAMES = 60;
const MAX_PLIES = 160;

/** Everything `make` may change, as text, counts found again by a full scan. */
function snapshot(board: Board): string {
  const fresh = new Board(
    new Int8Array(board.squares),
    board.side,
    board.castling,
    board.enPassant,
    board.halfmove,
    board.fullmove,
  );
  expect([...board.counts]).toEqual([...fresh.counts]);
  expect(board.kings).toEqual(fresh.kings);
  return JSON.stringify([
    [...board.squares],
    board.side,
    board.castling,
    board.enPassant,
    board.halfmove,
    board.fullmove,
  ]);
}

describe('random playouts against the reference generator', () => {
  it(`${GAMES} seeded games agree at every ply`, { timeout: 120_000 }, () => {
    let plies = 0;
    let ends = 0;
    // Moves of each special kind met in the legal moves, so that the agreement covers them.
    const seen = { castling: 0, enPassant: 0, promotion: 0, promotionWithCapture: 0 };
    for (let game = 0; game < GAMES; game++) {
      const rand = rng(2000 + game);
      let p = parseFen(cases[game % cases.length]!.fen).position;
      for (let ply = 0; ply < MAX_PLIES; ply++) {
        const fen = formatFen(p);
        const where = `game ${game}, ply ${ply}, ${fen}`;
        const moves = legalMoves(p);
        const ref = refFromFen(fen);
        expect(moves.map(formatUciMove), where).toEqual(legal(ref));
        expect(isInCheck(p), where).toBe(inCheck(ref));
        const again = parseFen(fen).position;
        expect(formatFen(again), where).toBe(fen);
        expect(positionKey(again), where).toBe(fen.split(' ').slice(0, 4).join(' '));

        for (const move of moves) {
          const piece = p.pieceAt(move.from)!.type;
          const taken = capturedBy(p, move);
          if (piece === 'king' && Math.abs(move.to - move.from) === 2) seen.castling++;
          if (piece === 'pawn' && taken && !p.pieceAt(move.to)) seen.enPassant++;
          if (move.promotion) seen[taken ? 'promotionWithCapture' : 'promotion']++;
        }

        const board = boardOf(p).clone();
        const before = snapshot(board);
        for (const move of moves) {
          const m = packOrInvalid(move);
          board.make(m);
          snapshot(board);
          board.unmake(m);
          expect(snapshot(board), `${where}, ${formatUciMove(move)}`).toBe(before);
        }

        if (moves.length === 0 || p.halfmove >= 100) {
          ends++;
          break;
        }
        p = playMove(p, moves[Math.floor(rand() * moves.length)]!);
        plies++;
      }
    }
    // The games must reach real play, and some must end in mate or stalemate.
    expect(plies).toBeGreaterThan(GAMES * 50);
    expect(ends).toBeGreaterThan(0);
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(20);
  });
});
