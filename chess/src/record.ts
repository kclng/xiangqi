/**
 * Game records: the JSON form of a game (docs/chess-contract.md §6). As engine/src/record.ts.
 *
 * `readGameRecord` takes an already-parsed JSON value and accepts exactly the records the
 * contract allows, replaying the moves to check the result.
 */

import { type Move, formatUciMove, parseUciMove } from './coords.js';
import { formatFen, parseFen } from './fen.js';
import { type GameState, isPlyCap, replay } from './game.js';
import type { Position } from './position.js';
import { type GameReason, type GameResult, RULESET, pairStatus } from './status.js';

/** The chess contract version this package implements and writes (docs/chess-contract.md). */
export const CONTRACT_VERSION = 1;
/** Which game a record is of, so that no Xiangqi record is read as chess, or the other way. */
export const GAME = 'chess';

export interface GameRecord {
  readonly game: typeof GAME;
  readonly contract_version: typeof CONTRACT_VERSION;
  readonly ruleset: typeof RULESET;
  /** Canonical FEN of the starting position, also for the usual start. */
  readonly initial_fen: string;
  readonly moves_uci: readonly string[];
  readonly ply_cap: number | null;
  readonly result: GameResult;
  readonly reason: GameReason | null;
  /** Where the game came from. Free-form, and never interpreted here. */
  readonly provenance: Readonly<Record<string, unknown>>;
}

const FIELDS: readonly string[] = [
  'game',
  'contract_version',
  'ruleset',
  'initial_fen',
  'moves_uci',
  'ply_cap',
  'result',
  'reason',
  'provenance',
] satisfies (keyof GameRecord)[];

/** Why a record was refused. A RangeError, as a record is object input. */
export class GameRecordError extends RangeError {
  /**
   * The top-level field at fault, or null when the record is not an object. A result or reason
   * that is not allowed, or that the moves do not give, is reported as `result`. A convenience
   * of this package, not part of the contract.
   */
  readonly field: string | null;

  constructor(field: string | null, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'GameRecordError';
    this.field = field;
  }
}

/** The record of a game, finished or not. `provenance` is copied one level deep. */
export function toGameRecord(
  game: GameState,
  provenance: Readonly<Record<string, unknown>>,
): GameRecord {
  if (!isPlainObject(provenance)) {
    throw new GameRecordError('provenance', 'provenance must be an object');
  }
  return {
    game: GAME,
    contract_version: CONTRACT_VERSION,
    ruleset: RULESET,
    initial_fen: formatFen(game.initialPosition),
    moves_uci: game.moves.map(formatUciMove),
    ply_cap: game.plyCap,
    result: game.result,
    reason: game.reason,
    provenance: { ...provenance },
  };
}

/**
 * Check a record (contract §6) and return the game it describes. Takes the output of
 * `JSON.parse`; throws GameRecordError if anything is wrong.
 *
 * A GameState has no provenance: keep the record's own `provenance` and pass it to
 * `toGameRecord` when saving the game again.
 */
export function readGameRecord(value: unknown): GameState {
  if (!isPlainObject(value)) throw new GameRecordError(null, 'a game record must be an object');
  for (const field of FIELDS) {
    if (!Object.hasOwn(value, field)) throw new GameRecordError(field, `missing field: ${field}`);
  }
  for (const field of Object.keys(value)) {
    if (!FIELDS.includes(field)) throw new GameRecordError(field, `unknown field: ${field}`);
  }

  if (value.game !== GAME) throw invalid('game', value.game);
  if (value.contract_version !== CONTRACT_VERSION) {
    throw invalid('contract_version', value.contract_version);
  }
  if (value.ruleset !== RULESET) throw invalid('ruleset', value.ruleset);
  if (!isPlyCap(value.ply_cap)) throw invalid('ply_cap', value.ply_cap);
  if (!isPlainObject(value.provenance)) throw invalid('provenance', value.provenance);
  const status = pairStatus(value.result, value.reason);
  if (!status) {
    throw new GameRecordError(
      'result',
      `invalid result and reason: ${show(value.result)}, ${show(value.reason)}`,
    );
  }
  const initial = readInitialFen(value.initial_fen);
  const moves = readMoves(value.moves_uci);

  let game: GameState;
  try {
    game = replay(initial, moves, value.ply_cap);
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
    throw new GameRecordError('moves_uci', cause.message, { cause });
  }

  // Resignation and agreement end a game the rules have not ended (§6).
  const byPlayers = status.reason === 'resignation' || status.reason === 'agreement';
  const expected = byPlayers ? 'ongoing' : status.result;
  if (game.result !== expected || (!byPlayers && game.reason !== status.reason)) {
    throw new GameRecordError(
      'result',
      `the record says ${status.result} (${String(status.reason)}), ` +
        `but the moves give ${game.result} (${String(game.reason)})`,
    );
  }
  if (status.reason === 'resignation') {
    return game.resign(status.result === 'white_win' ? 'black' : 'white');
  }
  return status.reason === 'agreement' ? game.agreeDraw() : game;
}

function readInitialFen(fen: unknown): Position {
  if (typeof fen !== 'string') throw invalid('initial_fen', fen);
  try {
    // FEN has one form, so a FEN that is accepted is canonical (contract §4.1).
    return parseFen(fen).position;
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    throw new GameRecordError('initial_fen', `invalid initial_fen: ${cause.message}`, { cause });
  }
}

function readMoves(moves: unknown): Move[] {
  if (!Array.isArray(moves)) throw invalid('moves_uci', moves);
  return Array.from(moves as unknown[], (text, i) => {
    try {
      if (typeof text === 'string') return parseUciMove(text);
    } catch (cause) {
      if (!(cause instanceof SyntaxError)) throw cause;
    }
    throw new GameRecordError('moves_uci', `move ${i + 1} is not a UCI move: ${show(text)}`);
  });
}

/** A JSON object: not an array, and not a class instance such as a Date. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function invalid(field: string, value: unknown): GameRecordError {
  return new GameRecordError(field, `invalid ${field}: ${show(value)}`);
}

function show(value: unknown): string {
  // JSON.stringify gives undefined for undefined.
  return JSON.stringify(value) ?? String(value);
}
