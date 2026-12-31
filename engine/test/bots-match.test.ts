import { describe, expect, it } from 'vitest';
import { GameState, type Move, greedyMove, randomMove, search } from '../src/index.js';
import { rng } from './rng.js';

type Bot = (game: GameState, random: () => number) => Move;
const depth =
  (n: number): Bot =>
  (game) =>
    search(game, { depth: n }).move;

/** Points for `a` (1 a win, half a draw) over games with alternating colors and random openings. */
function match(a: Bot, b: Bot, games: number, seed: number): number {
  const random = rng(seed);
  let points = 0;
  for (let i = 0; i < games; i++) {
    const aSide = i % 2 === 0 ? 'red' : 'black';
    let game = GameState.start(undefined, { plyCap: 300 });
    for (let ply = 0; ply < 4; ply++) game = game.applyMove(randomMove(game, random));
    while (!game.isOver) {
      const bot = game.position.sideToMove === aSide ? a : b;
      game = game.applyMove(bot(game, random)); // throws if the move is illegal
    }
    if (game.result === 'draw') points += 0.5;
    else if ((game.result === 'red_win') === (aSide === 'red')) points += 1;
  }
  return points;
}

// Seeded, so the results are the same on every run. The margins are wide on purpose: this
// catches a bot that has become much worse, and is no measure of strength.
describe('each bot clearly beats the one below it', () => {
  it.each([
    ['greedy', 'random', greedyMove, randomMove, 10, 8],
    ['depth 1', 'greedy', depth(1), greedyMove, 10, 8],
    ['depth 3', 'depth 1', depth(3), depth(1), 4, 3],
  ])(
    '%s against %s',
    (_a, _b, a, b, games, least) => {
      expect(match(a, b, games, 5)).toBeGreaterThanOrEqual(least);
    },
    30_000,
  );
});
