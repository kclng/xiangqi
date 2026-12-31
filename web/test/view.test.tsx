import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  GameState,
  INITIAL_FEN,
  initialPosition,
  parseFen,
  parseIccsMove,
  parseSquare,
} from '@xiangqi/engine';
import { App } from '../src/App.js';
import { Board } from '../src/Board.js';
import { glyph, moveRows, selectionText, statusText } from '../src/text.js';

const at = (fen: string, ...moves: string[]): GameState =>
  moves.reduce((g, m) => g.applyMove(parseIccsMove(m)), GameState.start(parseFen(fen).position));

const labels = (flipped: boolean): string[] => {
  const html = renderToStaticMarkup(
    <Board
      game={GameState.start()}
      selected={parseSquare('h2')}
      targets={[parseSquare('e2'), parseSquare('h9')]}
      flipped={flipped}
      onTap={() => undefined}
    />,
  );
  return [...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]!);
};

describe('Board', () => {
  it('has a labelled button for each of the 90 squares, Red at the bottom', () => {
    const all = labels(false);
    expect(all).toHaveLength(90);
    expect(new Set(all.map((l) => l.slice(0, 2))).size).toBe(90);
    expect(all[0]).toBe('a9, Black chariot');
    expect(all[89]).toBe('i0, Red chariot');
    expect(all).toContain('h2, Red cannon, selected');
    expect(all).toContain('e2, empty, legal move');
    expect(all).toContain('h9, Black horse, can be captured');
  });

  it('flipped, Black is at the bottom and the coordinates still name the same squares', () => {
    const all = labels(true);
    expect(all[0]).toBe('i0, Red chariot');
    expect(all[89]).toBe('a9, Black chariot');
    expect([...all].sort()).toEqual([...labels(false)].sort());
  });
});

describe('App', () => {
  it('renders a new game', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('Red to move');
    expect(html).toContain('New game');
    expect(html).toMatch(/aria-disabled="true"[^>]*>Undo/);
    expect(html).toMatch(/aria-disabled="false"[^>]*>Resign/);
  });
});

describe('statusText', () => {
  const CHECKS = ['e1f1', 'f9e9', 'f1e1', 'e9f9'];
  const SHUFFLE = ['b0c2', 'b9c7', 'c2b0', 'c7b9'];
  const MATE = '4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90';
  it.each([
    [at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1', 'i0i9'), 'Black to move, in check'],
    [at(MATE, 'b7b9'), 'Red wins by checkmate'],
    [at('3k5/9/8R/9/9/9/9/9/9/4K4 w - - 0 90', 'i7i8'), 'Red wins: Black has no legal move'],
    [at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 119 90', 'i0i1'), 'Draw: 60 moves each without a capture'],
    [GameState.start().resign('red'), 'Black wins: Red resigned'],
    [
      at('5k3/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1', ...CHECKS, ...CHECKS),
      'Black wins: Red gave perpetual check',
    ],
    [at(INITIAL_FEN, ...SHUFFLE, ...SHUFFLE), 'Draw: the position came up three times'],
    [
      GameState.start(initialPosition(), { plyCap: 1 }).applyMove(parseIccsMove('h2e2')),
      'Draw: the move limit was reached',
    ],
    [GameState.start(), 'Red to move'],
    [GameState.start().agreeDraw(), 'Draw: both sides agreed'],
  ])('%#: %s', (game, text) => {
    expect(statusText(game)).toBe(text);
  });
});

describe('glyph', () => {
  it('uses Simplified characters, with the traditional pairs for each side', () => {
    const row = (color: 'red' | 'black'): string =>
      (['general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'] as const)
        .map((type) => glyph({ color, type }))
        .join('');
    expect(row('red')).toBe('帅仕相马车炮兵');
    expect(row('black')).toBe('将士象马车炮卒');
  });
});

describe('selectionText', () => {
  it('names the piece and counts its moves', () => {
    const game = GameState.start();
    expect(selectionText(game, null, [])).toBe('');
    expect(selectionText(game, parseSquare('a3'), [36])).toBe('Red soldier selected, 1 legal move');
    expect(selectionText(game, parseSquare('i0'), [])).toBe('Red chariot selected, 0 legal moves');
  });
});

describe('moveRows', () => {
  it('pairs moves by turn', () => {
    expect(moveRows(at(INITIAL_FEN))).toEqual({ first: 1, rows: [] });
    expect(moveRows(at(INITIAL_FEN, 'h2e2', 'h9g7', 'h0g2'))).toEqual({
      first: 1,
      rows: [['h2e2', 'h9g7'], ['h0g2']],
    });
  });

  it("leaves Red's first cell empty when Black starts, and numbers from the FEN", () => {
    const game = at(INITIAL_FEN.replace('w - - 0 1', 'b - - 3 12'), 'h9g7', 'h0g2');
    expect(moveRows(game)).toEqual({ first: 12, rows: [[null, 'h9g7'], ['h0g2']] });
  });
});
