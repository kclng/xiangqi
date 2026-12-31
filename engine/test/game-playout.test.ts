/**
 * Generated regression evidence for adjudication: seeded random games in which
 * the engine's status must match the reference adjudicator in
 * test/reference.ts after every ply. Random play rarely repeats, so in every other
 * game moves are drawn with a bias towards checks and towards undoing the side's
 * previous move. Also checks that Track.unmake restores a game exactly.
 */
import { describe, expect, it } from 'vitest';
import {
  GameState,
  formatFen,
  formatIccsMove,
  isInCheck,
  parseFen,
  playMove,
  readGameRecord,
  toGameRecord,
} from '../src/index.js';
import type { Move } from '../src/index.js';
import { packMove } from '../src/internal/board.js';
import { Track } from '../src/internal/track.js';
import { boardOf } from '../src/position.js';
import { adjudicate } from './reference.js';
import { rng } from './rng.js';

const GAMES = 400;
const STARTS = [
  '5k3/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1',
  '3k5/4r4/9/9/9/9/9/9/9/5K3 b - - 0 1',
  '3k5/9/4r4/3c5/9/3R5/9/9/4K4/3C5 w - - 0 1', // both sides can check forever
  '3k5/3c5/9/9/4C4/3R5/9/3K5/9/9 w - - 0 1',
  '3ak4/4a4/9/9/2n6/6N2/9/9/4A4/3AK3R w - - 95 60',
  '2bk1ab2/4a4/9/9/9/9/9/9/9/2BAKAB2 w - - 108 70', // no attackers: only draws
  'r3kab2/4a4/4b4/9/9/9/9/4B4/4A4/2BAK3R w - - 0 1',
];

/** Everything observable about a Track, for before/after comparison. */
const snapshot = (t: Track) => ({
  squares: [...t.board.squares],
  side: t.board.side,
  halfmove: t.board.halfmove,
  fullmove: t.board.fullmove,
  generals: [...t.board.generals],
  moves: [...t.moves],
  status: t.status,
  inCheck: t.inCheck,
  occurrences: t.occurrences(),
});

const same = (a: Move, b: Move): boolean => a.from === b.from && a.to === b.to;

describe('random games against the reference adjudicator', () => {
  it(`${GAMES} seeded games agree at every ply`, { timeout: 120_000 }, () => {
    const seen: Record<string, number> = {};
    let plies = 0;
    for (let g = 0; g < GAMES; g++) {
      const rand = rng(5000 + g);
      const fen = STARTS[g % STARTS.length]!;
      const plyCap = g % 3 === 0 ? 1 + Math.floor(rand() * 60) : null;
      const biased = g % 2 === 0;
      const start = parseFen(fen).position;
      const track = Track.start(boardOf(start), plyCap);
      let game = GameState.start(start, { plyCap });
      const statuses = [`${game.result} ${String(game.reason)}`];

      while (!game.isOver) {
        const legal = game.legalMoves();
        const played = game.moves;
        const last = played.at(-2);
        const back = last && legal.filter((m) => same(m, { from: last.to, to: last.from }));
        const checks = legal.filter((m) => isInCheck(playMove(game.position, m)));
        const roll = biased ? rand() : 1;
        const pool =
          checks.length > 0 && roll < 0.6 ? checks : back?.length && roll < 0.85 ? back : legal;
        const move = pool[Math.floor(rand() * pool.length)]!;

        // make then unmake restores the track; make again matches GameState.
        const before = snapshot(track);
        track.make(packMove(move.from, move.to));
        track.unmake();
        expect(snapshot(track)).toEqual(before);
        track.make(packMove(move.from, move.to));

        game = game.applyMove(move);
        statuses.push(`${game.result} ${String(game.reason)}`);
        expect(track.status).toEqual(game.status);
        plies++;
      }

      const moves = game.moves.map(formatIccsMove);
      const where = `game ${g}: ${fen} cap ${String(plyCap)} ${moves.join(' ')}`;
      expect(statuses, where).toEqual(adjudicate(fen, moves, plyCap));
      const key = game.reason!;
      seen[key] = (seen[key] ?? 0) + 1;

      expect(readGameRecord(toGameRecord(game, {})).status, where).toEqual(game.status);
      while (track.moves.length > 0) track.unmake();
      expect(snapshot(track), where).toEqual(snapshot(Track.start(boardOf(start), plyCap)));
      expect(formatFen(game.initialPosition)).toBe(fen);
    }
    console.info(`random games: ${plies} plies, endings ${JSON.stringify(seen)}`);
    // Sanity: every way the rules can end a game came up.
    for (const reason of [
      'checkmate',
      'stalemate',
      'perpetual_check',
      'repetition',
      'no_capture',
      'ply_cap',
    ]) {
      expect(seen[reason] ?? 0, reason).toBeGreaterThan(0);
    }
  });
});
