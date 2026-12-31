/**
 * The two simplest opponents. They are yardsticks more than players; `search` is the
 * stronger one. Both take their randomness from the caller, so games can be repeated.
 */

import type { Move } from './coords.js';
import type { GameState } from './game.js';
import { MATERIAL } from './internal/evaluate.js';
import { codeFromPiece } from './internal/codes.js';

/** Numbers from 0 (included) to 1 (excluded), like `Math.random`. */
export type Random = () => number;

/** Any legal move, all equally likely. Throws RangeError if the game is over. */
export function randomMove(game: GameState, random: Random): Move {
  return choose(game.legalMoves(), random);
}

/**
 * A move that wins at once, or else captures the most valuable piece, without a thought
 * for the reply. Equally good moves are equally likely. Throws RangeError if the game is
 * over.
 */
export function greedyMove(game: GameState, random: Random): Move {
  let best: Move[] = [];
  let most = -Infinity;
  for (const move of game.legalMoves()) {
    const worth = worthOf(game, move);
    if (worth > most) {
      most = worth;
      best = [];
    }
    if (worth === most) best.push(move);
  }
  return choose(best, random);
}

function worthOf(game: GameState, move: Move): number {
  const { result } = game.applyMove(move);
  if (result === (game.position.sideToMove === 'red' ? 'red_win' : 'black_win')) return Infinity;
  const captured = game.position.pieceAt(move.to);
  return captured ? MATERIAL[Math.abs(codeFromPiece(captured))]! : 0;
}

function choose(moves: readonly Move[], random: Random): Move {
  if (moves.length === 0) throw new RangeError('no move to choose: the game is over');
  const move = moves[Math.floor(random() * moves.length)];
  if (!move) throw new RangeError('random() must return at least 0 and less than 1');
  return move;
}
