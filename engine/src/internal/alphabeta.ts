/**
 * Alpha-beta search on a Track, with iterative deepening. Internal: `search.ts`
 * is the public side.
 *
 * Deterministic: the same game, depth and bonuses always give the same move and score.
 */

import { moveFrom, moveTo } from './board.js';
import { MATERIAL, evaluate, gain } from './evaluate.js';
import type { Track } from './track.js';
import { sideFromColor } from './codes.js';

/** The score of a won game, less one for every ply until it is won. */
export const WIN = 100_000;
/** Scores beyond this are forced wins or losses rather than evaluations. */
export const FORCED = WIN - 10_000;

/** How many nodes to search between two looks at `shouldStop`. */
const POLL = 1024;

const STOPPED = Symbol('stopped');

export interface Line {
  readonly score: number;
  /** Packed moves, best play for both sides. Never empty. */
  readonly moves: readonly number[];
}

export class AlphaBeta {
  nodes = 0;
  readonly #track: Track;
  readonly #shouldStop: () => boolean;
  readonly #bonus: ReadonlyMap<number, number>;
  /** Per ply from the root: two quiet moves that recently refuted a sibling position. */
  readonly #killers: [number, number][] = [];
  /** By packed move: how often a quiet move cut the search short, weighted by depth. */
  readonly #history = new Int32Array(90 << 7);
  /** The best line of the last finished iteration, tried first in the next one. */
  #previous: readonly number[] = [];
  #polling = false;

  /**
   * `track` is played on and restored, except after a stop: then throw it away.
   * `bonus` is added to the scores of the first moves when choosing between them, by
   * packed move. It does not affect forced wins and losses, or the score returned.
   */
  constructor(
    track: Track,
    shouldStop: () => boolean,
    bonus: ReadonlyMap<number, number> = new Map(),
  ) {
    this.#track = track;
    this.#shouldStop = shouldStop;
    this.#bonus = bonus;
  }

  /** Search `depth` plies. Null if stopped, which cannot happen at depth 1. */
  iterate(depth: number): Line | null {
    this.#polling = depth > 1;
    const moves: number[] = [];
    try {
      const score = this.#root(depth, moves);
      this.#previous = moves;
      return { score, moves };
    } catch (error) {
      if (error === STOPPED) return null;
      throw error;
    }
  }

  /** The score of the best first move, bonus included in the choice but not in the score. */
  #root(depth: number, line: number[]): number {
    this.nodes++;
    const { board } = this.#track;
    const { side } = board;
    const standing = evaluate(board);
    const first = this.#previous[0] ?? 0;
    const moves: number[] = [];
    board.pseudoLegal(moves);
    const order = this.#order(moves, 0, first, false);
    const rest: number[] = [];
    let best = -WIN;
    let bestWithBonus = -Infinity;
    for (let i = 0; i < moves.length; i++) {
      const m = pick(moves, order, i);
      const next = standing + gain(board, side, moveFrom(m), moveTo(m));
      if (!this.#track.tryMake(m)) continue;
      const bonus = this.#bonus.get(m) ?? 0;
      // Lower scores than this cannot win the choice, so they need not be exact.
      const alpha = Math.max(-WIN, bestWithBonus - Math.max(bonus, 0));
      const score = -this.#visit(depth - 1, 1, -WIN, -alpha, -next, rest, m === first);
      this.#track.unmake();
      const withBonus = Math.abs(score) >= FORCED ? score : score + bonus;
      if (withBonus <= bestWithBonus) continue;
      best = score;
      bestWithBonus = withBonus;
      line.length = 0;
      line.push(m, ...rest);
    }
    return best;
  }

  /**
   * The score of the current position for the side to move, at least `alpha` and at
   * most `beta` as far as it matters. `standing` is its evaluation; `line` receives
   * the best moves; `onPrevious` says whether #previous led here.
   *
   * With no depth left, it goes on with captures only ("quiescence"), and with every
   * move when in check, so that no exchange or check is cut off half way.
   */
  #visit(
    depth: number,
    ply: number,
    alpha: number,
    beta: number,
    standing: number,
    line: number[],
    onPrevious: boolean,
  ): number {
    this.nodes++;
    if (this.#polling && this.nodes % POLL === 0 && this.#shouldStop()) throw STOPPED;
    const track = this.#track;
    const { board, inCheck } = track;
    line.length = 0;

    const { result } = track.judgeHistory();
    if (result !== 'ongoing' && board.hasLegalMove()) {
      if (result === 'draw') return 0;
      const won = sideFromColor(result === 'red_win' ? 'red' : 'black') === board.side;
      return won ? WIN - ply : ply - WIN;
    }

    const quiescent = depth <= 0;
    let best = ply - WIN; // no legal move: checkmate and stalemate both lose
    if (quiescent && !inCheck) {
      best = standing;
      if (best >= beta) return best;
      if (best > alpha) alpha = best;
    }

    const first = onPrevious ? (this.#previous[ply] ?? 0) : 0;
    const moves: number[] = [];
    board.pseudoLegal(moves);
    const order = this.#order(moves, ply, first, quiescent && !inCheck);
    const rest: number[] = [];
    const { side } = board;
    for (let i = 0; i < moves.length; i++) {
      const m = pick(moves, order, i);
      if (order[i]! < 0) break; // only moves to skip are left
      const next = standing + gain(board, side, moveFrom(m), moveTo(m));
      const quiet = board.squares[moveTo(m)] === 0;
      if (!track.tryMake(m)) continue;
      const score = -this.#visit(depth - 1, ply + 1, -beta, -alpha, -next, rest, m === first);
      track.unmake();
      if (score <= best) continue;
      best = score;
      if (score <= alpha) continue;
      alpha = score;
      line.length = 0;
      line.push(m, ...rest);
      if (score >= beta) {
        if (quiet && depth > 0) this.#remember(m, ply, depth);
        break;
      }
    }
    return best;
  }

  /** A number per move, highest first to try; negative for moves to leave out. */
  #order(moves: readonly number[], ply: number, first: number, capturesOnly: boolean): number[] {
    const { squares } = this.#track.board;
    const killers = this.#killers[ply];
    return moves.map((m) => {
      if (m === first) return 3e9;
      const victim = MATERIAL[Math.abs(squares[moveTo(m)]!)]!;
      // Most valuable victim first, then least valuable attacker.
      if (victim > 0) return 2e9 + victim * 16 - Math.abs(squares[moveFrom(m)]!);
      if (capturesOnly) return -1;
      if (m === killers?.[0]) return 1e9 + 1;
      if (m === killers?.[1]) return 1e9;
      return Math.min(this.#history[m]!, 1e9 - 1);
    });
  }

  #remember(m: number, ply: number, depth: number): void {
    const killers = (this.#killers[ply] ??= [0, 0]);
    if (killers[0] !== m) {
      killers[1] = killers[0];
      killers[0] = m;
    }
    this.#history[m]! += depth * depth;
  }
}

/** Swap the best move not tried yet to place `i`; the earliest one, if several are equal. */
function pick(moves: number[], order: number[], i: number): number {
  let best = i;
  for (let j = i + 1; j < moves.length; j++) if (order[j]! > order[best]!) best = j;
  const m = moves[best]!;
  const value = order[best]!;
  moves[best] = moves[i]!;
  order[best] = order[i]!;
  moves[i] = m;
  order[i] = value;
  return m;
}
