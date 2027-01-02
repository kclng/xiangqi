/**
 * Move tables, built once from the rules rather than typed in, as in engine/src/internal/geometry.ts.
 */

import { FILES, RANKS, SQUARES } from '../coords.js';

const fileOfSq = (sq: number): number => sq % FILES;
const rankOfSq = (sq: number): number => Math.floor(sq / FILES);

/** Steps in files and ranks: the first four straight, the last four diagonal. */
const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
] as const;
export const STRAIGHT = [0, 1, 2, 3] as const;
export const DIAGONAL = [4, 5, 6, 7] as const;

const KNIGHT_STEPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;

function step(sq: number, df: number, dr: number): number {
  const file = fileOfSq(sq) + df;
  const rank = rankOfSq(sq) + dr;
  return file < 0 || file >= FILES || rank < 0 || rank >= RANKS ? -1 : rank * FILES + file;
}

const table = (build: (sq: number) => number[]): readonly (readonly number[])[] =>
  Array.from({ length: SQUARES }, (_, sq) => build(sq));

/** RAYS[sq][d]: the squares from sq in direction d, nearest first. */
export const RAYS: readonly (readonly (readonly number[])[])[] = Array.from(
  { length: SQUARES },
  (_, sq) =>
    DIRECTIONS.map(([df, dr]) => {
      const ray: number[] = [];
      for (let at = step(sq, df, dr); at >= 0; at = step(at, df, dr)) ray.push(at);
      return ray;
    }),
);

export const KNIGHT_MOVES = table((sq) =>
  KNIGHT_STEPS.map(([df, dr]) => step(sq, df, dr)).filter((to) => to >= 0),
);

export const KING_MOVES = table((sq) =>
  DIRECTIONS.map(([df, dr]) => step(sq, df, dr)).filter((to) => to >= 0),
);

/**
 * PAWN_CAPTURES[side index][sq]: where a pawn of that side on sq captures. Read the other way, the
 * squares from which a pawn of the other side attacks sq.
 */
export const PAWN_CAPTURES: readonly [
  readonly (readonly number[])[],
  readonly (readonly number[])[],
] = [1, -1].map((dr) =>
  table((sq) => [step(sq, -1, dr), step(sq, 1, dr)].filter((to) => to >= 0)),
) as [readonly (readonly number[])[], readonly (readonly number[])[]];

/** Castling rights that stay after a move from or to each square (rook or king moved or taken). */
export const CASTLING_KEPT: Readonly<Int8Array> = (() => {
  const kept = new Int8Array(SQUARES).fill(15);
  kept[0] = 15 & ~2; // a1: White's long
  kept[7] = 15 & ~1; // h1: White's short
  kept[4] = 15 & ~3; // e1
  kept[56] = 15 & ~8; // a8: Black's long
  kept[63] = 15 & ~4; // h8: Black's short
  kept[60] = 15 & ~12; // e8
  return kept;
})();

export { fileOfSq, rankOfSq };
