/**
 * Board coordinates, per docs/contract.md §2 (contract v0).
 *
 * Errors (see engine/README.md): the error class follows the kind of input,
 * not the kind of problem. Bad text input throws SyntaxError; bad number or
 * object input throws RangeError. So identical from/to is a SyntaxError in
 * parseIccsMove (text) and a RangeError in formatIccsMove (a Move object).
 *
 * Files a–i = 0..8 from Red's left to right (Red at the bottom).
 * Ranks 0..9 from Red's back rank to Black's back rank.
 * Square index sq = rank * 9 + file, so a0 = 0, i0 = 8, a9 = 81, i9 = 89.
 */

export const FILES = 9;
export const RANKS = 10;
export const SQUARES = FILES * RANKS;

/** A square index in 0..89. */
export type Square = number;

const FILE_CHARS = 'abcdefghi';

export function isSquare(sq: number): sq is Square {
  return Number.isInteger(sq) && sq >= 0 && sq < SQUARES;
}

export function makeSquare(file: number, rank: number): Square {
  if (!Number.isInteger(file) || file < 0 || file >= FILES) {
    throw new RangeError(`file out of range: ${file}`);
  }
  if (!Number.isInteger(rank) || rank < 0 || rank >= RANKS) {
    throw new RangeError(`rank out of range: ${rank}`);
  }
  return rank * FILES + file;
}

export function fileOf(sq: Square): number {
  assertSquare(sq);
  return sq % FILES;
}

export function rankOf(sq: Square): number {
  assertSquare(sq);
  return Math.floor(sq / FILES);
}

/** ICCS square name, e.g. 0 → "a0", 89 → "i9". */
export function squareName(sq: Square): string {
  return `${FILE_CHARS[fileOf(sq)]}${rankOf(sq)}`;
}

/** Parse an ICCS square name ("a0".."i9", lowercase only). */
export function parseSquare(name: string): Square {
  const m = /^([a-i])([0-9])$/.exec(name);
  if (!m) {
    throw new SyntaxError(`invalid ICCS square: ${JSON.stringify(name)}`);
  }
  return makeSquare(FILE_CHARS.indexOf(m[1]!), Number(m[2]));
}

/** Left–right mirror: file → 8 - file. */
export function mirrorSquare(sq: Square): Square {
  return makeSquare(FILES - 1 - fileOf(sq), rankOf(sq));
}

/**
 * Square part of the color-swap transform: rank → 9 - rank, file unchanged.
 * (Swapping piece colors and side to move is the position-level half.)
 */
export function colorSwapSquare(sq: Square): Square {
  return makeSquare(fileOf(sq), RANKS - 1 - rankOf(sq));
}

/** A move as from/to squares. ICCS form is lowercase "h2e2". */
export interface Move {
  readonly from: Square;
  readonly to: Square;
}

export function parseIccsMove(text: string): Move {
  if (text.length !== 4) {
    throw new SyntaxError(`invalid ICCS move: ${JSON.stringify(text)}`);
  }
  const from = parseSquare(text.slice(0, 2));
  const to = parseSquare(text.slice(2, 4));
  if (from === to) {
    throw new SyntaxError(`ICCS move has identical from/to: ${JSON.stringify(text)}`);
  }
  return { from, to };
}

/** Format a move as ICCS. Throws if from === to or either square is invalid. */
export function formatIccsMove(move: Move): string {
  if (move.from === move.to) {
    throw new RangeError(`move has identical from/to: ${move.from}`);
  }
  return squareName(move.from) + squareName(move.to);
}

function assertSquare(sq: number): void {
  if (!isSquare(sq)) {
    throw new RangeError(`square out of range: ${sq}`);
  }
}
