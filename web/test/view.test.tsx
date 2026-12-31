import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameState, parseFen, parseIccsMove, parseSquare } from '@xiangqi/engine';
import { App } from '../src/App.js';
import { Board } from '../src/Board.js';
import { statusText } from '../src/text.js';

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
    expect(all).toContain('e2, legal move');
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
  const MATE = '4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90';
  it.each([
    [at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1', 'i0i9'), 'Black to move, in check'],
    [at(MATE, 'b7b9'), 'Red wins by checkmate'],
    [at('3k5/9/8R/9/9/9/9/9/9/4K4 w - - 0 90', 'i7i8'), 'Red wins: Black has no legal move'],
    [at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 119 90', 'i0i1'), 'Draw: 60 moves each without a capture'],
    [GameState.start().resign('red'), 'Black wins: Red resigned'],
    [GameState.start().agreeDraw(), 'Draw: both sides agreed'],
  ])('%#: %s', (game, text) => {
    expect(statusText(game)).toBe(text);
  });
});
