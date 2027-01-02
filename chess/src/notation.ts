/**
 * Names of moves, as people read them: `Nf3`, `exd5`, `e8=Q#`, `O-O-O` (docs/chess-contract.md
 * §7). Only shown, never stored or read: records keep UCI moves. New for chess: Xiangqi's names
 * are in the app.
 */

import { type Move, fileOf, rankOf, squareName } from './coords.js';
import { moveFrom, moveTo } from './internal/board.js';
import { KING, PAWN, PIECE_LETTERS } from './internal/codes.js';
import { boardOf, capturedBy, describeMove, packOrInvalid, type Position } from './position.js';

const PROMOTION_LETTERS = { queen: 'Q', rook: 'R', bishop: 'B', knight: 'N' } as const;

/**
 * The name of a legal move, from the position before it. Throws RangeError if the move is not
 * legal there.
 */
export function moveName(position: Position, move: Move): string {
  const board = boardOf(position).clone();
  const legal: number[] = [];
  board.legal(legal);
  const m = packOrInvalid(move);
  if (!legal.includes(m)) throw new RangeError(`illegal move: ${describeMove(move)}`);

  const { from, to } = move;
  const code = board.squares[from]!;
  const type = Math.abs(code);
  let name: string;
  if (type === KING && Math.abs(fileOf(to) - fileOf(from)) === 2) {
    name = fileOf(to) > fileOf(from) ? 'O-O' : 'O-O-O';
  } else {
    const takes = capturedBy(position, move) ? 'x' : '';
    if (type === PAWN) {
      name = (takes ? squareName(from)[0]! + takes : '') + squareName(to);
      if (move.promotion) name += `=${PROMOTION_LETTERS[move.promotion]}`;
    } else {
      name = PIECE_LETTERS[type + 6]! + which(legal, board.squares, move) + takes + squareName(to);
    }
  }

  board.make(m);
  if (board.inCheck(board.side)) name += board.hasLegalMove() ? '+' : '#';
  return name;
}

/**
 * What tells the moving piece apart from others of its kind and color that could also go to the
 * same square legally: its file if that is enough, else its rank, else both; usually nothing.
 */
function which(legal: readonly number[], squares: Int8Array, move: Move): string {
  const code = squares[move.from]!;
  const others = legal
    .filter((m) => moveTo(m) === move.to && moveFrom(m) !== move.from)
    .map(moveFrom)
    .filter((from, i, all) => squares[from] === code && all.indexOf(from) === i);
  if (others.length === 0) return '';
  const square = squareName(move.from);
  if (others.every((from) => fileOf(from) !== fileOf(move.from))) return square[0]!;
  if (others.every((from) => rankOf(from) !== rankOf(move.from))) return square[1]!;
  return square;
}
