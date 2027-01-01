import { describe, expect, it } from 'vitest';
import {
  CONTRACT_VERSION,
  GameRecordError,
  GameState,
  parseFen,
  parseIccsMove,
  readGameRecord,
  toGameRecord,
} from '../src/index.js';
import { type GameFixture, type RecordFixture, loadFixture } from './fixtures.js';

const { cases } = loadFixture<RecordFixture>('record', 'xiangqi-fixtures/record');
const games = loadFixture<GameFixture>('game', 'xiangqi-fixtures/game').cases;

const errorOf = (value: unknown): unknown => {
  try {
    readGameRecord(value);
  } catch (error) {
    return error;
  }
  return null;
};

describe('record fixtures', () => {
  it.each(cases.filter((c) => c.expect === 'accept'))('accepts $id', (c) => {
    const record = c.record as { result: string; reason: string | null; provenance: object };
    const game = readGameRecord(c.record);
    expect([game.result, game.reason]).toEqual([record.result, record.reason]);
    // Writing the game back gives the same record, in the current version.
    expect(toGameRecord(game, { ...record.provenance })).toEqual({
      ...record,
      contract_version: CONTRACT_VERSION,
    });
  });

  it.each(cases.filter((c) => c.expect === 'reject'))('rejects $id', (c) => {
    const error = errorOf(c.record);
    expect(error).toBeInstanceOf(GameRecordError);
    expect(error).toBeInstanceOf(RangeError);
    expect((error as GameRecordError).field).toBe(c.field);
  });
});

describe('game records', () => {
  it.each(games)('round-trips the game fixture $id through JSON', (c) => {
    const { position } = parseFen(c.initial_fen, { mode: 'permissive' });
    const game = c.moves_iccs.reduce(
      (g, m) => g.applyMove(parseIccsMove(m)),
      GameState.start(position, { plyCap: c.ply_cap }),
    );
    const record = toGameRecord(game, {});
    const back = readGameRecord(JSON.parse(JSON.stringify(record)));
    expect(toGameRecord(back, {})).toEqual(record);
    expect([back.occurrences, back.inCheck]).toEqual([c.occurrences, c.in_check]);
  });

  it('a loaded game can be played on, with its history', () => {
    const shuffle = ['b0c2', 'b9c7', 'c2b0', 'c7b9'];
    const once = [...shuffle, ...shuffle.slice(0, 3)];
    const start = toGameRecord(GameState.start(), {});
    const game = readGameRecord({ ...start, moves_iccs: once });
    expect(game.applyMove(parseIccsMove('c7b9')).reason).toBe('repetition');
  });

  it('copies the provenance and rejects one that is not an object', () => {
    const provenance = { source: 'web-app' };
    const record = toGameRecord(GameState.start(), provenance);
    expect(record.provenance).toEqual(provenance);
    expect(record.provenance).not.toBe(provenance);
    for (const bad of [[], null, new Date(), new Map()]) {
      expect(() => toGameRecord(GameState.start(), bad as never)).toThrow(GameRecordError);
      expect(errorOf({ ...record, provenance: bad })).toMatchObject({ field: 'provenance' });
    }
  });

  it('survives hostile JSON values without other error types', () => {
    const base = JSON.stringify(toGameRecord(GameState.start(), {}));
    const patch = (from: string, to: string): unknown => JSON.parse(base.replace(from, to));
    expect(errorOf(patch('"house-v1"', '{"toString":1}'))).toBeInstanceOf(GameRecordError);
    expect(errorOf(patch('{', '{"__proto__":{},'))).toMatchObject({ field: '__proto__' });
    expect(errorOf(patch('[]', '[[["h2e2"]]]'))).toMatchObject({ field: 'moves_iccs' });
    expect(errorOf(undefined)).toMatchObject({ field: null });
    // Fields must be the record's own.
    expect(errorOf(Object.create(JSON.parse(base) as object))).toBeInstanceOf(GameRecordError);
  });
});
