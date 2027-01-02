/**
 * How a network bot picks its move from what the network says. No ONNX Runtime here, so that
 * `evaluation/` can play it in the same way, and the tests need no network.
 */

import { type GameState, type Move, type Random, policyIndex } from '@xiangqi/engine';

/**
 * The bots with a network, by the id of their network in `models/manifest.json`. Their names
 * and ratings are in `bots.ts`, as for all others. `temperature` is for `networkMove`: without
 * any chance, every game from the same moves would be the same.
 */
export const NETWORK_BOTS = {
  'net-first': { temperature: 0.5 },
} as const;

export type NetworkBotId = keyof typeof NETWORK_BOTS;
export const isNetworkBot = (bot: string): bot is NetworkBotId => Object.hasOwn(NETWORK_BOTS, bot);

/**
 * A legal move, with a chance that grows with the network's number for it: in proportion to
 * `exp(number / temperature)`. At 1 these are the network's own chances, lower ones favor its
 * favorite more. At 0 it always takes the favorite, the first of equal ones.
 */
export function networkMove(
  game: GameState,
  policy: ArrayLike<number>,
  temperature: number,
  random: Random,
): Move {
  if (!(temperature >= 0 && temperature < Infinity)) {
    throw new RangeError(`invalid temperature: ${temperature}`);
  }
  const side = game.position.sideToMove;
  const moves = game.legalMoves();
  if (moves.length === 0) throw new RangeError('no move to choose: the game is over');
  const numbers = moves.map((move) => {
    const value = policy[policyIndex(move, side)];
    if (value === undefined || !Number.isFinite(value))
      throw new Error('the network gave no number');
    return value;
  });
  const most = Math.max(...numbers);
  if (temperature === 0) return moves[numbers.indexOf(most)]!;
  // From the largest, so that nothing becomes infinite.
  const weights = numbers.map((value) => Math.exp((value - most) / temperature));
  let left = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [i, weight] of weights.entries()) {
    left -= weight;
    if (left < 0) return moves[i]!;
  }
  // Only if rounding left a little at the end.
  return moves[numbers.indexOf(most)]!;
}
