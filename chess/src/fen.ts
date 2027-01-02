/**
 * FEN parsing and formatting, per docs/chess-contract.md §4. One strict form: there is no
 * permissive mode and nothing is filled in or normalized, unlike Xiangqi's engine/src/fen.ts.
 *
 * FEN is text, so every refusal throws FenError, a subclass of SyntaxError.
 */

import { FILES, RANKS, SQUARES, parseSquare } from './coords.js';
import { Board } from './internal/board.js';
import {
  BISHOP,
  BLACK,
  CASTLING_LETTERS,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  WHITE,
} from './internal/codes.js';
import { placementKey } from './internal/placement.js';
import { type PositionProblemCode, positionProblem } from './internal/validate.js';
import { MAX_HALFMOVE, type Position, boardOf, positionFromBoard } from './position.js';

export interface FenParseResult {
  readonly position: Position;
}

/**
 * Why a FEN was refused. Not part of the contract, which fixes only accept or refuse; for messages
 * and tests. The list may grow: code that switches on it should keep a default branch.
 */
export type FenErrorCode =
  | 'empty'
  | 'whitespace'
  | 'field_count'
  | 'board'
  | 'piece'
  | 'side'
  | 'castling_field'
  | 'en_passant_field'
  | 'counter'
  | PositionProblemCode;

export class FenError extends SyntaxError {
  readonly code: FenErrorCode;

  constructor(code: FenErrorCode, message: string) {
    super(message);
    this.name = 'FenError';
    this.code = code;
  }
}

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const LETTERS: Readonly<Record<string, number>> = {
  P: PAWN,
  N: KNIGHT,
  B: BISHOP,
  R: ROOK,
  Q: QUEEN,
  K: KING,
};

const COUNTER_RE = /^(0|[1-9][0-9]*)$/;
const FULLMOVE_RE = /^[1-9][0-9]{0,5}$/;
/** Some of `KQkq`, in that order, or `-`. */
const CASTLING_RE = /^(K?Q?k?q?|-)$/;

export function parseFen(text: string): FenParseResult {
  if (text.length === 0) throw new FenError('empty', 'FEN is empty');
  if (/[^\S ]|^ | $| {2}/u.test(text)) {
    throw new FenError('whitespace', 'FEN fields are separated by single spaces');
  }
  const fields = text.split(' ');
  if (fields.length !== 6) {
    throw new FenError('field_count', `FEN has ${fields.length} field(s); 6 expected`);
  }
  const [placement, sideText, castlingText, epText, halfText, fullText] = fields as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const squares = parseBoard(placement);

  if (sideText !== 'w' && sideText !== 'b') {
    throw new FenError('side', `invalid side to move: ${JSON.stringify(sideText)}`);
  }
  if (!CASTLING_RE.test(castlingText) || castlingText === '') {
    throw new FenError('castling_field', `invalid castling field: ${JSON.stringify(castlingText)}`);
  }
  let castling = 0;
  for (let i = 0; i < 4; i++) if (castlingText.includes(CASTLING_LETTERS[i]!)) castling |= 1 << i;

  let enPassant = -1;
  if (epText !== '-') {
    try {
      enPassant = parseSquare(epText);
    } catch {
      throw new FenError(
        'en_passant_field',
        `invalid en passant square: ${JSON.stringify(epText)}`,
      );
    }
  }

  if (!COUNTER_RE.test(halfText)) {
    throw new FenError('counter', `invalid halfmove: ${JSON.stringify(halfText)}`);
  }
  if (!FULLMOVE_RE.test(fullText)) {
    throw new FenError('counter', `invalid fullmove: ${JSON.stringify(fullText)}`);
  }
  const halfmove = Number(halfText);
  if (halfmove > MAX_HALFMOVE) {
    throw new FenError('counter', `halfmove above ${MAX_HALFMOVE}: ${halfText}`);
  }

  const side = sideText === 'w' ? WHITE : BLACK;
  const board = new Board(squares, side, castling, enPassant, halfmove, Number(fullText));
  const problem = positionProblem(board);
  if (problem) throw new FenError(problem.code, problem.message);
  return { position: positionFromBoard(board) };
}

function parseBoard(field: string): Int8Array {
  const ranks = field.split('/');
  if (ranks.length !== RANKS) {
    throw new FenError('board', `board has ${ranks.length} ranks; 8 expected`);
  }
  const squares = new Int8Array(SQUARES);
  ranks.forEach((text, i) => {
    const rank = RANKS - 1 - i;
    let file = 0;
    let digit = false;
    for (const ch of text) {
      if (ch >= '1' && ch <= '8') {
        if (digit) throw new FenError('board', `adjacent digits in rank ${rank + 1}`);
        digit = true;
        file += Number(ch);
        if (file > FILES) throw new FenError('board', `rank ${rank + 1} has more than 8 files`);
        continue;
      }
      digit = false;
      const upper = ch.toUpperCase();
      const type = LETTERS[upper];
      if (type === undefined || !/^[A-Za-z]$/.test(ch)) {
        throw new FenError('piece', `invalid piece letter: ${JSON.stringify(ch)}`);
      }
      if (file >= FILES) throw new FenError('board', `rank ${rank + 1} has more than 8 files`);
      squares[rank * FILES + file] = ch === upper ? type : -type;
      file++;
    }
    if (file !== FILES) {
      throw new FenError('board', `rank ${rank + 1} has ${file} files; 8 expected`);
    }
  });
  return squares;
}

/**
 * Canonical FEN. The en passant square is written only if a capture there is legal; with two
 * pawns that could take, one is enough.
 */
export function formatFen(position: Position): string {
  const board = boardOf(position);
  return `${placementKey(board)} ${board.halfmove} ${board.fullmove}`;
}

let initial: Position | undefined;

/** The initial position. Positions are immutable, so this is shared. */
export function initialPosition(): Position {
  initial ??= parseFen(INITIAL_FEN).position;
  return initial;
}
