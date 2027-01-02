import { describe, expect, it } from 'vitest';
import {
  CONTRACT_VERSION,
  GameRecordError,
  GameState,
  INITIAL_FEN,
  parseFen,
  parseUciMove,
  readGameRecord,
  toGameRecord,
} from '../src/index.js';

const play = (game: GameState, moves: string): GameState =>
  moves.split(' ').reduce((g, m) => g.applyMove(parseUciMove(m)), game);
const base = toGameRecord(play(GameState.start(), 'e2e4 e7e5'), { source: 'test' });
const mated = toGameRecord(play(GameState.start(), 'f2f3 e7e5 g2g4 d8h4'), {});

/** The field a record is refused for, or 'accepted'. */
function refusal(value: unknown): string | null {
  try {
    readGameRecord(value);
  } catch (error) {
    expect(error).toBeInstanceOf(GameRecordError);
    expect(error).toBeInstanceOf(RangeError);
    return (error as GameRecordError).field;
  }
  return 'accepted';
}

describe('game records', () => {
  it('have exactly nine fields, with the initial FEN also for the usual start', () => {
    expect(base).toEqual({
      game: 'chess',
      contract_version: CONTRACT_VERSION,
      ruleset: 'chess-v1',
      initial_fen: INITIAL_FEN,
      moves_uci: ['e2e4', 'e7e5'],
      ply_cap: null,
      result: 'ongoing',
      reason: null,
      provenance: { source: 'test' },
    });
  });

  it('read back as the same game, also through JSON', () => {
    for (const record of [base, mated]) {
      const game = readGameRecord(JSON.parse(JSON.stringify(record)));
      expect(toGameRecord(game, { ...record.provenance })).toEqual(record);
    }
    expect(readGameRecord(mated).reason).toBe('checkmate');
  });

  it('keep promotions, resignations, agreements and the ply cap', () => {
    const start = parseFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1').position;
    const promoted = play(GameState.start(start, { plyCap: 5 }), 'a7a8r');
    for (const game of [promoted, promoted.resign('white'), promoted.agreeDraw()]) {
      const record = toGameRecord(game, {});
      expect(record.moves_uci).toEqual(['a7a8r']);
      expect(toGameRecord(readGameRecord(record), {})).toEqual(record);
    }
  });

  it('refuse a missing field, an unknown one, and another game', () => {
    const missing: Record<string, unknown> = { ...base };
    delete missing.provenance;
    expect(refusal(missing)).toBe('provenance');
    expect(refusal({ ...base, moves_iccs: [] })).toBe('moves_iccs');
    expect(refusal({ ...base, game: 'xiangqi' })).toBe('game');
    expect(refusal({ ...base, contract_version: 0 })).toBe('contract_version');
    expect(refusal({ ...base, ruleset: 'house-v1' })).toBe('ruleset');
    expect(refusal([base])).toBeNull();
    expect(refusal(null)).toBeNull();
  });

  it('refuse a bad ply cap, provenance or FEN', () => {
    for (const ply_cap of [0, -1, 1.5, '300', true]) {
      expect(refusal({ ...base, ply_cap })).toBe('ply_cap');
    }
    expect(refusal({ ...base, ply_cap: 3e2 })).toBe('accepted');
    expect(refusal({ ...base, provenance: [] })).toBe('provenance');
    expect(refusal({ ...base, initial_fen: INITIAL_FEN.replace(' 0 1', '') })).toBe('initial_fen');
    expect(refusal({ ...base, initial_fen: 1 })).toBe('initial_fen');
  });

  it('refuse moves that are not UCI, not legal, or after the end', () => {
    expect(refusal({ ...base, moves_uci: 'e2e4' })).toBe('moves_uci');
    expect(refusal({ ...base, moves_uci: ['e2-e4'] })).toBe('moves_uci');
    expect(refusal({ ...base, moves_uci: ['E2E4'] })).toBe('moves_uci');
    const promotion = { ...base, initial_fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1' };
    // No queen is filled in, and a promotion letter belongs only on a promotion.
    expect(refusal({ ...promotion, moves_uci: ['a7a8'] })).toBe('moves_uci');
    expect(refusal({ ...promotion, moves_uci: ['e1e2q'] })).toBe('moves_uci');
    const castling = { ...base, initial_fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1' };
    expect(refusal({ ...castling, moves_uci: ['e1g1'] })).toBe('accepted');
    expect(refusal({ ...castling, moves_uci: ['e1h1'] })).toBe('moves_uci');
    expect(refusal({ ...mated, moves_uci: [...mated.moves_uci, 'e1f2'] })).toBe('moves_uci');
  });

  it('refuse a result the moves do not give, and pairs the contract does not allow', () => {
    expect(refusal({ ...base, result: 'draw', reason: 'repetition' })).toBe('result');
    expect(refusal({ ...mated, result: 'ongoing', reason: null })).toBe('result');
    expect(refusal({ ...mated, result: 'white_win' })).toBe('result');
    // Resignation and agreement only where the rules have not ended the game.
    expect(refusal({ ...base, result: 'white_win', reason: 'resignation' })).toBe('accepted');
    expect(refusal({ ...mated, result: 'black_win', reason: 'resignation' })).toBe('result');
    for (const [result, reason] of [
      ['white_win', 'stalemate'],
      ['black_win', 'repetition'],
      ['draw', 'checkmate'],
      ['draw', 'resignation'],
      ['draw', null],
      ['ongoing', 'agreement'],
      ['red_win', 'checkmate'],
    ]) {
      expect(refusal({ ...base, result, reason }), `${result} ${reason}`).toBe('result');
    }
  });

  it('need a plain object as provenance when written', () => {
    expect(() => toGameRecord(GameState.start(), [] as unknown as Record<string, unknown>)).toThrow(
      GameRecordError,
    );
  });
});
