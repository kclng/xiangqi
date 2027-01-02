/**
 * Generated regression evidence for judging games: seeded random games in which the status must
 * match the slow referee of test/reference.ts after every ply. Random play rarely repeats or mates,
 * so in every other game a side often takes back its own last move, and in the rest it usually
 * takes a mate or stalemate it has, and often gives check. Also checks records and that a Track's
 * unmake restores the game exactly.
 */
import { describe, expect, it } from 'vitest';
import {
  type Move,
  GameRecordError,
  GameState,
  formatUciMove,
  parseFen,
  readGameRecord,
  toGameRecord,
} from '../src/index.js';
import { packMove } from '../src/internal/board.js';
import { Track } from '../src/internal/track.js';
import { boardOf } from '../src/position.js';
import { referee } from './reference.js';
import { rng } from './rng.js';

const GAMES = 180;
/** Start positions with a ply cap, chosen so that every ending comes up. */
const STARTS: readonly [string, number | null][] = [
  ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 120],
  ['4k3/8/8/8/8/8/8/4K2Q w - - 0 1', null],
  ['4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', null],
  ['r3k3/8/8/8/8/8/8/4K2R w Kq - 90 60', null],
  ['4k3/8/3b4/8/8/2N5/8/4K3 w - - 0 1', null],
  ['4k3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 1', null],
  ['4k3/2b5/8/8/8/8/3B4/4K3 w - - 0 1', null], // over on load: bishops on one color
  ['k7/2K5/8/8/8/8/8/1Q6 w - - 0 1', null], // b1b6 is stalemate, b1a1 mate
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 80],
];

const sameMove = (a: Move, b: Move): boolean =>
  a.from === b.from && a.to === b.to && a.promotion === b.promotion;

/** Everything observable about a Track, to compare before and after. */
const snapshot = (t: Track): string =>
  JSON.stringify([
    [...t.board.squares],
    t.board.side,
    t.board.castling,
    t.board.enPassant,
    t.board.halfmove,
    t.board.fullmove,
    [...t.board.counts],
    t.moves,
    t.status,
    t.inCheck,
    t.occurrences(),
  ]);

describe('random games against the slow referee', () => {
  it(`${GAMES} seeded games agree at every ply`, { timeout: 120_000 }, () => {
    const reasons = new Map<string, number>();
    for (let n = 0; n < GAMES; n++) {
      const rand = rng(3000 + n);
      const [fen, plyCap] = STARTS[n % STARTS.length]!;
      const takeBack = n % 2 === 1;
      let game = GameState.start(parseFen(fen).position, { plyCap });
      const statuses = [`${game.result} ${String(game.reason)}`];
      const played: Move[] = [];
      while (!game.isOver && played.length < 600) {
        const moves = game.legalMoves();
        const mine = played.at(-2);
        const back = mine && moves.find((m) => m.from === mine.to && m.to === mine.from);
        let move = moves[Math.floor(rand() * moves.length)]!;
        if (takeBack) {
          if (back && rand() < 0.7) move = back;
        } else {
          const after = moves.map((m) => [m, game.applyMove(m)] as const);
          const ends = after.filter(
            ([, g]) => g.reason === 'checkmate' || g.reason === 'stalemate',
          );
          const checks = after.filter(([, g]) => g.inCheck);
          if (ends.length > 0 && rand() < 0.8) move = ends[Math.floor(rand() * ends.length)]![0];
          else if (checks.length > 0 && rand() < 0.3) {
            move = checks[Math.floor(rand() * checks.length)]![0];
          }
        }
        game = game.applyMove(move);
        played.push(move);
        statuses.push(`${game.result} ${String(game.reason)}`);
      }
      const where = `game ${n} from ${fen}`;
      const texts = played.map(formatUciMove);
      expect(statuses, where).toEqual(referee(fen, texts, plyCap));
      expect(game.isOver, where).toBe(true);
      expect(
        game.moves.every((m, i) => sameMove(m, played[i]!)),
        where,
      ).toBe(true);
      reasons.set(String(game.reason), (reasons.get(String(game.reason)) ?? 0) + 1);

      // The record reads back as the same game, and refuses one that was changed.
      const record = JSON.parse(JSON.stringify(toGameRecord(game, { seed: 3000 + n })));
      const again = readGameRecord(record);
      expect([again.result, again.reason, again.moves.length], where).toEqual([
        game.result,
        game.reason,
        played.length,
      ]);
      if (played.length > 0) {
        const shorter = { ...record, moves_uci: texts.slice(0, -1) };
        expect(() => readGameRecord(shorter), where).toThrow(GameRecordError);
      }
      expect(() => readGameRecord({ ...record, result: 'ongoing', reason: null }), where).toThrow(
        GameRecordError,
      );

      // A Track played through the game, copied and taken back comes back to each earlier state.
      const track = Track.start(boardOf(parseFen(fen).position), plyCap);
      const before: string[] = [];
      for (const move of played) {
        before.push(snapshot(track));
        track.make(packMove(move.from, move.to, codeOf(move)));
      }
      // A copy can take back the moves played before it, and leaves the original as it was.
      const copy = track.clone();
      const end = snapshot(track);
      for (let i = played.length - 1; i >= 0; i--) {
        copy.unmake();
        expect(snapshot(copy), `${where}, back to ply ${i}`).toBe(before[i]);
      }
      expect(snapshot(track), where).toBe(end);
    }
    // Every ending the rules give must have come up.
    for (const reason of [
      'checkmate',
      'stalemate',
      'insufficient_material',
      'repetition',
      'fifty_moves',
      'ply_cap',
    ]) {
      expect(reasons.get(reason) ?? 0, reason).toBeGreaterThan(0);
    }
  });
});

function codeOf(move: Move): number {
  return move.promotion === undefined
    ? 0
    : { queen: 5, rook: 4, bishop: 3, knight: 2 }[move.promotion];
}
