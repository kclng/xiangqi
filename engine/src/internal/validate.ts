/**
 * Position checks from contract §3.2, shared by parseFen and
 * Position.fromPieces.
 *
 * - "playable": what permissive FEN parsing checks. Every Position the engine
 *   creates passes this level, so movement is always defined: exactly one
 *   general per side, generals in their palaces, advisors and elephants on
 *   their points, and the side not to move not in check.
 * - "realistic": what strict parsing checks: playable, plus soldier squares and
 *   piece counts.
 */

import { SQUARES } from '../coords.js';
import type { Board } from './board.js';
import type { Side } from './codes.js';
import { ADVISOR, BLACK, ELEPHANT, GENERAL, RED, SOLDIER } from './codes.js';
import { inPalace, isAdvisorPoint, isElephantPoint, soldierAllowed } from './geometry.js';

export type PositionProblemCode =
  'generals' | 'palace' | 'advisor' | 'elephant' | 'check' | 'soldier' | 'piece_count';

export type CheckLevel = 'playable' | 'realistic';

const MAX_COUNT = [0, 1, 2, 2, 2, 2, 2, 5];
const TYPE_NAME = ['', 'general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'];

/** The first problem found, or null if the position passes `level`. */
export function positionProblem(
  board: Board,
  level: CheckLevel,
): { code: PositionProblemCode; message: string } | null {
  const realistic = level === 'realistic';
  const counts = [new Array<number>(8).fill(0), new Array<number>(8).fill(0)];
  for (let sq = 0; sq < SQUARES; sq++) {
    const code = board.squares[sq]!;
    if (code === 0) continue;
    const side: Side = code > 0 ? RED : BLACK;
    const type = Math.abs(code);
    counts[side === RED ? 0 : 1]![type]!++;
    const who = side === RED ? 'Red' : 'Black';
    if (type === GENERAL && !inPalace(side, sq)) {
      return { code: 'palace', message: `${who} general outside its palace` };
    }
    if (type === ADVISOR && !isAdvisorPoint(side, sq)) {
      return { code: 'advisor', message: `${who} advisor off its advisor points` };
    }
    if (type === ELEPHANT && !isElephantPoint(side, sq)) {
      return { code: 'elephant', message: `${who} elephant off its elephant points` };
    }
    if (realistic && type === SOLDIER && !soldierAllowed(side, sq)) {
      return { code: 'soldier', message: `${who} soldier on a square it can never reach` };
    }
  }
  for (const [i, who] of [
    [0, 'Red'],
    [1, 'Black'],
  ] as const) {
    if (counts[i]![GENERAL] !== 1) {
      return {
        code: 'generals',
        message: `${who} has ${counts[i]![GENERAL]} generals; 1 expected`,
      };
    }
    if (realistic) {
      for (let type = ADVISOR; type <= SOLDIER; type++) {
        if (counts[i]![type]! > MAX_COUNT[type]!) {
          return { code: 'piece_count', message: `${who} has too many ${TYPE_NAME[type]}s` };
        }
      }
    }
  }
  if (board.inCheck(-board.side as Side)) {
    return { code: 'check', message: 'the side not to move is in check' };
  }
  return null;
}
