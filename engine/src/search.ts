/** Alpha-beta search: the public side of internal/alphabeta.ts. */

import type { Move } from './coords.js';
import { type GameState, trackOf } from './game.js';
import { greedyMove } from './bots.js';
import { AlphaBeta, FORCED, type Line, WIN } from './internal/alphabeta.js';
import { evaluate } from './internal/evaluate.js';
import { boardOf } from './position.js';
import { moveFrom, moveTo, packMove } from './internal/board.js';
import type { Random } from './random.js';

/** The score of a game that is already won. A win in n plies scores n less. */
export const WIN_SCORE = WIN;
/** Whether a score is a forced win or loss, `WIN_SCORE - Math.abs(score)` plies away. */
export const isForced = (score: number): boolean => Math.abs(score) >= FORCED;
export const MAX_SEARCH_DEPTH = 64;
/** Ten soldiers: close to random play, short of forced wins and losses. */
export const MAX_TEMPERATURE = 1000;

export interface SearchOptions {
  /**
   * How many plies to look ahead, 1 to 64. Exchanges and checks are followed further.
   * Each ply takes about 5 times as long as the one before, so a large depth never
   * finishes: it only makes sense with `shouldStop`.
   */
  readonly depth: number;
  /**
   * Looked at before each depth from 2 on, and every 1,024 positions. Once it returns
   * true, the search ends with the result of the last depth it finished. Normal positions
   * finish depth 1 before the first look. Absurd ones can take minutes there, and then the
   * result is depth 0: the greedy bot's move.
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
  /**
   * Needed with a temperature above 0. Use `randomFor` to be able to repeat the choice.
   * Numbers outside 0 (included) to 1 (excluded) throw RangeError.
   */
  readonly random?: Random;
}

export interface SearchResult {
  readonly move: Move;
  /**
   * For the side to move, in hundredths of a soldier; 0 is even. A forced win in n plies
   * is `WIN_SCORE - n`, a forced loss `n - WIN_SCORE`; `isForced` tells them apart from
   * evaluations.
   */
  readonly score: number;
  /**
   * The score that a search to one ply less would give, or after a stop that of the depth
   * before. The same as `score` at depth 0 or 1. With a temperature, both are of the move
   * that was chosen at their depth.
   */
  readonly shallow: number;
  /**
   * The depth finished. Less than asked for after a stop, when the game is decided by
   * force, or with only one legal move: that one is played at depth 1, so its score is
   * shallow. 0 if stopped before depth 1 was finished: then the score is the evaluation
   * of the position as it stands.
   */
  readonly depth: number;
  /** Positions visited, at all depths together and including the exchanges followed. */
  readonly nodes: number;
  /**
   * The best play found for both sides, starting with `move`. It ends where the score was
   * taken: at the end of the game or in a quiet position, before, at or after `depth`.
   */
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
      bonus.set(packMove(from, to), temperature * gumbel(random!));
    }
  }
  const engine = new AlphaBeta(trackOf(game).clone(), shouldStop, bonus);
  let best = engine.iterate(1);
  if (!best) {
    const move = greedyMove(game, () => 0);
    const score = evaluate(boardOf(game.position));
    return { move, score, shallow: score, depth: 0, nodes: engine.nodes, line: [move] };
  }
  let depth = 1;
  let shallow = best.score;
  while (depth < limit && !onlyMove && !isSettled(best, depth) && !shouldStop()) {
    const line = engine.iterate(depth + 1);
    if (!line) break;
    shallow = best.score;
    best = line;
    depth++;
  }
  // Decided before the limit, so a ply less changes nothing.
  if (depth < limit && isSettled(best, depth)) shallow = best.score;
  const line = best.moves.map((m): Move => ({ from: moveFrom(m), to: moveTo(m) }));
  // Adding 0 turns -0 into 0.
  return {
    move: line[0]!,
    score: best.score + 0,
    shallow: shallow + 0,
    depth,
    nodes: engine.nodes,
    line,
  };
}

/** Whether the game is decided by force within `depth`: looking further changes nothing. */
const isSettled = ({ score }: Line, depth: number): boolean => WIN - Math.abs(score) <= depth;

/**
 * A random number with the Gumbel distribution. Adding one, times the temperature, to every
 * score and taking the highest sum chooses exactly as described at `temperature` (the
 * "Gumbel-max trick"). So one search does, without the exact score of every move.
 */
function gumbel(random: Random): number {
  const u = random();
  if (!(u >= 0 && u < 1)) {
    throw new RangeError('random() must return at least 0 and less than 1');
  }
  // At most 37, so times the highest temperature it stays far below a forced win.
  return -Math.log(-Math.log(u || Number.MIN_VALUE));
}
