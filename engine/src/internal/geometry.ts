/**
 * Board geometry and precomputed move tables (docs/contract.md §2.3).
 * Everything here is computed once at module load from the rules, not typed in
 * by hand, except the zone definitions, which follow the contract's table.
 */

import { FILES, RANKS, SQUARES } from '../coords.js';
import type { Side } from './codes.js';
import { RED } from './codes.js';

export const fileOfSq = (sq: number): number => sq % FILES;
export const rankOfSq = (sq: number): number => (sq - (sq % FILES)) / FILES;
const sqOf = (file: number, rank: number): number => rank * FILES + file;
const onBoard = (file: number, rank: number): boolean =>
  file >= 0 && file < FILES && rank >= 0 && rank < RANKS;

/** True when sq is on Red's side of the river (ranks 0–4). */
export const onRedSide = (sq: number): boolean => rankOfSq(sq) <= 4;

/** Red's palace: files d–f, ranks 0–2. Black's: files d–f, ranks 7–9. */
export function inPalace(side: Side, sq: number): boolean {
  const f = fileOfSq(sq);
  const r = rankOfSq(sq);
  if (f < 3 || f > 5) return false;
  return side === RED ? r <= 2 : r >= 7;
}

const ADVISOR_POINTS: readonly [ReadonlySet<number>, ReadonlySet<number>] = [
  new Set([sqOf(3, 0), sqOf(5, 0), sqOf(4, 1), sqOf(3, 2), sqOf(5, 2)]),
  new Set([sqOf(3, 9), sqOf(5, 9), sqOf(4, 8), sqOf(3, 7), sqOf(5, 7)]),
];

const ELEPHANT_POINTS: readonly [ReadonlySet<number>, ReadonlySet<number>] = [
  new Set([sqOf(2, 0), sqOf(6, 0), sqOf(0, 2), sqOf(4, 2), sqOf(8, 2), sqOf(2, 4), sqOf(6, 4)]),
  new Set([sqOf(2, 9), sqOf(6, 9), sqOf(0, 7), sqOf(4, 7), sqOf(8, 7), sqOf(2, 5), sqOf(6, 5)]),
];

export function isAdvisorPoint(side: Side, sq: number): boolean {
  return ADVISOR_POINTS[side === RED ? 0 : 1].has(sq);
}

export function isElephantPoint(side: Side, sq: number): boolean {
  return ELEPHANT_POINTS[side === RED ? 0 : 1].has(sq);
}

/** True when a soldier of `side` on sq has crossed the river. */
export function soldierCrossed(side: Side, sq: number): boolean {
  return side === RED ? rankOfSq(sq) >= 5 : rankOfSq(sq) <= 4;
}

/** True when a soldier of `side` can ever stand on sq (contract §2.3). */
export function soldierAllowed(side: Side, sq: number): boolean {
  if (soldierCrossed(side, sq)) return true;
  const r = rankOfSq(sq);
  const beforeRiver = side === RED ? r === 3 || r === 4 : r === 5 || r === 6;
  return beforeRiver && fileOfSq(sq) % 2 === 0;
}

const ORTHO: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
];
const DIAG: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function build<T>(fn: (sq: number) => T): readonly T[] {
  const out: T[] = [];
  for (let sq = 0; sq < SQUARES; sq++) out.push(fn(sq));
  return out;
}

/**
 * RAYS[sq][d]: squares from sq outward in direction d (0 = up/toward rank 9,
 * 1 = down, 2 = right/toward file i, 3 = left), nearest first.
 */
export const RAYS: readonly (readonly (readonly number[])[])[] = build((sq) =>
  ORTHO.map(([df, dr]) => {
    const ray: number[] = [];
    let f = fileOfSq(sq) + df;
    let r = rankOfSq(sq) + dr;
    while (onBoard(f, r)) {
      ray.push(sqOf(f, r));
      f += df;
      r += dr;
    }
    return ray;
  }),
);

/** Ray directions 0 and 1 are vertical (along a file). */
export const VERTICAL_DIRS = 2;

/** General steps: one orthogonal step staying inside the same palace. */
export const GENERAL_STEPS: readonly (readonly number[])[] = build((sq) => {
  const side: Side | null = inPalace(RED, sq) ? RED : inPalace(-1, sq) ? -1 : null;
  if (side === null) return [];
  return ORTHO.map(([df, dr]) => [fileOfSq(sq) + df, rankOfSq(sq) + dr] as const)
    .filter(([f, r]) => onBoard(f, r) && inPalace(side, sqOf(f, r)))
    .map(([f, r]) => sqOf(f, r));
});

/** Advisor steps: one diagonal step between advisor points of the same side. */
export const ADVISOR_STEPS: readonly (readonly number[])[] = build((sq) => {
  const side: Side | null = isAdvisorPoint(RED, sq) ? RED : isAdvisorPoint(-1, sq) ? -1 : null;
  if (side === null) return [];
  return DIAG.map(([df, dr]) => [fileOfSq(sq) + df, rankOfSq(sq) + dr] as const)
    .filter(([f, r]) => onBoard(f, r) && isAdvisorPoint(side, sqOf(f, r)))
    .map(([f, r]) => sqOf(f, r));
});

/** Elephant moves as [to, eye]: two diagonal steps, never crossing the river. */
export const ELEPHANT_MOVES: readonly (readonly (readonly [number, number])[])[] = build((sq) => {
  const out: [number, number][] = [];
  for (const [df, dr] of DIAG) {
    const f = fileOfSq(sq) + 2 * df;
    const r = rankOfSq(sq) + 2 * dr;
    if (!onBoard(f, r)) continue;
    const to = sqOf(f, r);
    if (onRedSide(to) !== onRedSide(sq)) continue;
    out.push([to, sqOf(fileOfSq(sq) + df, rankOfSq(sq) + dr)]);
  }
  return out;
});

/**
 * Horse moves as [to, leg]: one orthogonal step to the leg square, then one
 * diagonal step outward. The move is blocked when the leg square is occupied.
 */
export const HORSE_MOVES: readonly (readonly (readonly [number, number])[])[] = build((sq) => {
  const out: [number, number][] = [];
  const f0 = fileOfSq(sq);
  const r0 = rankOfSq(sq);
  for (const [df, dr] of ORTHO) {
    const lf = f0 + df;
    const lr = r0 + dr;
    if (!onBoard(lf, lr)) continue;
    // Outward diagonal: continue in (df, dr) and turn one step sideways.
    const sideways: readonly (readonly [number, number])[] =
      df === 0
        ? [
            [1, 0],
            [-1, 0],
          ]
        : [
            [0, 1],
            [0, -1],
          ];
    for (const [sf, sr] of sideways) {
      const tf = lf + df + sf;
      const tr = lr + dr + sr;
      if (onBoard(tf, tr)) out.push([sqOf(tf, tr), sqOf(lf, lr)]);
    }
  }
  return out;
});

/**
 * Reverse horse table: HORSE_ATTACKERS[sq] lists [from, leg] for every horse
 * square `from` that could move to sq through `leg`.
 */
export const HORSE_ATTACKERS: readonly (readonly (readonly [number, number])[])[] = (() => {
  const out: [number, number][][] = [];
  for (let sq = 0; sq < SQUARES; sq++) out.push([]);
  for (let from = 0; from < SQUARES; from++) {
    for (const [to, leg] of HORSE_MOVES[from]!) out[to]!.push([from, leg]);
  }
  return out;
})();
