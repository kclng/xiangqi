/**
 * How a game becomes the input of a neural network, and its output moves and results
 * (docs/contract.md §7). Everything is seen by the side to move: for Black, the board is
 * turned around and the colors are swapped.
 */

import { type Move, SQUARES, colorSwapSquare, isSquare } from './coords.js';
import { type GameState, trackOf } from './game.js';
import type { Color } from './pieces.js';
import { MAX_HALFMOVE, boardOf } from './position.js';
import type { GameResult } from './status.js';

/** Recorded with every network and all training data. */
export const ENCODING = 'planes-v1';

export const PLANES = 18;
/** Numbers in one position: planes, then ranks, then files. */
export const INPUT_SIZE = PLANES * SQUARES;
/** Every pair of squares: to, then from. */
export const POLICY_SIZE = SQUARES * SQUARES;

/** The other side's pieces come after the seven of the side to move. */
const TYPES = 7;
const REPEATED = 14;
const OWN_CHECKS = 15;
const THEIR_CHECKS = 16;
const HALFMOVE = 17;

/** A square as the side to move sees it, and back. */
const seenBy = (side: Color, square: number): number =>
  side === 'red' ? square : colorSwapSquare(square);

/**
 * Writes the current position into `target`, from `offset` on, so that several can share one
 * array. Throws RangeError once the game is over: the rules know its value.
 */
export function encode(
  game: GameState,
  target: Float32Array = new Float32Array(INPUT_SIZE),
  offset = 0,
): Float32Array {
  if (game.isOver) throw new RangeError('encode: the game is over');
  if (!Number.isInteger(offset) || offset < 0 || offset + INPUT_SIZE > target.length) {
    throw new RangeError(`encode: no room at ${offset}`);
  }
  const { squares, halfmove } = boardOf(game.position);
  const { sideToMove } = game.position;
  const own = sideToMove === 'red' ? 1 : -1;
  target.fill(0, offset, offset + REPEATED * SQUARES);
  for (let square = 0; square < SQUARES; square++) {
    const code = squares[square]! * own;
    if (code === 0) continue;
    const plane = code > 0 ? code - 1 : TYPES - code - 1;
    target[offset + plane * SQUARES + seenBy(sideToMove, square)] = 1;
  }
  const fill = (plane: number, value: number): void => {
    target.fill(value, offset + plane * SQUARES, offset + (plane + 1) * SQUARES);
  };
  const track = trackOf(game);
  const { count, previous } = track.occurrences();
  const checks = count > 1 ? track.alwaysChecked(previous) : { toMove: false, other: false };
  fill(REPEATED, count > 1 ? 1 : 0);
  fill(OWN_CHECKS, checks.toMove ? 1 : 0);
  fill(THEIR_CHECKS, checks.other ? 1 : 0);
  fill(HALFMOVE, halfmove / MAX_HALFMOVE);
  return target;
}

/** Where the network's policy has the move, for the side that plays it. */
export function policyIndex({ from, to }: Move, side: Color): number {
  if (!isSquare(from) || !isSquare(to)) throw new RangeError(`not a move: ${from} to ${to}`);
  return seenBy(side, to) * SQUARES + seenBy(side, from);
}

/** The move at `index`. Most of them are never legal. */
export function policyMove(index: number, side: Color): Move {
  if (!Number.isInteger(index) || index < 0 || index >= POLICY_SIZE) {
    throw new RangeError(`not a policy index: ${index}`);
  }
  return {
    from: seenBy(side, index % SQUARES),
    to: seenBy(side, Math.floor(index / SQUARES)),
  };
}

/** Where the network's value has a result: 0 if `side` won, 1 for a draw, 2 if it lost. */
export function valueIndex(result: Exclude<GameResult, 'ongoing'>, side: Color): 0 | 1 | 2 {
  if (result === 'draw') return 1;
  return (result === 'red_win') === (side === 'red') ? 0 : 2;
}
