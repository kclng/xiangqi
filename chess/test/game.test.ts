import { describe, expect, it } from 'vitest';
import {
  GameState,
  formatFen,
  formatUciMove,
  initialPosition,
  legalMoves,
  parseFen,
  parseUciMove,
} from '../src/index.js';

const at = (fen: string, plyCap: number | null = null): GameState =>
  GameState.start(parseFen(fen).position, { plyCap });
const play = (game: GameState, moves: string): GameState =>
  moves
    .split(' ')
    .filter(Boolean)
    .reduce((g, m) => g.applyMove(parseUciMove(m)), game);
const status = (game: GameState): string => `${game.result} ${String(game.reason)}`;

describe('the start of a game', () => {
  it('is the initial position, ongoing, with no moves and no cap', () => {
    const game = GameState.start();
    expect(game.position.equals(game.initialPosition)).toBe(true);
    expect(formatFen(game.position)).toBe(formatFen(initialPosition()));
    expect([status(game), game.moves, game.plyCap, game.ruleset]).toEqual([
      'ongoing null',
      [],
      null,
      'chess-v1',
    ]);
    expect(game.legalMoves()).toEqual(legalMoves(initialPosition()));
    expect(game.occurrences).toBe(1);
  });

  it('refuses a ply cap that is not a whole number of at least 1', () => {
    for (const plyCap of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '3' as unknown as number]) {
      expect(() => GameState.start(initialPosition(), { plyCap })).toThrow(RangeError);
    }
  });

  it('judges a loaded position, in the order of the contract', () => {
    expect(status(at('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1'))).toBe('white_win checkmate');
    expect(status(at('k7/8/1Q6/2K5/8/8/8/8 b - - 100 80'))).toBe('draw stalemate');
    expect(status(at('4k3/8/8/8/8/8/8/4K3 w - - 100 80'))).toBe('draw insufficient_material');
    expect(status(at('4k3/8/8/8/8/8/8/R3K3 w - - 100 80'))).toBe('draw fifty_moves');
    expect(status(at('4k3/8/8/8/8/8/8/R3K3 w - - 99 80'))).toBe('ongoing null');
  });
});

describe('the endings', () => {
  it('counts a third occurrence as a draw, with the loaded position as the first', () => {
    const knights = 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1';
    const game = play(GameState.start(), knights);
    expect([status(game), game.occurrences]).toEqual(['ongoing null', 2]);
    const third = play(game, 'f6g8');
    expect([status(third), third.occurrences]).toEqual(['draw repetition', 3]);
    expect(third.legalMoves()).toEqual([]);
  });

  it('counts the same board after e4 as the same position, as no pawn could take en passant', () => {
    const game = play(GameState.start(), 'e2e4 g8f6 g1f3 f6g8 f3g1 g8f6 g1f3 f6g8 f3g1');
    expect(status(game)).toBe('draw repetition');
  });

  it('does not count boards as the same after the castling rights were lost', () => {
    const game = play(GameState.start(), 'e2e4 e7e5 e1e2 e8e7 e2e1 e7e8 e1e2 e8e7 e2e1 e7e8');
    expect([status(game), game.occurrences]).toEqual(['ongoing null', 2]);
  });

  it('does not count boards as the same while one side could take en passant', () => {
    // After d7d5 White may take on d6; once it cannot, the same board is a new position.
    const start = at('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1');
    const game = play(start, 'd7d5 e1d1 e8d8 d1e1 d8e8 e1d1 e8d8 d1e1 d8e8');
    expect([status(game), game.occurrences]).toEqual(['ongoing null', 2]);
    // The boards with Black to move had no en passant square, and come up a third time.
    expect(status(play(game, 'e1d1'))).toBe('draw repetition');
  });

  it('ends at a counter of 100, unless that move gives mate', () => {
    const game = at('7k/5Q2/6K1/8/8/8/8/8 w - - 99 80');
    expect(status(play(game, 'f7g7'))).toBe('white_win checkmate');
    expect(status(play(game, 'f7e7'))).toBe('draw fifty_moves');
  });

  it('calls a third occurrence at a counter of 100 a repetition', () => {
    const game = play(
      at('r3k3/8/8/8/8/8/8/4K2R w - - 92 60'),
      'h1h2 a8a7 h2h1 a7a8 h1h2 a8a7 h2h1',
    );
    expect([status(game), game.position.halfmove]).toEqual(['ongoing null', 99]);
    const third = play(game, 'a7a8');
    expect([status(third), third.position.halfmove, third.occurrences]).toEqual([
      'draw repetition',
      100,
      3,
    ]);
  });

  it('tells stalemate from mate', () => {
    const game = at('k7/2K5/8/8/8/8/8/1Q6 w - - 0 1');
    expect(status(play(game, 'b1b6'))).toBe('draw stalemate');
    expect(status(play(game, 'b1a1'))).toBe('white_win checkmate');
  });

  it('draws with too few pieces, but not with two knights or bishops of both colors', () => {
    expect(status(at('4k3/8/8/8/8/8/8/2N1K3 w - - 0 1'))).toBe('draw insufficient_material');
    expect(status(at('4k3/8/8/8/8/8/8/2B1K3 w - - 0 1'))).toBe('draw insufficient_material');
    expect(status(at('4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1'))).toBe('draw insufficient_material');
    expect(status(at('4k3/8/8/8/8/8/8/1NN1K3 w - - 0 1'))).toBe('ongoing null');
    expect(status(at('4k3/8/8/8/8/8/8/1n1NK3 w - - 0 1'))).toBe('ongoing null');
    expect(status(at('4kb2/8/8/8/8/8/8/3BK3 w - - 0 1'))).toBe('ongoing null');
    expect(status(at('4k3/8/8/8/8/8/P7/2B1K3 w - - 0 1'))).toBe('ongoing null');
    // A capture that leaves too few pieces ends the game at once.
    expect(status(play(at('4k3/8/8/8/8/8/3r4/2B1K3 w - - 0 1'), 'e1d2'))).toBe(
      'draw insufficient_material',
    );
  });

  it('calls a stalemate with too few pieces a stalemate, as no legal move comes first', () => {
    expect(status(at('k7/8/1K1B4/8/8/8/8/8 b - - 0 1'))).toBe('draw stalemate');
  });

  it('puts every rule of the game before the ply cap, on the same move', () => {
    expect(status(play(at('k7/2K5/8/8/8/8/8/1Q6 w - - 0 1', 1), 'b1a1'))).toBe(
      'white_win checkmate',
    );
    expect(status(play(at('k7/2K5/8/8/8/8/8/1Q6 w - - 0 1', 1), 'b1b6'))).toBe('draw stalemate');
    expect(status(play(at('4k3/8/8/8/8/8/3r4/2B1K3 w - - 0 1', 1), 'e1d2'))).toBe(
      'draw insufficient_material',
    );
    const shuffle = 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8';
    expect(status(play(GameState.start(initialPosition(), { plyCap: 8 }), shuffle))).toBe(
      'draw repetition',
    );
    expect(status(play(at('4k3/8/8/8/8/8/8/R3K3 w - - 99 80', 1), 'a1a2'))).toBe(
      'draw fifty_moves',
    );
  });

  it('ends at the ply cap, after the rules of the game', () => {
    const game = at('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 2);
    expect(status(play(game, 'a1a2'))).toBe('ongoing null');
    expect(status(play(game, 'a1a2 e8d8'))).toBe('draw ply_cap');
    expect(status(play(at('4k3/8/8/8/8/8/8/R3K3 w - - 98 80', 2), 'a1a2 e8d8'))).toBe(
      'draw fifty_moves',
    );
  });
});

describe('playing', () => {
  it('keeps each game as it was', () => {
    const start = GameState.start();
    const next = play(start, 'e2e4');
    expect(start.moves).toEqual([]);
    expect(next.moves.map(formatUciMove)).toEqual(['e2e4']);
    expect(Object.isFrozen(next)).toBe(true);
  });

  it('keeps the promotion in the moves', () => {
    const game = play(at('4k3/P7/8/8/8/8/8/4K3 w - - 0 1'), 'a7a8n');
    expect(game.moves).toEqual([parseUciMove('a7a8n')]);
  });

  it('refuses an illegal move, a move after the end, and a move at move 999,999 for Black', () => {
    expect(() => play(GameState.start(), 'e2e5')).toThrow(RangeError);
    expect(() => play(GameState.start(), 'e7e5')).toThrow(RangeError);
    expect(() => play(at('4k3/P7/8/8/8/8/8/4K3 w - - 0 1'), 'a7a8')).toThrow(RangeError);
    const over = at('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
    expect(() => over.applyMove(parseUciMove('h8h7'))).toThrow(RangeError);
    expect(() => at('4k3/8/8/8/8/8/8/R3K3 b - - 0 999999').applyMove(parseUciMove('e8d8'))).toThrow(
      RangeError,
    );
  });

  it('lets either side resign on either turn, and both agree to a draw', () => {
    const game = GameState.start();
    expect(status(game.resign('white'))).toBe('black_win resignation');
    expect(status(game.resign('black'))).toBe('white_win resignation');
    expect(status(game.agreeDraw())).toBe('draw agreement');
    expect(game.agreeDraw().legalMoves()).toEqual([]);
    expect(() => game.resign('white').agreeDraw()).toThrow(RangeError);
    expect(() => game.resign('red' as 'white')).toThrow(RangeError);
  });

  it('knows check, which is not a status', () => {
    const game = play(GameState.start(), 'e2e4 f7f6 d1h5');
    expect([game.inCheck, status(game)]).toEqual([true, 'ongoing null']);
  });
});
