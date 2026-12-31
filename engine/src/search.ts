/** Alpha-beta search: the public side of internal/alphabeta.ts. */

import type { Move } from './coords.js';
import { type GameState, trackOf } from './game.js';
import { AlphaBeta, type Line, WIN } from './internal/alphabeta.js';
import { moveFrom, moveTo, packMove } from './internal/board.js';
import type { Random } from './random.js';

/** The score of a game that is already won. A win in n plies scores n less. */
export const WIN_SCORE = WIN;
export const MAX_SEARCH_DEPTH = 64;
/** Ten soldiers: close to random play, short of forced wins and losses. */
export const MAX_TEMPERATURE = 1000;

export interface SearchOptions {
  /** How many plies to look ahead, 1 to 64. Exchanges and checks are followed further. */
  readonly depth: number;
  /**
   * Looked at regularly (before each depth, and about every 1,000 positions). Once it returns true, the search
   * ends with the result of the last depth it finished. Depth 1 is always finished, so
   * there is always a move. That takes well under a millisecond in normal positions, but
   * can take seconds in absurd ones, so a strict time limit needs a way to kill the search.
   */
  readonly shouldStop?: () => boolean;
  /**
   * How freely to choose between moves, in hundredths of a soldier. 0, the default,
   * always plays the best move. Otherwise a move is chosen with a probability
   * proportional to `exp(score / temperature)`: at 20, a move that is 20 worse than
   * another is chosen about a third (1/e) as often. A forced win is never passed up, and
   * a forced loss never chosen while there is something else.
   */
  readonly temperature?: number;
  /** Needed with a temperature above 0. Use `randomFor` to be able to repeat the choice. */
  readonly random?: Random;
}

export interface SearchResult {
  readonly move: Move;
  /**
   * For the side to move, in hundredths of a soldier; 0 is even. A forced win in n plies
   * is `WIN_SCORE - n`, a forced loss `n - WIN_SCORE`.
   */
  readonly score: number;
  /**
   * The depth finished. Less than asked for after a stop, when the game is decided by
   * force, or with only one legal move: that one is played at depth 1, so its score is
   * shallow.
   */
  readonly depth: number;
  /** Positions visited. */
  readonly nodes: number;
  /** The best play found for both sides, starting with `move`. */
  readonly line: readonly Move[];
}

/**
 * Find a move by looking `depth` plies ahead. It knows the whole game so far, so it
 * plays for and against repetition, perpetual check and the no-capture draw.
 *
 * Deterministic: without a stop, the same game and options always give the same result,
 * given the same random numbers.
 * Throws RangeError if the game is over or an option is invalid.
 */
export function search(game: GameState, options: SearchOptions): SearchResult {
  const { depth: limit, shouldStop = () => false, temperature = 0, random } = options;
  if (game.isOver) throw new RangeError('search: the game is over');
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SEARCH_DEPTH) {
    throw new RangeError(`invalid search depth: ${limit}`);
  }
  if (!(temperature >= 0 && temperature <= MAX_TEMPERATURE)) {
    throw new RangeError(`invalid temperature: ${temperature}`);
  }
  if (temperature > 0 && !random) throw new RangeError('a temperature needs random numbers');
  const moves = game.legalMoves();
  const onlyMove = moves.length === 1;
  const bonus = new Map<number, number>();
  if (temperature > 0) {
    for (const { from, to } of moves) {
      bonus.set(packMove(from, to), Math.round(temperature * gumbel(random!)));
    }
  }
  const engine = new AlphaBeta(trackOf(game).clone(), shouldStop, bonus);
  let best = engine.iterate(1)!;
  let depth = 1;
  while (depth < limit && !onlyMove && !isSettled(best, depth) && !shouldStop()) {
    const line = engine.iterate(depth + 1);
    if (!line) break;
    best = line;
    depth++;
  }
  const line = best.moves.map((m): Move => ({ from: moveFrom(m), to: moveTo(m) }));
  // Adding 0 turns -0 into 0.
  return { move: line[0]!, score: best.score + 0, depth, nodes: engine.nodes, line };
}

/** Whether the game is decided by force within `depth`: looking further changes nothing. */
const isSettled = ({ score }: Line, depth: number): boolean => WIN - Math.abs(score) <= depth;

/**
 * A random number with the Gumbel distribution. Adding one, times the temperature, to every
 * score and taking the highest sum chooses exactly as described at `temperature` (the
 * "Gumbel-max trick"). So one search does, without the exact score of every move.
 */
const gumbel = (random: Random): number => -Math.log(-Math.log(random() || Number.MIN_VALUE));
