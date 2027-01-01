import { describe, expect, it } from 'vitest';
import {
  GameState,
  WIN_SCORE,
  legalMoves,
  parseFen,
  parseIccsMove,
  parseSquare,
  search,
  squareName,
} from '@xiangqi/engine';
import { suggestionText, tipText } from '../src/text.js';
import { explain, sightOf } from '../src/tips.js';

const at = (fen?: string, ...moves: string[]): GameState =>
  moves.reduce(
    (game, move) => game.applyMove(parseIccsMove(move)),
    GameState.start(fen ? parseFen(fen).position : undefined),
  );
const why = (game: GameState, move: string, score = 0): readonly string[] =>
  tipText(explain(game, parseIccsMove(move), score), 2);

describe('explain', () => {
  it.each<[string, GameState, string, number, string, string]>([
    [
      'the only move',
      at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1', 'i0i9'),
      'f9f8',
      -900,
      'There is only one legal move.',
      'So there is nothing to choose.',
    ],
    [
      'a forced win',
      at('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90'),
      'b7b9',
      WIN_SCORE - 1,
      'You can force a win.',
      'Start with a check.',
    ],
    [
      'a lost game',
      at('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90'),
      'a8a7',
      3 - WIN_SCORE,
      'Black can force a win.',
      'This holds out the longest.',
    ],
    [
      'a check to get out of',
      at('3k5/9/9/9/9/4r4/9/9/9/3AKA3 w - - 0 1'),
      'f0e1',
      0,
      'You are in check.',
      'You can stop the check with another piece.',
    ],
    [
      'a mate to stop',
      at('3k5/9/9/9/9/9/8R/r8/1r7/4K4 w - - 0 1'),
      'i3a3',
      0,
      "Stop the opponent's threat.",
      'The chariot on a2 threatens to win at once.',
    ],
    [
      'a piece for nothing',
      at('3k5/9/9/n8/9/9/9/9/9/R3K4 w - - 0 1'),
      'a0a6',
      0,
      'Look for a hanging piece.',
      'The horse on a6 is not protected.',
    ],
    [
      'a cheap piece for a better one',
      at('2r1k4/9/4c4/9/9/9/9/9/9/3K4R w - - 0 1', 'i0i7', 'c9c7'),
      'i7e7',
      0,
      'Look for a bold capture.',
      'Take the cannon on e7, even at a cost.',
    ],
    [
      'a piece to save',
      at('3k5/9/9/9/r8/9/9/N8/9/4K4 w - - 0 1'),
      'a2c3',
      0,
      'Protect your own pieces.',
      'Your horse on a2 is attacked by a chariot.',
    ],
    [
      'a check',
      at('3k5/9/9/9/9/9/9/9/9/R4K3 w - - 0 1'),
      'a0a9',
      0,
      'Look for a check.',
      'Moving your chariot gives one.',
    ],
    [
      'a piece to attack',
      at('3k5/9/9/6n2/9/9/9/9/9/R4K3 w - - 0 1'),
      'a0a6',
      0,
      'Put some pressure on.',
      'You can attack the horse on g6.',
    ],
    [
      'a piece at home',
      at(),
      'h0g2',
      0,
      'Develop your pieces.',
      'A horse is still where it started.',
    ],
    [
      'a check from the piece behind',
      at('4k4/9/9/9/4P4/9/9/9/4R4/3K5 w - - 0 1'),
      'e5d5',
      0,
      'Look for a check.',
      'Moving your soldier gives one.',
    ],
    [
      'a capture that uncovers a check, so that the chariot cannot take back',
      at('4k4/9/9/9/r2nP4/9/9/9/4R4/3K5 w - - 0 40'),
      'e5d5',
      0,
      'Look for a check.',
      'Take the horse on d5 with check.',
    ],
    [
      'a piece for nothing, also if taking it gives check',
      at('3k5/9/9/3n5/9/9/9/9/9/3R1K3 w - - 0 40'),
      'd0d6',
      0,
      'Look for a hanging piece.',
      'The horse on d6 is not protected.',
    ],
    [
      'a good trade',
      at('3k5/1n7/9/r8/9/9/P8/9/9/C3K4 w - - 0 40'),
      'a0a6',
      0,
      'Look for a good trade.',
      'The chariot on a6 is worth more than it costs.',
    ],
    [
      'a capture with a second chariot behind it',
      at('r2k5/9/9/n8/9/9/9/9/R8/R3K4 w - - 0 40'),
      'a1a6',
      0,
      'Look for a good trade.',
      'The horse on a6 is worth more than it costs.',
    ],
    [
      'an even trade',
      at('3k5/1n7/9/r8/9/9/9/9/9/R3K4 w - - 0 40'),
      'a0a6',
      0,
      'Look for an even trade.',
      'You can trade for the chariot on a6.',
    ],
    [
      'no attack from where the chariot is lost',
      at('3k5/1n7/9/6n2/9/9/9/9/9/R4K3 w - - 0 40'),
      'a0a6',
      0,
      'Find a better place for a piece.',
      'Your chariot has a good move.',
    ],
    [
      'a soldier across the river',
      at('4k4/9/9/P8/9/9/9/9/9/3K5 w - - 0 40'),
      'a6b6',
      0,
      'Think about your soldiers.',
      'One can step sideways.',
    ],
    [
      'a check, and not what it puts off',
      at('3k5/9/9/9/r8/9/9/N8/9/4K3R w - - 0 40'),
      'i0i9',
      0,
      'Look for a check.',
      'Moving your chariot gives one.',
    ],
    [
      'no attack on what could be taken already',
      at('3k5/9/9/R5n2/9/9/9/9/9/4K4 w - - 0 40'),
      'a6b6',
      0,
      'Find a better place for a piece.',
      'Your chariot has a good move.',
    ],
    ['a soldier', at(), 'c3c4', 0, 'Think about your soldiers.', 'One can step forward.'],
    ['the defense', at(), 'g0e2', 0, 'Look around your general.', 'Your elephant has a good move.'],
    [
      'nothing in particular',
      at('3k5/9/9/9/9/9/9/9/9/R4K3 w - - 0 1'),
      'a0a1',
      0,
      'Find a better place for a piece.',
      'Your chariot has a good move.',
    ],
  ])('names %s', (_, game, move, score, idea, reason) => {
    expect(why(game, move, score)).toEqual([idea, reason]);
  });

  it('gives away more with each step, and the move only on request', () => {
    const tip = explain(at(), parseIccsMove('h0g2'), 30);
    expect(tipText(tip, 1)).toEqual(['Develop your pieces.', 'Tap Hint again for more.']);
    expect(tipText(tip, 3)).toEqual(['Develop your pieces.', 'Look at your horse on h0.']);
    expect(suggestionText(tip)[0]).toBe('Try your horse: h0 → g2');
  });

  it('has something to say in any position of a game, at the limit of the move counters too', () => {
    let game = at();
    for (let i = 0; i < 60 && !game.isOver; i++) {
      const { move, score } = search(game, { depth: 2 });
      expect(why(game, squareName(move.from) + squareName(move.to), score)).toHaveLength(2);
      game = game.applyMove(move);
    }
    const late = at('3k5/9/9/9/9/9/9/9/9/R4K3 w - - 119 90');
    expect(why(late, 'a0a1')[0]).toBe('Look for a draw.');
  });

  it('does not ask to develop a piece that has already been out', () => {
    const back = at(undefined, 'h0g2', 'h9g7', 'g2h0', 'g7h9');
    expect(why(back, 'h0g2')[0]).toBe('Find a better place for a piece.');
    expect(why(back, 'b0c2')[0]).toBe('Develop your pieces.');
  });

  it('warns when time ran out, unless there was no choice', () => {
    const tip = explain(at(), parseIccsMove('h0g2'), 30, true);
    expect(tipText(tip, 1)[1]).toBe('Time ran out. Tap Hint again for more.');
    expect(suggestionText(tip)[1]).toBe('Time ran out: it may not be the best.');
    const only = at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1', 'i0i9');
    expect(explain(only, parseIccsMove('f9f8'), -900, true).hurried).toBe(false);
  });
});

describe('sightOf', () => {
  const sight = (name: string, fen?: string) => {
    const [{ position }, square] = [at(fen), parseSquare(name)];
    const moves = legalMoves(position).filter(({ from }) => from === square);
    return sightOf(
      position,
      square,
      moves.map(({ to }) => to),
    );
  };

  it('finds what a cannon can jump over, and the piece behind it', () => {
    const [screen, target] = [parseSquare('h7'), parseSquare('h9')];
    expect(sight('h2')).toEqual({ kind: 'cannon', lines: [{ screen, target }] });
    // Not over its own horse either: there is nothing behind it. Here, nothing to jump over,
    // and then only a piece of its own behind the screen.
    expect(sight('a0', '3k5/9/9/9/9/9/9/9/r8/C4K3 w - - 0 1')).toMatchObject({ lines: [] });
    expect(sight('a0', '3k5/9/9/9/9/9/9/R8/r8/C4K3 w - - 0 1')).toMatchObject({ lines: [] });
  });

  it('finds the legs of a horse, and which are blocked', () => {
    const legs = (square: string, fen?: string) => {
      const found = sight(square, fen);
      if (found?.kind !== 'horse') throw new Error('no horse');
      return found.legs.map((leg) => `${squareName(leg.square)} ${leg.blocked}`);
    };
    // Not a0: there is nothing past it.
    expect(legs('b0')).toEqual(['b1 false', 'c0 true']);
    expect(legs('e4', '3k5/9/9/9/9/4N4/4p4/9/9/4K4 w - - 0 1')).toEqual([
      'e5 false',
      'f4 false',
      'e3 true',
      'd4 false',
    ]);
  });

  it('has nothing to show for other pieces', () => {
    expect(sight('a0')).toBe(null);
    expect(sight('e4')).toBe(null);
  });
});
