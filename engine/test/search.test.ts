import { describe, expect, it } from 'vitest';
import {
  GameState,
  INITIAL_FEN,
  MAX_TEMPERATURE,
  type Move,
  WIN_SCORE,
  colorSwapPosition,
  formatFen,
  formatIccsMove,
  greedyMove,
  isForced,
  mirrorPosition,
  parseFen,
  parseIccsMove,
  randomFor,
  randomMove,
  search,
} from '../src/index.js';
import { PLACEMENT, evaluate, gain } from '../src/internal/evaluate.js';
import { boardOf } from '../src/position.js';
import { rng } from './rng.js';

const start = (fen: string, ...moves: string[]): GameState =>
  moves.reduce(
    (game, move) => game.applyMove(parseIccsMove(move)),
    GameState.start(parseFen(fen, { mode: 'permissive' }).position),
  );
const play = (game: GameState, moves: readonly Move[]): GameState =>
  moves.reduce((g, move) => g.applyMove(move), game);
const iccs = (moves: readonly Move[]): string => moves.map(formatIccsMove).join(' ');

/**
 * What `search` must return, worked out the slow way: every line in full, on the public
 * API, evaluating the whole board each time. No pruning, ordering or incremental work.
 * It shares `evaluate` and the rule for where to stop looking with the search, so it
 * cannot show whether those are any good.
 */
function minimax(game: GameState, depth: number, ply = 0, budget = { left: Infinity }): number {
  if (--budget.left < 0) throw new Error('too many positions');
  const { sideToMove } = game.position;
  if (game.isOver) {
    // Stalemate without check is only seen while there is depth left.
    if (game.reason === 'stalemate' && depth <= 0) return evaluate(boardOf(game.position));
    if (game.result === 'draw') return 0;
    return (game.result === 'red_win') === (sideToMove === 'red')
      ? WIN_SCORE - ply
      : ply - WIN_SCORE;
  }
  const quiescent = depth <= 0 && !game.inCheck;
  let best = quiescent ? evaluate(boardOf(game.position)) : -Infinity;
  for (const move of game.legalMoves()) {
    if (quiescent && !game.position.pieceAt(move.to)) continue;
    best = Math.max(best, 0 - minimax(game.applyMove(move), depth - 1, ply + 1, budget));
  }
  return best;
}

/** The line has to be legal, and to end in a position that is worth the score. */
function expectLineWorth({ line, score, depth }: ReturnType<typeof search>, game: GameState) {
  const end = minimax(play(game, line), depth - line.length, line.length);
  expect(line.length % 2 === 0 ? end : 0 - end).toBe(score);
}

describe('search agrees with plain minimax', () => {
  const CHECKS = ['e1f1', 'f9e9', 'f1e1', 'e9f9'];
  const CHASE = '5k3/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1';
  /** Red mates in three plies: a7a8, any reply, b6b9. */
  const LADDER = '4k4/9/R8/1R7/9/9/9/9/9/3K5';
  /** Red is behind, and may complete a third repetition without a perpetual check. */
  const repetition = start(
    '3k5/9/9/r8/9/9/9/8p/9/R4K3 b - - 0 1',
    ...['a6b6', 'a0b0', 'b6a6', 'b0a0', 'a6b6', 'a0b0', 'b6a6'],
  );
  const cases: [string, GameState, number][] = [
    ['an ending with chariots', start('3k5/4a4/9/4r4/9/2P6/9/9/4A4/R3K4 w - - 0 1'), 3],
    ['cannons and screens', start('3k1a3/4c4/9/4p4/9/4C4/9/4B4/4A4/4K4 b - - 0 1'), 3],
    ['horses and soldiers', start('3ak4/9/2n6/9/2P3p2/9/3p5/4N4/9/4K4 w - - 0 1'), 3],
    [
      'a crowd of soldiers',
      start('3k5/9/2n1b4/2p1p1p2/3P1P3/2p1p1p2/2P1P1P2/2N1C4/9/4K4 w - - 0 1'),
      1,
    ],
    ['exchanges with every piece', start('3k5/9/4b4/2p1n4/3r1P3/2C1N4/2P6/4C4/9/4K4 b - - 0 1'), 2],
    ['a win too late for the 60-move draw', start(`${LADDER} w - - 118 90`), 3],
    ['a win on the very last move before it', start(`${LADDER} w - - 117 90`), 3],
    ['perpetual check, the checking side to move', start(CHASE, ...CHECKS, 'e1f1', 'f9e9'), 3],
    ['perpetual check, the other side to move', start(CHASE, ...CHECKS, 'e1f1', 'f9e9', 'f1e1'), 3],
    ['a repetition that saves the losing side', repetition, 3],
  ];
  it('the cases above depend on the rules they name', () => {
    const score = (game: GameState, depth: number): number => search(game, { depth }).score;
    expect(score(start(`${LADDER} w - - 118 90`), 3)).toBe(0);
    expect(score(start(`${LADDER} w - - 117 90`), 4)).toBe(WIN_SCORE - 3);
    expect(score(start('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 119 90'), 4)).toBe(WIN_SCORE - 1);
    for (const depth of [1, 2, 3]) {
      expect(search(repetition, { depth })).toMatchObject({
        score: 0,
        move: parseIccsMove('b0a0'),
      });
    }
    const capped = GameState.start(parseFen(`${LADDER} w - - 0 90`).position, { plyCap: 2 });
    expect(score(capped, 3)).toBe(0);
  });

  it.each(cases)('%s', (_, game, depth) => {
    for (let d = 1; d <= depth; d++) {
      const result = search(game, { depth: d });
      if (result.depth === d) expect(result.score).toBe(minimax(game, d));
      else expect(isForced(result.score) || game.legalMoves().length === 1).toBe(true);
      // The move and the line have to be worth the score.
      const after = play(game, [result.move]);
      expect(-minimax(after, result.depth - 1, 1) + 0).toBe(result.score);
      expectLineWorth(result, game);
    }
  });

  it('in positions from random games', () => {
    const random = rng(7);
    let compared = 0;
    for (let i = 0; i < 25; i++) {
      let game = GameState.start();
      const plies = 40 + Math.floor(random() * 200);
      while (!game.isOver && game.moves.length < plies) {
        game = game.applyMove(randomMove(game, random));
      }
      if (game.isOver) continue;
      for (const depth of [1, 2]) {
        let expected: number;
        try {
          expected = minimax(game, depth, 0, { left: 1500 });
        } catch {
          break; // too many exchanges to follow without pruning
        }
        const result = search(game, { depth });
        expect(result.score).toBe(expected);
        expectLineWorth(result, game);
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(10);
  }, 30_000);
});

describe('search', () => {
  it.each([
    ['one move', '4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90', 1],
    ['two moves', '4k4/9/R8/1R7/9/9/9/9/9/3K5 w - - 0 90', 3],
  ])('wins in %s, and does not look further than it needs to', (_, fen, plies) => {
    const game = start(fen);
    const result = search(game, { depth: 6 });
    expect(result.score).toBe(WIN_SCORE - plies);
    expect(result.depth).toBe(plies);
    expect(result.line).toHaveLength(plies);
    expect(play(game, result.line).result).toBe('red_win');
  });

  it('wins by stalemate, which takes one more ply to see', () => {
    const game = start('3k5/9/4P4/9/9/9/9/9/9/4K4 w - - 0 90');
    const result = search(game, { depth: 4 });
    expect(result).toMatchObject({ score: WIN_SCORE - 1, depth: 2 });
    expect(play(game, result.line).reason).toBe('stalemate');
  });

  it('sees that the other side wins by force', () => {
    const game = start('4k4/9/R8/1R7/9/9/p8/9/9/3K5 w - - 0 90', 'a7a8');
    expect(search(game, { depth: 4 }).score).toBe(2 - WIN_SCORE);
  });

  it('takes a loose piece, and leaves a protected one', () => {
    const free = start('3k5/9/9/9/r8/9/9/9/9/R4K3 w - - 0 1');
    expect(iccs([search(free, { depth: 2 }).move])).toBe('a0a5');
    const defended = start('2bk5/9/4b4/9/2p6/9/9/9/9/2R2K3 w - - 0 1');
    expect(iccs([search(defended, { depth: 3 }).move])).not.toBe('c0c5'); // the elephant does
  });

  it('takes the win when the other side checks for ever, and does not do it itself', () => {
    const CHECKS = ['e1f1', 'f9e9', 'f1e1', 'e9f9'];
    const chase = start('5k3/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1', ...CHECKS, 'e1f1', 'f9e9');
    expect(iccs([search(chase, { depth: 2 }).move])).not.toBe('f1e1');
    const claim = search(chase.applyMove(parseIccsMove('f1e1')), { depth: 2 });
    expect(claim.score).toBe(WIN_SCORE - 1);
    expect(iccs(claim.line)).toBe('e9f9');
  });

  it('gives the same result every time, and leaves the game alone', () => {
    const game = start(INITIAL_FEN, 'h2e2', 'h9g7');
    const first = search(game, { depth: 4 });
    expect(search(game, { depth: 4 })).toEqual(first);
    expect(first.depth).toBe(4);
    expect(iccs(game.moves)).toBe('h2e2 h9g7');
  });

  it('scores a position the same after mirroring it or swapping the colors', () => {
    const { position } = start(INITIAL_FEN, 'h2e2', 'h9g7', 'h0g2', 'i9h9', 'c3c4');
    const score = (p: typeof position): number => search(GameState.start(p), { depth: 3 }).score;
    expect(score(mirrorPosition(position))).toBe(score(position));
    expect(score(colorSwapPosition(position))).toBe(score(position));
  });

  it('also has the score of one ply less', () => {
    for (const game of [
      GameState.start(),
      GameState.start().applyMove(parseIccsMove('h2h9')),
      start('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90'), // a mate in 1
      start('3k5/9/9/9/9/9/9/9/4r4/4K4 w - - 0 1'), // in check
      start('5k2R/9/9/9/9/9/9/9/9/3K5 b - - 1 1'), // one legal move
    ]) {
      for (const depth of [2, 3, 4]) {
        expect(search(game, { depth }).shallow).toBe(search(game, { depth: depth - 1 }).score);
      }
      const one = search(game, { depth: 1 });
      expect(one.shallow).toBe(one.score);
    }
  });

  it('stops when told to, with the last depth it finished', () => {
    const game = GameState.start();
    expect(search(game, { depth: 64, shouldStop: () => true })).toEqual(
      expect.objectContaining({ depth: 1, move: search(game, { depth: 1 }).move }),
    );
    let polls = 0;
    const later = search(game, { depth: 64, shouldStop: () => ++polls > 20 });
    expect(later.depth).toBeGreaterThan(1);
    const { nodes, ...rest } = search(game, { depth: later.depth });
    expect(later).toMatchObject(rest);
    expect(later.nodes).toBeGreaterThanOrEqual(nodes);
  });

  it('can be stopped before depth 1 is finished, and still has a move', () => {
    // Made up to have endless exchanges: depth 1 visits about two million positions.
    const game = start(
      '2b1Pab2/4PP3/2Na1k3/3n3P1/1c2pcrN1/p1n2r3/Pp4R2/B2K2RC1/2C6/1pBA1A1p1 w - - 0 1',
    );
    const result = search(game, { depth: 6, shouldStop: () => true });
    expect(result).toMatchObject({ depth: 0, move: greedyMove(game, () => 0) });
    expect(result.nodes).toBeLessThanOrEqual(1024);
    expect(result.score).toBe(evaluate(boardOf(game.position)));
    expect(result.line).toEqual([result.move]);
  });

  it('does not think long about an only move', () => {
    const game = start('3k5/9/9/9/9/9/9/9/R8/1R3K3 b - - 0 1', 'd9e9', 'b0b9');
    expect(game.legalMoves()).toHaveLength(1);
    expect(search(game, { depth: 20 }).depth).toBe(1);
  });

  it('refuses a finished game and a bad depth', () => {
    expect(() => search(GameState.start().resign('red'), { depth: 1 })).toThrow(RangeError);
    for (const depth of [0, -1, 1.5, 65, NaN]) {
      expect(() => search(GameState.start(), { depth })).toThrow(RangeError);
    }
  });
});

describe('temperature', () => {
  const choose = (game: GameState, depth: number, temperature: number, seed: number) =>
    search(game, { depth, temperature, random: randomFor(game, seed) });

  it.each([
    ['3k5/9/9/9/9/9/9/9/2p6/R4K3 w - - 0 1', 60],
    ['4k4/9/9/4p4/9/9/4P4/9/9/2B1K1B2 w - - 0 1', 5],
    ['4k4/9/9/4p4/9/9/4P4/9/9/2B1K1B2 w - - 0 1', 1],
  ])(
    'chooses as often as exp(score / temperature) says: %s at %d',
    (fen, temperature) => {
      const game = start(fen);
      const scores = new Map(
        game
          .legalMoves()
          .map((move) => [formatIccsMove(move), 0 - minimax(game.applyMove(move), 1, 1)] as const),
      );
      const highest = Math.max(...scores.values());
      const weight = (score: number): number => Math.exp((score - highest) / temperature);
      const total = [...scores.values()].reduce((sum, score) => sum + weight(score), 0);
      const samples = 10_000;
      const counts = new Map<string, number>();
      for (let seed = 0; seed < samples; seed++) {
        const { move, score } = choose(game, 2, temperature, seed);
        const name = formatIccsMove(move);
        expect(score).toBe(scores.get(name)); // the real score, without the random part
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      expect(counts.size).toBeGreaterThan(1);
      for (const [name, score] of scores) {
        const expected = weight(score) / total;
        const slack = 4 * Math.sqrt((expected * (1 - expected)) / samples) + 0.001;
        expect(Math.abs((counts.get(name) ?? 0) / samples - expected)).toBeLessThan(slack);
      }
    },
    30_000,
  );

  it('repeats itself for the same seed, and varies between seeds', () => {
    const game = GameState.start();
    const moves = [];
    for (let seed = 0; seed < 20; seed++) {
      const result = choose(game, 3, 20, seed);
      expect(choose(game, 3, 20, seed)).toEqual(result);
      moves.push(iccs([result.move]));
    }
    expect(new Set(moves).size).toBeGreaterThan(3);
  });

  it('never passes up a forced win or walks into a forced loss, however high', () => {
    const win = start('4k4/9/R8/1R7/9/9/9/9/9/3K5 w - - 0 90');
    const danger = start('4k4/9/R8/1R7/9/9/r8/9/4A4/3K5 b - - 0 90'); // a7a8 is threatened
    const safe = danger
      .legalMoves()
      .filter((move) => search(danger.applyMove(move), { depth: 3 }).score < 90_000)
      .map(formatIccsMove);
    // Every move loses here, and only e9f9 holds out for more than one move.
    const lost = start('4k4/R8/1R7/4c4/9/9/9/9/9/3AKA3 b - - 0 90');
    expect(safe.length).toBeGreaterThan(0);
    expect(safe.length).toBeLessThan(danger.legalMoves().length / 2);
    for (let seed = 0; seed < 50; seed++) {
      expect(choose(win, 3, MAX_TEMPERATURE, seed).score).toBe(WIN_SCORE - 3);
      expect(iccs([choose(lost, 4, MAX_TEMPERATURE, seed).move])).toBe('e9f9');
      expect(safe).toContain(iccs([choose(danger, 4, MAX_TEMPERATURE, seed).move]));
    }
  });

  it('at 0 changes nothing, and needs no random numbers', () => {
    const game = start(INITIAL_FEN, 'h2e2');
    expect(choose(game, 3, 0, 1)).toEqual(search(game, { depth: 3 }));
  });

  it('refuses bad temperatures, seeds and missing random numbers', () => {
    const game = GameState.start();
    for (const temperature of [-1, NaN, Infinity, MAX_TEMPERATURE + 1]) {
      expect(() => choose(game, 1, temperature, 1)).toThrow(RangeError);
    }
    for (const seed of [-1, 0.5, NaN, 2 ** 32]) {
      expect(() => randomFor(game, seed)).toThrow(RangeError);
    }
    expect(() => search(game, { depth: 1, temperature: 10 })).toThrow(RangeError);
    for (const bad of [1, -0.1, NaN]) {
      expect(() => search(game, { depth: 1, temperature: 10, random: () => bad })).toThrow(
        RangeError,
      );
    }
  });
});

describe('randomFor', () => {
  it('is the same after a position link, and unrelated after another move', () => {
    const at = (...moves: string[]): GameState => start(INITIAL_FEN, ...moves);
    const linked = start(formatFen(at('h2e2', 'h9g7').position));
    expect(randomFor(linked, 5)()).toBe(randomFor(at('h2e2', 'h9g7'), 5)());
    expect(randomFor(at('h2e2', 'b9c7'), 5)()).not.toBe(randomFor(at('h2e2', 'h9g7'), 5)());
  });

  it('depends on the seed and the position, and is spread evenly', () => {
    const game = GameState.start();
    const later = game.applyMove(parseIccsMove('h2e2'));
    const first = (g: GameState, seed: number): number => randomFor(g, seed)();
    expect(first(game, 1)).toBe(first(game, 1));
    expect(first(game, 1)).not.toBe(first(game, 2));
    expect(first(game, 1)).not.toBe(first(later, 1));
    const buckets = new Array<number>(10).fill(0);
    for (let seed = 0; seed < 10_000; seed++) buckets[Math.floor(first(game, seed) * 10)]!++;
    for (const count of buckets) expect(Math.abs(count - 1000)).toBeLessThan(150);
  });
});

describe('the evaluation', () => {
  it('has a number or a dot for all 50 squares of every table', () => {
    expect(Object.keys(PLACEMENT)).toHaveLength(7);
    for (const table of Object.values(PLACEMENT)) {
      const cells = table.trim().split(/\s+/);
      expect(cells).toHaveLength(50);
      for (const cell of cells) expect(cell).toMatch(/^(\.|-?\d+)$/);
    }
  });

  it('changes by the gain of each move, and is the same for both colors and mirrored', () => {
    const random = rng(3);
    for (let i = 0; i < 20; i++) {
      let game = GameState.start();
      while (!game.isOver && game.moves.length < 150) {
        const { position } = game;
        const board = boardOf(position);
        const before = evaluate(board);
        expect(evaluate(boardOf(mirrorPosition(position)))).toBe(before);
        expect(evaluate(boardOf(colorSwapPosition(position)))).toBe(before);
        const move = randomMove(game, random);
        const after = before + gain(board, board.side, move.from, move.to);
        game = game.applyMove(move);
        expect(evaluate(boardOf(game.position))).toBe(0 - after);
      }
    }
  });

  it('has its tables the right way up: soldiers gain by advancing, for both sides', () => {
    const value = (board: string, side: string): number =>
      evaluate(boardOf(start(`${board} ${side} - - 0 1`).position));
    const near = '3k5/9/4P4/9/9/9/9/9/9/5K3';
    const far = '3k5/9/9/9/9/9/4P4/9/9/5K3';
    expect(value(near, 'w')).toBeGreaterThan(value(far, 'w'));
    expect(value(near, 'b')).toBeLessThan(value(far, 'b'));
    const black = ['5k3/9/9/9/9/9/9/4p4/9/3K5', '5k3/9/9/4p4/9/9/9/9/9/3K5'] as const;
    expect(value(black[0], 'b')).toBeGreaterThan(value(black[1], 'b'));
    expect(value(black[0], 'b')).toBe(value(near, 'w')); // the same position, colors swapped
  });
});

describe('the simple bots', () => {
  it('random plays every legal move sooner or later, and nothing else', () => {
    const game = GameState.start();
    const random = rng(1);
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) seen.add(iccs([randomMove(game, random)]));
    expect([...seen].sort()).toEqual(game.legalMoves().map(formatIccsMove));
  });

  it('greedy does not lose at once by perpetual check', () => {
    const game = start(
      '5k3/9/9/9/9/9/p8/9/5R3/3K5 b - - 0 1',
      ...['f9e9', 'f1e1', 'e9f9', 'e1f1', 'f9e9', 'f1e1', 'e9f9'],
    );
    expect(game.applyMove(parseIccsMove('e1f1')).result).toBe('black_win');
    const chosen = new Set<string>();
    for (let seed = 0; seed < 300; seed++) chosen.add(iccs([greedyMove(game, rng(seed))]));
    expect(chosen.size).toBe(game.legalMoves().length - 1);
    expect(chosen).not.toContain('e1f1');
  });

  it('greedy takes the most valuable piece, but a win first', () => {
    const both = start('3k5/9/9/9/r7n/9/9/9/9/R4K2R w - - 0 1');
    expect(iccs([greedyMove(both, rng(1))])).toBe('a0a5');
    const mate = start('4k4/R8/1R7/9/9/9/9/9/r8/3K5 w - - 0 90');
    expect(iccs([greedyMove(mate, rng(1))])).toBe('b7b9');
  });

  it('both refuse a finished game', () => {
    const over = GameState.start().resign('red');
    expect(() => randomMove(over, rng(1))).toThrow(RangeError);
    expect(() => greedyMove(over, rng(1))).toThrow(RangeError);
  });
});
