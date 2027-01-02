import { describe, expect, it } from 'vitest';
import {
  initialPosition,
  legalMoves,
  parseFen,
  parseUciMove,
  playMove,
  positionKey,
} from '../src/index.js';

const after = (...moves: string[]) =>
  moves.reduce((p, m) => playMove(p, parseUciMove(m)), initialPosition());

describe('position identity', () => {
  it('ignores the counters, which equality does not', () => {
    const knights = after('g1f3', 'g8f6', 'f3g1', 'f6g8');
    expect(positionKey(knights)).toBe(positionKey(initialPosition()));
    expect(knights.equals(initialPosition())).toBe(false);
    expect(after().equals(initialPosition())).toBe(true);
  });

  it('counts an en passant square only where a capture is legal', () => {
    // After e2e4 no Black pawn can take, so the key is that of the same board without d3.
    const e4 = after('e2e4');
    expect(e4.enPassant).toBeNull();
    expect(positionKey(e4)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -');
    const ready = after('e2e4', 'a7a6', 'e4e5', 'd7d5');
    expect(positionKey(ready)).toBe('rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6');
  });

  it('keeps the castling rights apart', () => {
    const a = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1').position;
    const b = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w Kkq - 0 1').position;
    expect(positionKey(a)).not.toBe(positionKey(b));
    expect(b.castling).toBe('Kkq');
    expect(parseFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1').position.castling).toBe('');
  });
});

describe('positions', () => {
  it('do not change when a move is played from them', () => {
    const start = initialPosition();
    const moves = legalMoves(start);
    playMove(start, moves[0]!);
    expect(legalMoves(start)).toEqual(moves);
    expect(start.sideToMove).toBe('white');
  });
});
