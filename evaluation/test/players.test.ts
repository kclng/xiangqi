import { POLICY_SIZE, GameState, parseFen, parseIccsMove, policyIndex } from '@xiangqi/engine';
import { describe, expect, it } from 'vitest';
import { think } from '../../web/src/brain.js';
import { APP_BOTS, searcher } from '../src/players.ts';
import { networkMove } from '../../web/src/network.ts';

const start = GameState.start();
const afterMoves = (...moves: string[]): GameState =>
  moves.reduce((game, move) => game.applyMove(parseIccsMove(move)), start);

describe('the bots to measure with', () => {
  it.each(['beginner', 'easy', 'medium'] as const)('code-%s plays as in the app', (bot) => {
    for (const game of [start, afterMoves('h2e2', 'h9g7'), afterMoves('b2b9', 'a9b9')]) {
      for (let seed = 0; seed < 8; seed++) {
        const move = searcher(APP_BOTS[`code-${bot}`])(game, seed);
        expect(move).toEqual(think(bot, game, seed, () => false).move);
      }
    }
  });

  it('has the settings of the app for the two slow ones as well', () => {
    // With few pieces, or it would take long.
    const game = GameState.start(parseFen('3k1a3/4a4/9/p8/9/9/P8/9/4A4/3AK4 w - - 0 1').position);
    for (const bot of ['hard', 'veryhard'] as const) {
      const settings = APP_BOTS[`code-${bot}`];
      expect(settings.depth).toBe(think(bot, game, 1, () => false).depth);
      for (let seed = 0; seed < 8; seed++) {
        const { move } = think(bot, game, seed, () => false);
        expect(searcher(settings)(game, seed)).toEqual(move);
      }
    }
  });

  it('looks one move deeper as often as the settings say', () => {
    const settings = { temperature: 0, random: 0, greedy: 0 };
    // Here, one move more changes the choice.
    const fen = '1nbakab1r/9/r5nc1/p1p1p1p1p/7C1/P8/1cP1P1P1P/6C2/9/RNBAKABNR w - - 8 5';
    const game = GameState.start(parseFen(fen).position);
    const moves = (depth: number): string[] =>
      Array.from({ length: 200 }, (_, seed) =>
        JSON.stringify(searcher({ ...settings, depth })(game, seed)),
      );
    const [one, two] = [moves(1)[0]!, moves(2)[0]!];
    expect(two).not.toBe(one);
    const deeper = moves(1.25).filter((move) => move === two).length;
    expect(deeper).toBeGreaterThan(30);
    expect(deeper).toBeLessThan(70);
  });

  it('refuses settings that make no sense', () => {
    const fine = { depth: 1, temperature: 5, random: 0, greedy: 0 };
    for (const wrong of [{ depth: 0 }, { random: 2 }, { random: 0.6, greedy: 0.6 }]) {
      expect(() => searcher({ ...fine, ...wrong })).toThrow(RangeError);
    }
  });
});

// As the benchmark plays a network: the same function as the app, at temperature 0.
describe('the move that a network likes most', () => {
  it('is a legal one, also for Black', () => {
    for (const [game, name] of [
      [start, 'h2e2'],
      [afterMoves('h2e2'), 'h9g7'],
    ] as const) {
      const move = parseIccsMove(name);
      const policy = new Float32Array(POLICY_SIZE).fill(5);
      for (const legal of game.legalMoves()) {
        policy[policyIndex(legal, game.position.sideToMove)] = -3;
      }
      policy[policyIndex(move, game.position.sideToMove)] = -2;
      expect(networkMove(game, policy, 0, () => 0.5)).toEqual(move);
    }
  });

  it('is not made up if the network gives no numbers', () => {
    for (const wrong of [NaN, Infinity]) {
      const policy = new Float32Array(POLICY_SIZE).fill(wrong);
      expect(() => networkMove(start, policy, 0, () => 0.5)).toThrow('no number');
    }
  });
});
