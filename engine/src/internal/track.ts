/**
 * Internal mutable game: a Board, the history that `house-v1` needs, and the
 * adjudication itself (docs/contract.md §5). Not exported from the package.
 *
 * GameState wraps a Track and never changes it. Code that visits many
 * positions (record replay, search) drives one Track with make/unmake instead of building a GameState for every position.
 */

import { type GameStatus, ONGOING, drawBy, winFor } from '../status.js';
import type { Board } from './board.js';
import { type Side, colorFromSide } from './codes.js';
import { placementKey } from './placement.js';

/** Plies without a capture that end the game (contract §5.2). */
const NO_CAPTURE_LIMIT = 120;

export class Track {
  readonly board: Board;
  readonly plyCap: number | null;
  /** Packed moves played so far. */
  readonly moves: number[];
  /** keys[i]: identity of the position after i plies (contract §5.1). */
  private readonly keys: string[];
  /** checks[i]: whether the side to move after i plies is in check. */
  private readonly checks: boolean[];
  /** Per move, what unmake needs: the captured code and the halfmove counter before it. */
  private readonly undo: { captured: number; halfmove: number }[];
  #status: GameStatus;

  private constructor(
    board: Board,
    plyCap: number | null,
    from?: { track: Track; status: GameStatus },
  ) {
    this.board = board;
    this.plyCap = plyCap;
    if (from) {
      this.moves = [...from.track.moves];
      this.keys = [...from.track.keys];
      this.checks = [...from.track.checks];
      this.undo = [...from.track.undo];
      this.#status = from.status;
    } else {
      this.moves = [];
      this.keys = [placementKey(board)];
      this.checks = [board.inCheck(board.side)];
      this.undo = [];
      this.#status = this.judge();
    }
  }

  /** Start a game at `board`, which is copied. */
  static start(board: Board, plyCap: number | null): Track {
    return new Track(board.clone(), plyCap);
  }

  clone(): Track {
    return new Track(this.board.clone(), this.plyCap, { track: this, status: this.#status });
  }

  /** Status under the rules alone; resignation and agreement are GameState's. */
  get status(): GameStatus {
    return this.#status;
  }

  /** Whether the side to move is in check. */
  get inCheck(): boolean {
    return this.checks[this.moves.length]!;
  }

  /**
   * Play a legal move and judge the result. Legality is the caller's job; the
   * game must not be over, so that no history continues past its end.
   */
  make(m: number): void {
    if (this.#status.result !== 'ongoing') throw new Error('make: the game is over');
    if (!this.tryMake(m)) throw new Error('make: the move leaves the general in check');
    this.#status = this.judge();
  }

  /**
   * For search: play a pseudo-legal move without judging the result. Returns false,
   * changing nothing, if it would leave the mover's own general in check. `status`
   * stays "ongoing": ask `judgeHistory`, and treat having no legal move as lost.
   */
  tryMake(m: number): boolean {
    const { board } = this;
    const { halfmove } = board;
    const captured = board.make(m);
    if (board.inCheck(-board.side as Side)) {
      board.unmake(m, captured, halfmove);
      return false;
    }
    this.moves.push(m);
    this.undo.push({ captured, halfmove });
    this.keys.push(placementKey(board));
    this.checks.push(board.inCheck(board.side));
    return true;
  }

  /** Take back the last move, restoring the board, counters and history exactly. */
  unmake(): void {
    const m = this.moves.pop();
    const u = this.undo.pop();
    if (m === undefined || !u) throw new Error('unmake: no move to take back');
    this.board.unmake(m, u.captured, u.halfmove);
    this.keys.pop();
    this.checks.pop();
    // make() and tryMake() only ever play from an ongoing game.
    this.#status = ONGOING;
  }

  /**
   * How often the current position has occurred in this game, the current
   * occurrence included, and the ply of the occurrence before it (-1 if none).
   */
  occurrences(): { count: number; previous: number } {
    const now = this.moves.length;
    const key = this.keys[now]!;
    // Nothing recurs across a capture, and the side to move only matches at
    // even distances. A loaded halfmove counter can reach back past ply 0.
    const oldest = Math.max(0, now - this.board.halfmove);
    let count = 1;
    let previous = -1;
    for (let i = now - 2; i >= oldest; i -= 2) {
      if (this.keys[i] !== key) continue;
      if (previous < 0) previous = i;
      count++;
    }
    return { count, previous };
  }

  /** Judge the current position, highest precedence first (contract §5.3, §5.4). */
  private judge(): GameStatus {
    const { board } = this;
    if (!board.hasLegalMove()) {
      const winner = colorFromSide(-board.side as Side);
      return winFor(winner, this.inCheck ? 'checkmate' : 'stalemate');
    }
    return this.judgeHistory();
  }

  /** The rules that look at the game so far. A side without a legal move comes before them. */
  judgeHistory(): GameStatus {
    const { board, moves } = this;
    const { count, previous } = this.occurrences();
    if (count >= 3) return this.judgeRepetition(previous);
    if (board.halfmove >= NO_CAPTURE_LIMIT) return drawBy('no_capture');
    if (this.plyCap !== null && moves.length >= this.plyCap) return drawBy('ply_cap');
    return ONGOING;
  }

  /** A third occurrence, with the second at ply `second` (contract §5.1). */
  private judgeRepetition(second: number): GameStatus {
    const { toMove, other } = this.alwaysChecked(second);
    if (toMove === other) return drawBy('repetition');
    const winner = other ? this.board.side : (-this.board.side as Side);
    return winFor(colorFromSide(winner), 'perpetual_check');
  }

  /** Whether the side to move, and the other one, gave check with every move since ply `since`. */
  alwaysChecked(since: number): { toMove: boolean; other: boolean } {
    const now = this.moves.length;
    // The move that led to ply i gave check if the side to move there is in
    // check. The side not to move now played the moves that led to now, now-2, …
    let toMove = true;
    let other = true;
    for (let i = now; i > since; i -= 2) other &&= this.checks[i]!;
    for (let i = now - 1; i > since; i -= 2) toMove &&= this.checks[i]!;
    return { toMove, other };
  }
}
