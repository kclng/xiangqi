/**
 * Game state: a starting position, the moves played from it, and the result
 * under ruleset `house-v1` (docs/contract.md §4 and §5, spec §4.3).
 *
 * This is the API for playing a game. Unlike the Position functions, which are
 * board-legal only, it knows when the game is over: from then on there are no
 * legal moves and `applyMove` refuses.
 */

import type { Move } from './coords.js';
import { initialPosition } from './fen.js';
import { moveFrom, moveTo } from './internal/board.js';
import { colorFromSide, sideFromColor } from './internal/codes.js';
import { Track } from './internal/track.js';
import type { Color } from './pieces.js';
import { opposite } from './pieces.js';
import {
  MAX_FULLMOVE,
  type Position,
  boardOf,
  describeMove,
  legalMoves,
  packOrInvalid,
  positionFromBoard,
} from './position.js';
import {
  type GameReason,
  type GameResult,
  type GameStatus,
  RULESET,
  drawBy,
  winFor,
} from './status.js';

export interface GameOptions {
  /**
   * End the game as a `ply_cap` draw after this many plies, counted from the
   * starting position. For training and evaluation games only (contract §5.4);
   * null, the default, means no cap.
   */
  readonly plyCap?: number | null;
}

let fromTrack: (initial: Position, track: Track) => GameState;
let unwrap: (game: GameState) => Track;

/** An immutable game: every change returns a new GameState. */
export class GameState {
  readonly #initial: Position;
  /**
   * Shared on purpose, and never mutated once a GameState holds it: `#position`
   * wraps this track's board without copying, and `resign` and `agreeDraw` hand
   * the same track to the new game. Playing on it would corrupt all of them, so
   * code that needs to play must `clone()` it first, as `applyMove` does.
   */
  readonly #track: Track;
  readonly #position: Position;
  readonly #status: GameStatus;

  static {
    fromTrack = (initial, track) => new GameState(initial, track);
    unwrap = (game) => game.#track;
  }

  private constructor(initial: Position, track: Track, status: GameStatus = track.status) {
    this.#initial = initial;
    this.#track = track;
    this.#position = positionFromBoard(track.board);
    this.#status = status;
    Object.freeze(this);
  }

  /**
   * Start a game. The position may already be decided (contract §5.3), for
   * example a loaded checkmate. Throws RangeError for an invalid ply cap.
   */
  static start(initial: Position = initialPosition(), options: GameOptions = {}): GameState {
    const plyCap = options.plyCap ?? null;
    if (!isPlyCap(plyCap)) throw new RangeError(`invalid ply cap: ${String(plyCap)}`);
    return new GameState(initial, Track.start(boardOf(initial), plyCap));
  }

  get ruleset(): typeof RULESET {
    return RULESET;
  }

  get initialPosition(): Position {
    return this.#initial;
  }

  /** The current position. */
  get position(): Position {
    return this.#position;
  }

  /** The moves played from the initial position, oldest first (a new array). */
  get moves(): Move[] {
    return this.#track.moves.map(unpack);
  }

  /** The ply cap in force, or null for none. */
  get plyCap(): number | null {
    return this.#track.plyCap;
  }

  /** Result and reason together, narrowed to the pairings contract §4 allows. */
  get status(): GameStatus {
    return this.#status;
  }

  get result(): GameResult {
    return this.#status.result;
  }

  get reason(): GameReason | null {
    return this.#status.reason;
  }

  get isOver(): boolean {
    return this.#status.result !== 'ongoing';
  }

  /** Whether the side to move is in check. Not a status: see contract §4. */
  get inCheck(): boolean {
    return this.#track.inCheck;
  }

  /** How often the current position has occurred in this game, now included. */
  get occurrences(): number {
    return this.#track.occurrences().count;
  }

  /** The moves that may be played now, in canonical order: none once the game is over. */
  legalMoves(): Move[] {
    return this.isOver ? [] : legalMoves(this.#position);
  }

  /**
   * The game after `move`. Throws RangeError if the game is over or the move is
   * illegal, and, like `playMove`, for a Black move at fullmove 999,999, whose
   * result no FEN could hold (unreachable in a real game).
   */
  applyMove(move: Move): GameState {
    this.#assertOngoing();
    const track = this.#track.clone();
    playPacked(track, move);
    return new GameState(this.#initial, track);
  }

  /** The game after `color` resigns. Either side may resign, on either turn. */
  resign(color: Color): GameState {
    this.#assertOngoing();
    const loser = colorFromSide(sideFromColor(color));
    return new GameState(this.#initial, this.#track, winFor(opposite(loser), 'resignation'));
  }

  /** The game after both sides agree to a draw. */
  agreeDraw(): GameState {
    this.#assertOngoing();
    return new GameState(this.#initial, this.#track, drawBy('agreement'));
  }

  #assertOngoing(): void {
    if (this.isOver) {
      throw new RangeError(`the game is over: ${this.result} by ${String(this.reason)}`);
    }
  }
}

/** Package-internal: the game's track. Callers must `clone()` it before playing on it. */
export function trackOf(game: GameState): Track {
  return unwrap(game);
}

/** Contract §6: null, or an integer from 1 to 2^53 − 1. */
export function isPlyCap(value: unknown): value is number | null {
  return value === null || (Number.isSafeInteger(value) && (value as number) >= 1);
}

/**
 * Package-internal: play `moves` from `initial` on a single Track. Throws
 * RangeError at the first move that is illegal or follows the end of the game.
 */
export function replay(
  initial: Position,
  moves: readonly Move[],
  plyCap: number | null,
): GameState {
  const track = Track.start(boardOf(initial), plyCap);
  moves.forEach((move, i) => {
    if (track.status.result !== 'ongoing') {
      throw new RangeError(`move ${i + 1} follows the end of the game (${track.status.reason})`);
    }
    playPacked(track, move);
  });
  return fromTrack(initial, track);
}

function playPacked(track: Track, move: Move): void {
  const { board } = track;
  const legal: number[] = [];
  board.legal(legal);
  const m = packOrInvalid(move);
  if (!legal.includes(m)) throw new RangeError(`illegal move: ${describeMove(move)}`);
  if (colorFromSide(board.side) === 'black' && board.fullmove >= MAX_FULLMOVE) {
    throw new RangeError(`fullmove number would exceed ${MAX_FULLMOVE}`);
  }
  track.make(m);
}

function unpack(m: number): Move {
  return { from: moveFrom(m), to: moveTo(m) };
}
