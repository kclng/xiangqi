/**
 * FEN parsing and formatting, per docs/contract.md §3.
 *
 * Errors follow the engine convention (engine/README.md): FEN is text input,
 * so every rejection throws FenError, a subclass of SyntaxError.
 */

import { FILES, RANKS, SQUARES } from './coords.js';
import { Board } from './internal/board.js';
import type { Side } from './internal/codes.js';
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
} from './internal/codes.js';
import { inPalace, isAdvisorPoint, isElephantPoint, soldierAllowed } from './internal/geometry.js';
import { MAX_HALFMOVE, Position, boardOf } from './position.js';

export type FenMode = 'strict' | 'permissive';

/** Normalization kinds, in the order contract §3.3 defines. */
export type NormalizationKind =
  'whitespace' | 'alias_piece' | 'merged_digits' | 'alias_side' | 'filled_side' | 'filled_counters';

export interface Normalization {
  readonly kind: NormalizationKind;
  /** For people; never compared by tests or fixtures. */
  readonly detail: string;
}

export interface FenParseResult {
  readonly position: Position;
  /** Empty in strict mode, and for canonical input in permissive mode. */
  readonly normalizations: readonly Normalization[];
}

/**
 * Why a FEN was rejected. Not part of the contract (which fixes only accept or
 * reject); useful for error messages and engine-internal tests.
 */
export type FenErrorCode =
  | 'empty'
  | 'whitespace'
  | 'field_count'
  | 'board'
  | 'piece'
  | 'side'
  | 'placeholder'
  | 'counter'
  | 'generals'
  | 'palace'
  | 'advisor'
  | 'elephant'
  | 'check'
  | 'soldier'
  | 'piece_count';

export class FenError extends SyntaxError {
  readonly code: FenErrorCode;

  constructor(code: FenErrorCode, message: string) {
    super(message);
    this.name = 'FenError';
    this.code = code;
  }
}

export const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

const CANONICAL_LETTERS: Readonly<Record<string, number>> = {
  K: GENERAL,
  A: ADVISOR,
  B: ELEPHANT,
  N: HORSE,
  R: CHARIOT,
  C: CANNON,
  P: SOLDIER,
};
const PIECE_ALIASES: Readonly<Record<string, string>> = { E: 'B', H: 'N' };
const LETTER_OF_TYPE = ['', 'K', 'A', 'B', 'N', 'R', 'C', 'P'];
const MAX_COUNT = [0, 1, 2, 2, 2, 2, 2, 5];

const COUNTER_RE = /^(0|[1-9][0-9]*)$/;
const FULLMOVE_RE = /^[1-9][0-9]{0,5}$/;

export function parseFen(text: string, options: { mode?: FenMode } = {}): FenParseResult {
  const mode = options.mode ?? 'strict';
  if (mode !== 'strict' && mode !== 'permissive') {
    throw new RangeError(`unknown FEN mode: ${String(mode)}`);
  }
  const permissive = mode === 'permissive';
  const notes: Normalization[] = [];
  let whitespaceNormalized = false;

  // Whitespace (contract §3.2): only space and tab separate fields; permissive
  // mode also strips leading/trailing space, tab, CR and LF.
  let body = text;
  if (permissive) {
    const stripped = body.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
    if (stripped !== body) whitespaceNormalized = true;
    body = stripped;
  }
  if (body.length === 0 || /^[ \t\r\n]*$/.test(body)) {
    throw new FenError('empty', 'FEN is empty');
  }
  // Any whitespace character other than space and tab (CR, LF, NBSP, other
  // Unicode spaces) is rejected in both modes.
  if (/[^\S \t]/u.test(body)) {
    throw new FenError('whitespace', 'FEN contains whitespace other than spaces and tabs');
  }

  let fields: string[];
  if (permissive) {
    fields = body.split(/[ \t]+/);
    if (/\t| {2}/.test(body)) whitespaceNormalized = true;
  } else {
    if (body.includes('\t') || body.startsWith(' ') || body.endsWith(' ') || body.includes('  ')) {
      throw new FenError('whitespace', 'strict FEN fields are separated by single spaces');
    }
    fields = body.split(' ');
  }
  if (whitespaceNormalized) {
    notes.push({ kind: 'whitespace', detail: 'stripped or collapsed whitespace' });
  }

  const count = fields.length;
  const allowed = permissive ? [1, 2, 6] : [6];
  if (!allowed.includes(count)) {
    throw new FenError(
      'field_count',
      `FEN has ${count} field(s); ${permissive ? '1, 2 or 6' : '6'} expected`,
    );
  }

  const squares = parseBoard(fields[0]!, permissive, notes);

  // Side to move.
  let side: Side;
  if (count >= 2) {
    const s = fields[1]!;
    if (s === 'w') side = RED;
    else if (s === 'b') side = BLACK;
    else if (permissive && s === 'r') {
      side = RED;
      notes.push({ kind: 'alias_side', detail: 'side "r" read as "w" (Red)' });
    } else {
      throw new FenError('side', `invalid side to move: ${JSON.stringify(s)}`);
    }
  } else {
    side = RED;
    notes.push({ kind: 'filled_side', detail: 'no side to move; filled in "w" (Red)' });
  }

  // Placeholders and counters.
  let halfmove = 0;
  let fullmove = 1;
  if (count === 6) {
    if (fields[2] !== '-' || fields[3] !== '-') {
      throw new FenError('placeholder', 'FEN fields 3 and 4 must both be "-"');
    }
    const h = fields[4]!;
    const f = fields[5]!;
    if (!COUNTER_RE.test(h))
      throw new FenError('counter', `invalid halfmove: ${JSON.stringify(h)}`);
    if (!FULLMOVE_RE.test(f))
      throw new FenError('counter', `invalid fullmove: ${JSON.stringify(f)}`);
    halfmove = Number(h);
    fullmove = Number(f);
    if (halfmove > MAX_HALFMOVE) {
      throw new FenError('counter', `halfmove above ${MAX_HALFMOVE}: ${h}`);
    }
  } else {
    notes.push({ kind: 'filled_counters', detail: 'no counters; filled in "0 1"' });
  }

  const board = new Board(squares, side, halfmove, fullmove);
  validatePosition(board, permissive);
  return { position: Position.fromBoard(board), normalizations: notes };
}

function parseBoard(field: string, permissive: boolean, notes: Normalization[]): Int8Array {
  const ranks = field.split('/');
  if (ranks.length !== RANKS) {
    throw new FenError('board', `board has ${ranks.length} ranks; 10 expected`);
  }
  const squares = new Int8Array(SQUARES);
  ranks.forEach((text, i) => {
    const rank = RANKS - 1 - i;
    let file = 0;
    let j = 0;
    while (j < text.length) {
      const ch = text[j]!;
      if (ch >= '0' && ch <= '9') {
        let k = j;
        let run = 0;
        while (k < text.length && text[k]! >= '0' && text[k]! <= '9') {
          if (text[k] === '0') throw new FenError('board', `digit 0 in rank ${rank}`);
          run += Number(text[k]);
          k++;
        }
        if (k - j > 1) {
          if (!permissive) {
            throw new FenError('board', `adjacent digits in rank ${rank}: ${text.slice(j, k)}`);
          }
          notes.push({
            kind: 'merged_digits',
            detail: `rank ${rank}: "${text.slice(j, k)}" merged to ${run}`,
          });
        }
        file += run;
        if (file > FILES) throw new FenError('board', `rank ${rank} has more than 9 files`);
        j = k;
        continue;
      }
      const upper = ch.toUpperCase();
      let letter = upper;
      if (permissive && PIECE_ALIASES[upper] !== undefined) {
        letter = PIECE_ALIASES[upper]!;
        notes.push({
          kind: 'alias_piece',
          detail: `rank ${rank}: "${ch}" read as "${ch === upper ? letter : letter.toLowerCase()}"`,
        });
      }
      const type = CANONICAL_LETTERS[letter];
      if (type === undefined || !/^[A-Za-z]$/.test(ch)) {
        throw new FenError('piece', `invalid piece letter: ${JSON.stringify(ch)}`);
      }
      if (file >= FILES) throw new FenError('board', `rank ${rank} has more than 9 files`);
      squares[rank * FILES + file] = ch === upper ? type : -type;
      file++;
      j++;
    }
    if (file !== FILES) throw new FenError('board', `rank ${rank} has ${file} files; 9 expected`);
  });
  return squares;
}

/** Position checks from contract §3.2. Strict-only checks are skipped in permissive mode. */
function validatePosition(board: Board, permissive: boolean): void {
  const counts = [new Array<number>(8).fill(0), new Array<number>(8).fill(0)];
  for (let sq = 0; sq < SQUARES; sq++) {
    const code = board.squares[sq]!;
    if (code === 0) continue;
    const side: Side = code > 0 ? RED : BLACK;
    const type = Math.abs(code);
    counts[side === RED ? 0 : 1]![type]!++;
    const who = side === RED ? 'Red' : 'Black';
    switch (type) {
      case GENERAL:
        if (!inPalace(side, sq)) throw new FenError('palace', `${who} general outside its palace`);
        break;
      case ADVISOR:
        if (!isAdvisorPoint(side, sq)) {
          throw new FenError('advisor', `${who} advisor off its advisor points`);
        }
        break;
      case ELEPHANT:
        if (!isElephantPoint(side, sq)) {
          throw new FenError('elephant', `${who} elephant off its elephant points`);
        }
        break;
      case SOLDIER:
        if (!permissive && !soldierAllowed(side, sq)) {
          throw new FenError('soldier', `${who} soldier on a square it can never reach`);
        }
        break;
    }
  }
  for (const [i, who] of [
    [0, 'Red'],
    [1, 'Black'],
  ] as const) {
    if (counts[i]![GENERAL] !== 1) {
      throw new FenError('generals', `${who} has ${counts[i]![GENERAL]} generals; 1 expected`);
    }
    if (!permissive) {
      for (let type = ADVISOR; type <= SOLDIER; type++) {
        if (counts[i]![type]! > MAX_COUNT[type]!) {
          throw new FenError('piece_count', `${who} has too many ${LETTER_OF_TYPE[type]} pieces`);
        }
      }
    }
  }
  const notToMove = -board.side as Side;
  if (board.inCheck(notToMove)) {
    throw new FenError('check', 'the side not to move is in check');
  }
}

/** Canonical FEN (contract §3.1). */
export function formatFen(position: Position): string {
  const board = boardOf(position);
  const rows: string[] = [];
  for (let rank = RANKS - 1; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < FILES; file++) {
      const code = board.squares[rank * FILES + file]!;
      if (code === 0) {
        empty++;
        continue;
      }
      if (empty > 0) {
        row += String(empty);
        empty = 0;
      }
      const letter = LETTER_OF_TYPE[Math.abs(code)]!;
      row += code > 0 ? letter : letter.toLowerCase();
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }
  const side = board.side === RED ? 'w' : 'b';
  return `${rows.join('/')} ${side} - - ${board.halfmove} ${board.fullmove}`;
}

/** The initial position (contract §3.1). */
export function initialPosition(): Position {
  return parseFen(INITIAL_FEN).position;
}
