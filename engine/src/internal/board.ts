/**
 * Internal mutable board used by move generation, legality checks and perft.
 * Not exported from the package: callers use the immutable Position.
 *
 * Moves are packed integers: from | (to << 7). Squares are 0..89 (< 128).
 */

import { SQUARES } from '../coords.js';
import type { Side } from './codes.js';
import {
  ADVISOR,
  BLACK,
  CANNON,
  CHARIOT,
  ELEPHANT,
  GENERAL,
  HORSE,
  RED,
  SOLDIER,
  sideIndex,
} from './codes.js';
import {
  ADVISOR_STEPS,
  ELEPHANT_MOVES,
  GENERAL_STEPS,
  HORSE_ATTACKERS,
  HORSE_MOVES,
  RAYS,
  VERTICAL_DIRS,
  fileOfSq,
  inPalace,
  isAdvisorPoint,
  onRedSide,
  rankOfSq,
  soldierCrossed,
} from './geometry.js';

export const packMove = (from: number, to: number): number => from | (to << 7);
export const moveFrom = (m: number): number => m & 127;
export const moveTo = (m: number): number => m >> 7;

export class Board {
  readonly squares: Int8Array;
  side: Side;
  halfmove: number;
  fullmove: number;
  /** generals[0] = Red general's square, generals[1] = Black's; -1 if absent. */
  readonly generals: [number, number];

  /**
   * `generals` may be passed when already known (clone); otherwise it is found
   * by scanning. With more than one general of a color, the scan keeps the
   * last; such boards never become a Position (see validate.ts).
   */
  constructor(
    squares: Int8Array,
    side: Side,
    halfmove: number,
    fullmove: number,
    generals?: readonly [number, number],
  ) {
    if (squares.length !== SQUARES) throw new RangeError('board must have 90 squares');
    this.squares = squares;
    this.side = side;
    this.halfmove = halfmove;
    this.fullmove = fullmove;
    if (generals) {
      this.generals = [generals[0], generals[1]];
    } else {
      this.generals = [-1, -1];
      for (let sq = 0; sq < SQUARES; sq++) {
        const code = squares[sq]!;
        if (code === GENERAL) this.generals[0] = sq;
        else if (code === -GENERAL) this.generals[1] = sq;
      }
    }
  }

  clone(): Board {
    return new Board(
      new Int8Array(this.squares),
      this.side,
      this.halfmove,
      this.fullmove,
      this.generals,
    );
  }

  /** Play a move without any legality check. Returns the captured code (0 if none). */
  make(m: number): number {
    const from = moveFrom(m);
    const to = moveTo(m);
    const sq = this.squares;
    const moving = sq[from]!;
    const captured = sq[to]!;
    sq[to] = moving;
    sq[from] = 0;
    if (moving === GENERAL) this.generals[0] = to;
    else if (moving === -GENERAL) this.generals[1] = to;
    this.halfmove = captured !== 0 ? 0 : this.halfmove + 1;
    if (this.side === BLACK) this.fullmove++;
    this.side = -this.side as Side;
    return captured;
  }

  /** Undo make(m), given its return value and the halfmove counter before it. */
  unmake(m: number, captured: number, prevHalfmove: number): void {
    const from = moveFrom(m);
    const to = moveTo(m);
    const sq = this.squares;
    const moving = sq[to]!;
    sq[from] = moving;
    sq[to] = captured;
    if (moving === GENERAL) this.generals[0] = from;
    else if (moving === -GENERAL) this.generals[1] = from;
    this.side = -this.side as Side;
    if (this.side === BLACK) this.fullmove--;
    this.halfmove = prevHalfmove;
  }

  /**
   * True when `by` attacks sq: a piece of `by` could move to sq and capture
   * whatever stands there, ignoring whether that would expose its own general.
   * Includes cannon screens, horse legs, elephant eyes, soldier directions,
   * and the flying general (a general attacks the enemy general along an open
   * file; this applies only when sq holds the enemy general).
   */
  isAttacked(sq: number, by: Side): boolean {
    const b = this.squares;
    const target = b[sq]!;

    // Chariots, cannons, generals (one step, or flying along a file).
    for (let d = 0; d < 4; d++) {
      const ray = RAYS[sq]![d]!;
      let i = 0;
      // First piece along the ray.
      for (; i < ray.length; i++) {
        const p = b[ray[i]!]!;
        if (p === 0) continue;
        if (p === by * CHARIOT) return true;
        if (p === by * GENERAL) {
          if (i === 0 && inPalace(by, sq)) return true;
          if (d < VERTICAL_DIRS && target === -by * GENERAL) return true;
        }
        break;
      }
      // Second piece: a cannon of `by` behind exactly one screen.
      for (i++; i < ray.length; i++) {
        const p = b[ray[i]!]!;
        if (p === 0) continue;
        if (p === by * CANNON) return true;
        break;
      }
    }

    // Horses, with the leg next to the horse empty.
    for (const [from, leg] of HORSE_ATTACKERS[sq]!) {
      if (b[from] === by * HORSE && b[leg] === 0) return true;
    }

    // Soldiers: from directly behind sq (forward move), or beside sq once crossed.
    const f = fileOfSq(sq);
    const behind = sq - by * 9;
    if (behind >= 0 && behind < SQUARES && b[behind] === by * SOLDIER) return true;
    if (soldierCrossed(by, sq)) {
      if (f > 0 && b[sq - 1] === by * SOLDIER) return true;
      if (f < 8 && b[sq + 1] === by * SOLDIER) return true;
    }

    // Advisors: diagonal step between advisor points of `by`.
    if (isAdvisorPoint(by, sq)) {
      for (const from of ADVISOR_STEPS[sq]!) {
        if (b[from] === by * ADVISOR) return true;
      }
    }

    // Elephants: two diagonal steps on the same side of the river, eye empty.
    if (onRedSide(sq) === (by === RED)) {
      for (const [from, eye] of ELEPHANT_MOVES[sq]!) {
        if (b[from] === by * ELEPHANT && b[eye] === 0) return true;
      }
    }

    return false;
  }

  /** True when `side`'s general is attacked (in check), including facing generals. */
  inCheck(side: Side): boolean {
    const g = this.generals[sideIndex(side)];
    return g >= 0 && this.isAttacked(g, -side as Side);
  }

  /**
   * Append the side to move's pseudo-legal moves to `out`: moves that follow
   * each piece's movement rules and do not land on a friendly piece or capture
   * a general. Whether they leave the mover's own general attacked is not
   * checked here.
   */
  pseudoLegal(out: number[]): void {
    const b = this.squares;
    const s = this.side;
    for (let from = 0; from < SQUARES; from++) {
      const code = b[from]! * s;
      if (code <= 0) continue;
      switch (code) {
        case GENERAL:
          for (const to of GENERAL_STEPS[from]!) this.push(out, from, to);
          break;
        case ADVISOR:
          for (const to of ADVISOR_STEPS[from]!) this.push(out, from, to);
          break;
        case ELEPHANT:
          for (const [to, eye] of ELEPHANT_MOVES[from]!) {
            if (b[eye] === 0) this.push(out, from, to);
          }
          break;
        case HORSE:
          for (const [to, leg] of HORSE_MOVES[from]!) {
            if (b[leg] === 0) this.push(out, from, to);
          }
          break;
        case CHARIOT:
          for (const ray of RAYS[from]!) {
            for (const to of ray) {
              this.push(out, from, to);
              if (b[to] !== 0) break;
            }
          }
          break;
        case CANNON:
          for (const ray of RAYS[from]!) {
            let i = 0;
            for (; i < ray.length; i++) {
              const to = ray[i]!;
              if (b[to] !== 0) break;
              out.push(packMove(from, to));
            }
            // ray[i] is the screen; capture the first piece beyond it.
            for (i++; i < ray.length; i++) {
              const to = ray[i]!;
              if (b[to] === 0) continue;
              this.push(out, from, to);
              break;
            }
          }
          break;
        case SOLDIER: {
          const r = rankOfSq(from);
          if (s === RED ? r < 9 : r > 0) this.push(out, from, from + s * 9);
          if (soldierCrossed(s, from)) {
            const f = fileOfSq(from);
            if (f > 0) this.push(out, from, from - 1);
            if (f < 8) this.push(out, from, from + 1);
          }
          break;
        }
      }
    }
  }

  /** Push from→to unless it lands on a friendly piece or captures a general. */
  private push(out: number[], from: number, to: number): void {
    const target = this.squares[to]! * this.side;
    if (target > 0 || target === -GENERAL) return;
    out.push(packMove(from, to));
  }

  /** Whether a pseudo-legal move leaves the mover's own general safe. */
  private isSafe(m: number): boolean {
    const s = this.side;
    const prevHalfmove = this.halfmove;
    const captured = this.make(m);
    const safe = !this.inCheck(s);
    this.unmake(m, captured, prevHalfmove);
    return safe;
  }

  /** Append the side to move's legal moves to `out`. */
  legal(out: number[]): void {
    const pseudo: number[] = [];
    this.pseudoLegal(pseudo);
    for (const m of pseudo) if (this.isSafe(m)) out.push(m);
  }

  /** Whether the side to move has any legal move; stops at the first one. */
  hasLegalMove(): boolean {
    const pseudo: number[] = [];
    this.pseudoLegal(pseudo);
    return pseudo.some((m) => this.isSafe(m));
  }
}
