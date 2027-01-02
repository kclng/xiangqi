/**
 * Board coordinates and moves, per docs/chess-contract.md §2.
 *
 * Errors, as in engine/: the error class follows the kind of input, not the kind of problem.
 * Bad text throws SyntaxError; bad numbers or objects throw RangeError.
 *
 * Files a–h = 0..7 from White's left to right (White at the bottom). Ranks 1–8 are 0..7 from
 * White's back rank. Square index sq = rank * 8 + file, so a1 = 0, h1 = 7, a8 = 56, h8 = 63.
 */

export const FILES = 8;
export const RANKS = 8;
export const SQUARES = FILES * RANKS;

/** A square index in 0..63. */
export type Square = number;

/** What a pawn can become, in the order of legal moves (contract §3). */
export type Promotion = 'queen' | 'rook' | 'bishop' | 'knight';
export const PROMOTIONS: readonly Promotion[] = ['queen', 'rook', 'bishop', 'knight'];

/**
 * A move as from and to squares. `promotion` is there exactly when a pawn reaches the last rank.
 * Castling is the king's move, `e1g1`; en passant is the pawn's move to the empty square.
 */
export interface Move {
  readonly from: Square;
  readonly to: Square;
  readonly promotion?: Promotion;
}

const FILE_CHARS = 'abcdefgh';
const PROMOTION_LETTERS: Readonly<Record<Promotion, string>> = {
  queen: 'q',
  rook: 'r',
  bishop: 'b',
  knight: 'n',
};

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

/** Square name, e.g. 0 → "a1", 63 → "h8". */
export function squareName(sq: Square): string {
  return `${FILE_CHARS[fileOf(sq)]}${rankOf(sq) + 1}`;
}

/** Parse a square name ("a1".."h8", lowercase only). */
export function parseSquare(name: string): Square {
  const m = /^([a-h])([1-8])$/.exec(name);
  if (!m) throw new SyntaxError(`invalid square: ${JSON.stringify(name)}`);
  return makeSquare(FILE_CHARS.indexOf(m[1]!), Number(m[2]) - 1);
}

/**
 * Parse a move in UCI form: `e2e4`, `e7e8q`. Only checks the form; whether a promotion belongs
 * there is a question of the position.
 */
export function parseUciMove(text: string): Move {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn]?)$/.exec(text);
  if (!m) throw new SyntaxError(`invalid UCI move: ${JSON.stringify(text)}`);
  const from = parseSquare(m[1]!);
  const to = parseSquare(m[2]!);
  if (from === to) throw new SyntaxError(`UCI move has identical from/to: ${JSON.stringify(text)}`);
  if (!m[3]) return { from, to };
  const promotion = PROMOTIONS.find((p) => PROMOTION_LETTERS[p] === m[3])!;
  return { from, to, promotion };
}

/** Format a move as UCI. Throws RangeError if from === to, or a square or promotion is invalid. */
export function formatUciMove(move: Move): string {
  if (move.from === move.to) throw new RangeError(`move has identical from/to: ${move.from}`);
  const text = squareName(move.from) + squareName(move.to);
  if (move.promotion === undefined) return text;
  if (!Object.hasOwn(PROMOTION_LETTERS, move.promotion)) {
    throw new RangeError(`invalid promotion: ${String(move.promotion)}`);
  }
  return text + PROMOTION_LETTERS[move.promotion];
}

/** Whether two moves are the same, promotion included. */
export const sameMove = (a: Move, b: Move): boolean =>
  a.from === b.from && a.to === b.to && a.promotion === b.promotion;

function assertSquare(sq: number): void {
  if (!isSquare(sq)) throw new RangeError(`square out of range: ${sq}`);
}
