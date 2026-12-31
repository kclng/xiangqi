/**
 * The board and side-to-move fields of a canonical FEN (contract §3.1). Shared
 * by formatFen and by position identity, which is exactly these two fields
 * (contract §5.1).
 */

import { FILES, RANKS } from '../coords.js';
import type { Board } from './board.js';
import { RED } from './codes.js';

/** FEN letter by piece code + 7: Black (lowercase), empty, Red (uppercase). */
const LETTERS = 'pcrnbak.KABNRCP';

/** `<board> <side>`: equal strings mean the same position for repetition. */
export function placementKey(board: Board): string {
  const squares = board.squares;
  let out = '';
  for (let rank = RANKS - 1; rank >= 0; rank--) {
    let empty = 0;
    for (let sq = rank * FILES; sq < (rank + 1) * FILES; sq++) {
      const code = squares[sq]!;
      if (code === 0) {
        empty++;
        continue;
      }
      if (empty > 0) out += empty;
      empty = 0;
      out += LETTERS[code + 7]!;
    }
    if (empty > 0) out += empty;
    out += rank > 0 ? '/' : ' ';
  }
  return out + (board.side === RED ? 'w' : 'b');
}
