import { describe, expect, it } from 'vitest';
import {
  ENCODING,
  GameState,
  INPUT_SIZE,
  POLICY_SIZE,
  encode,
  formatIccsMove,
  initialPosition,
  parseFen,
  parseIccsMove,
  parseSquare,
  policyIndex,
  policyMove,
  valueIndex,
} from '../src/index.js';
import { type EncodingFixture, loadFixture } from './fixtures.js';

const fixture = loadFixture<EncodingFixture>('encoding', 'xiangqi-fixtures/encoding');

const play = (c: EncodingFixture['cases'][number]): GameState =>
  c.moves_iccs.reduce(
    (game, move) => game.applyMove(parseIccsMove(move)),
    GameState.start(parseFen(c.initial_fen).position),
  );

describe('encoding (contract §7, shared/fixtures/encoding.json)', () => {
  it('is the version of the fixtures', () => {
    expect(fixture.encoding).toBe(ENCODING);
  });

  it.each(fixture.cases)('$id', (c) => {
    const game = play(c);
    const expected = new Float32Array(INPUT_SIZE);
    for (const i of c.ones) expected[i] = 1;
    expected.fill(c.repeated ? 1 : 0, 14 * 90, 15 * 90);
    expected.fill(c.own_checks ? 1 : 0, 15 * 90, 16 * 90);
    expected.fill(c.their_checks ? 1 : 0, 16 * 90, 17 * 90);
    expected.fill(c.halfmove / 120, 17 * 90);
    expect(encode(game)).toEqual(expected);

    const squares = c.pieces.flatMap((names, plane) =>
      names.map((name) => plane * 90 + parseSquare(name)),
    );
    expect(squares.sort((a, b) => a - b)).toEqual(c.ones);

    const side = game.position.sideToMove;
    const policy = game.legalMoves().map((m) => [formatIccsMove(m), policyIndex(m, side)]);
    expect(Object.fromEntries(policy)).toEqual(c.policy);
  });

  it.each(fixture.values)('value: $id', ({ result, side, index }) => {
    expect(valueIndex(result, side)).toBe(index);
  });

  it('gives every pair of squares its own index, and back', () => {
    for (const side of ['red', 'black'] as const) {
      for (let i = 0; i < POLICY_SIZE; i++) {
        if (policyIndex(policyMove(i, side), side) !== i) expect.fail(`${side} ${i}`);
      }
    }
  });

  it('writes into a shared array without touching its neighbors', () => {
    const game = GameState.start(initialPosition());
    const batch = new Float32Array(3 * INPUT_SIZE).fill(9);
    expect(encode(game, batch, INPUT_SIZE)).toBe(batch);
    expect(batch.slice(INPUT_SIZE, 2 * INPUT_SIZE)).toEqual(encode(game));
    expect(batch.slice(0, INPUT_SIZE).every((x) => x === 9)).toBe(true);
    expect(batch.slice(2 * INPUT_SIZE).every((x) => x === 9)).toBe(true);
  });

  it('refuses what makes no sense', () => {
    const game = GameState.start(initialPosition());
    expect(() => encode(game.resign('red'))).toThrow(RangeError);
    for (const offset of [-1, 0.5, 1]) {
      expect(() => encode(game, new Float32Array(INPUT_SIZE), offset)).toThrow(RangeError);
    }
    for (const index of [-1, 0.5, POLICY_SIZE]) {
      expect(() => policyMove(index, 'red')).toThrow(RangeError);
    }
    expect(() => policyIndex({ from: 90, to: 0 }, 'red')).toThrow(RangeError);
  });
});
