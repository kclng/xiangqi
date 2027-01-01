/**
 * Game records: the JSON form of a game (docs/contract.md §6).
 *
 * `readGameRecord` takes an already-parsed JSON value and accepts exactly the
 * records the contract allows, replaying the moves to check the result.
 */

import { type Move, formatIccsMove, parseIccsMove } from './coords.js';
import { formatFen, parseFen } from './fen.js';
import { type GameState, isPlyCap, replay } from './game.js';
import type { Position } from './position.js';
import { type GameReason, type GameResult, RULESET, pairStatus } from './status.js';

/** The contract version this engine implements and writes (docs/contract.md). */
export const CONTRACT_VERSION = 1;
/** Nothing about games has changed since version 0, so its records are still read. */
const READABLE: readonly unknown[] = [0, CONTRACT_VERSION];

export interface GameRecord {
  readonly contract_version: typeof CONTRACT_VERSION;
  readonly ruleset: typeof RULESET;
  /** Canonical FEN of the starting position. */
  readonly initial_fen: string;
  readonly moves_iccs: readonly string[];
  readonly ply_cap: number | null;
  readonly result: GameResult;
  readonly reason: GameReason | null;
  /** Where the game came from. Free-form, and never interpreted here. */
  readonly provenance: Readonly<Record<string, unknown>>;
}

const FIELDS: readonly string[] = [
  'contract_version',
  'ruleset',
  'initial_fen',
  'moves_iccs',
  'ply_cap',
  'result',
  'reason',
  'provenance',
] satisfies (keyof GameRecord)[];

/** Why a record was rejected. A RangeError, as a record is object input (engine/README.md). */
export class GameRecordError extends RangeError {
  /**
   * The top-level field at fault, or null when the record is not an object. A
   * result or reason that is not allowed, or that the moves do not give, is
   * reported as `result`. An engine convenience, not part of the contract.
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
    contract_version: CONTRACT_VERSION,
    ruleset: RULESET,
    initial_fen: formatFen(game.initialPosition),
    moves_iccs: game.moves.map(formatIccsMove),
    ply_cap: game.plyCap,
    result: game.result,
    reason: game.reason,
    provenance: { ...provenance },
  };
}

/**
 * Validate a record (contract §6) and return the game it describes. Takes the
 * output of `JSON.parse`; throws GameRecordError if anything is wrong.
 *
 * A GameState has no provenance: keep the record's own `provenance` and pass it
 * to `toGameRecord` when saving the game again.
 */
export function readGameRecord(value: unknown): GameState {
  if (!isPlainObject(value)) throw new GameRecordError(null, 'a game record must be an object');
  for (const field of FIELDS) {
    if (!Object.hasOwn(value, field)) throw new GameRecordError(field, `missing field: ${field}`);
  }
  for (const field of Object.keys(value)) {
    if (!FIELDS.includes(field)) throw new GameRecordError(field, `unknown field: ${field}`);
  }

  if (!READABLE.includes(value.contract_version)) {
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
  const moves = readMoves(value.moves_iccs);

  let game: GameState;
  try {
    game = replay(initial, moves, value.ply_cap);
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
    throw new GameRecordError('moves_iccs', cause.message, { cause });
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
    return game.resign(status.result === 'red_win' ? 'black' : 'red');
  }
  return status.reason === 'agreement' ? game.agreeDraw() : game;
}

function readInitialFen(fen: unknown): Position {
  if (typeof fen !== 'string') throw invalid('initial_fen', fen);
  let parsed;
  try {
    parsed = parseFen(fen, { mode: 'permissive' });
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    throw new GameRecordError('initial_fen', `invalid initial_fen: ${cause.message}`, { cause });
  }
  if (parsed.normalizations.length > 0) {
    throw new GameRecordError('initial_fen', `initial_fen is not canonical: ${show(fen)}`);
  }
  return parsed.position;
}

function readMoves(moves: unknown): Move[] {
  if (!Array.isArray(moves)) throw invalid('moves_iccs', moves);
  return Array.from(moves as unknown[], (text, i) => {
    try {
      if (typeof text === 'string') return parseIccsMove(text);
    } catch (cause) {
      if (!(cause instanceof SyntaxError)) throw cause;
    }
    throw new GameRecordError('moves_iccs', `move ${i + 1} is not an ICCS move: ${show(text)}`);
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
