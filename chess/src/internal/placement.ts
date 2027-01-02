/**
 * The first four fields of a canonical FEN (docs/chess-contract.md §4.1): board, side, castling
 * and en passant. Shared by formatFen and by position identity, which is exactly these fields.
 */

import { FILES, RANKS } from '../coords.js';
import type { Board } from './board.js';
import { CASTLING_LETTERS, PIECE_LETTERS, WHITE } from './codes.js';
import { fileOfSq, rankOfSq } from './geometry.js';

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
      out += PIECE_LETTERS[code + 6]!;
    }
    if (empty > 0) out += empty;
    out += rank > 0 ? '/' : ' ';
  }
  out += board.side === WHITE ? 'w ' : 'b ';
  let castling = '';
  for (let i = 0; i < 4; i++)
    if ((board.castling & (1 << i)) !== 0) castling += CASTLING_LETTERS[i];
  out += `${castling || '-'} `;
  // Only when a capture is legal, so that equal positions have equal keys.
  const ep = board.enPassant;
  return out + (board.canTakeEnPassant() ? `${'abcdefgh'[fileOfSq(ep)]}${rankOfSq(ep) + 1}` : '-');
}
