/**
 * Generated regression evidence: seeded random games from the six perft positions, where at every
 * ply the package must agree with the independent generator in test/reference.ts, and its board
 * must come back unchanged from make and unmake of every legal move.
 */
import { describe, expect, it } from 'vitest';
import {
  type Move,
  type Position,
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
import { perftCases } from './fixtures.js';
import { inCheck, legal, refFromFen } from './reference.js';
import { rng } from './rng.js';

const cases = perftCases();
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
    // Special moves among the legal moves, which the agreement and make and unmake cover, and
    // among the moves played, after which the next position is checked too.
    const kinds = (): Record<string, number> => ({
      castling: 0,
      enPassant: 0,
      promotion: 0,
      promotionWithCapture: 0,
    });
    const listed = kinds();
    const played = kinds();
    const kindOf = (p: Position, move: Move): string | null => {
      const taken = capturedBy(p, move);
      if (move.promotion) return taken ? 'promotionWithCapture' : 'promotion';
      const piece = p.pieceAt(move.from)!.type;
      if (piece === 'king' && Math.abs(move.to - move.from) === 2) return 'castling';
      if (piece === 'pawn' && taken && !p.pieceAt(move.to)) return 'enPassant';
      return null;
    };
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
          const kind = kindOf(p, move);
          if (kind) listed[kind]!++;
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
        // Half of the time, a special move if there is one, as a random choice rarely takes
        // en passant, and then the position after it would never be checked.
        const special = moves.filter((m) => kindOf(p, m) !== null);
        const choices = special.length > 0 && rand() < 0.5 ? special : moves;
        const move = choices[Math.floor(rand() * choices.length)]!;
        const kind = kindOf(p, move);
        if (kind) played[kind]!++;
        p = playMove(p, move);
        plies++;
      }
    }
    // The games must reach real play, and some must end in mate or stalemate.
    expect(plies).toBeGreaterThan(GAMES * 50);
    expect(ends).toBeGreaterThan(0);
    for (const kind of Object.keys(listed)) {
      expect(listed[kind], `${kind} listed`).toBeGreaterThan(20);
      expect(played[kind], `${kind} played`).toBeGreaterThan(0);
    }
  });
});
