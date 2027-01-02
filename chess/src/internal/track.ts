/**
 * Internal mutable game: a Board, the history that `chess-v1` needs, and the judging itself
 * (docs/chess-contract.md §5). Not exported from the package. As engine/src/internal/track.ts.
 *
 * GameState wraps a Track and never changes it. Code that visits many positions (record replay,
 * search) drives one Track with make and unmake instead of building a GameState for each.
 */

import { type GameStatus, ONGOING, drawBy, winFor } from '../status.js';
import {
  BISHOP,
  BLACK,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  type Side,
  WHITE,
  colorFromSide,
} from './codes.js';
import { type Board, countIndex } from './board.js';
import { fileOfSq, rankOfSq } from './geometry.js';
import { placementKey } from './placement.js';

/** Plies without a capture or pawn move that end the game (contract §5.2). */
export const FIFTY_MOVES = 100;

export class Track {
  readonly board: Board;
  readonly plyCap: number | null;
  /** Packed moves played so far. */
  readonly moves: number[];
  /** keys[i]: identity of the position after i plies (contract §4.4). */
  private readonly keys: string[];
  #status: GameStatus;

  private constructor(board: Board, plyCap: number | null, from?: Track) {
    this.board = board;
    this.plyCap = plyCap;
    if (from) {
      this.moves = [...from.moves];
      this.keys = [...from.keys];
      this.#status = from.#status;
    } else {
      this.moves = [];
      this.keys = [placementKey(board)];
      this.#status = this.judge();
    }
  }

  /** Start a game at `board`, which is copied. */
  static start(board: Board, plyCap: number | null): Track {
    return new Track(board.clone(), plyCap);
  }

  /** A copy that can take back the moves played before it, too. */
  clone(): Track {
    return new Track(this.board.clone(true), this.plyCap, this);
  }

  /** Status under the rules alone; resignation and agreement are GameState's. */
  get status(): GameStatus {
    return this.#status;
  }

  /** Whether the side to move is in check. */
  get inCheck(): boolean {
    // Chess has no perpetual check, so no history of checks is kept: only the position counts.
    return this.board.inCheck(this.board.side);
  }

  /**
   * Play a legal move and judge the result. Legality is the caller's job; the game must not be
   * over, so that no history continues past its end.
   */
  make(m: number): void {
    if (this.#status.result !== 'ongoing') throw new Error('make: the game is over');
    if (!this.tryMake(m)) throw new Error('make: the move leaves the king in check');
    this.#status = this.judge();
  }

  /**
   * For search: play a pseudo-legal move without judging the result. Returns false, changing
   * nothing, if it would leave the mover's own king in check. `status` stays "ongoing", so the
   * caller judges: first whether the side to move has a legal move (mate or stalemate), and only
   * then `judgeHistory`. The game must not be over.
   */
  tryMake(m: number): boolean {
    if (this.#status.result !== 'ongoing') throw new Error('tryMake: the game is over');
    const { board } = this;
    board.make(m);
    if (board.inCheck(-board.side as Side)) {
      board.unmake(m);
      return false;
    }
    this.moves.push(m);
    this.keys.push(placementKey(board));
    return true;
  }

  /** Take back the last move, restoring the board, counters and history exactly. */
  unmake(): void {
    const m = this.moves.pop();
    if (m === undefined) throw new Error('unmake: no move to take back');
    this.board.unmake(m);
    this.keys.pop();
    // make() and tryMake() only ever play from an ongoing game.
    this.#status = ONGOING;
  }

  /** How often the current position has occurred in this game, the current occurrence included. */
  occurrences(): number {
    const now = this.moves.length;
    const key = this.keys[now]!;
    // Nothing recurs across a capture or a pawn move, and the side to move only matches at even
    // distances. A loaded halfmove counter can reach back past ply 0.
    const oldest = Math.max(0, now - this.board.halfmove);
    let count = 1;
    for (let i = now - 2; i >= oldest; i -= 2) if (this.keys[i] === key) count++;
    return count;
  }

  /** Judge the current position, in the order of contract §5.2. */
  private judge(): GameStatus {
    const { board } = this;
    if (!board.hasLegalMove()) {
      return this.inCheck
        ? winFor(colorFromSide(-board.side as Side), 'checkmate')
        : drawBy('stalemate');
    }
    return this.judgeHistory();
  }

  /**
   * The rules after mate and stalemate (contract §5.2, 2 to 5). Only for a side to move that has
   * a legal move: without one, the game is mate or stalemate whatever this says, as in `judge`.
   */
  judgeHistory(): GameStatus {
    const { board, moves } = this;
    if (insufficientMaterial(board)) return drawBy('insufficient_material');
    if (this.occurrences() >= 3) return drawBy('repetition');
    if (board.halfmove >= FIFTY_MOVES) return drawBy('fifty_moves');
    if (this.plyCap !== null && moves.length >= this.plyCap) return drawBy('ply_cap');
    return ONGOING;
  }
}

/**
 * Too few pieces for either side to mate (contract §5.2): kings alone, with one knight or bishop,
 * or with only bishops, all on squares of one color. Two knights play on.
 */
export function insufficientMaterial(board: Board): boolean {
  const count = (type: number): number =>
    board.counts[countIndex(WHITE, type)]! + board.counts[countIndex(BLACK, type)]!;
  if (count(PAWN) + count(ROOK) + count(QUEEN) > 0) return false;
  const knights = count(KNIGHT);
  const bishops = count(BISHOP);
  if (knights + bishops <= 1) return true;
  if (knights > 0) return false;
  let colors = 0;
  const squares = board.squares;
  for (let sq = 0; sq < squares.length; sq++) {
    if (Math.abs(squares[sq]!) === BISHOP) colors |= 1 << ((fileOfSq(sq) + rankOfSq(sq)) % 2);
  }
  return colors !== 3;
}
