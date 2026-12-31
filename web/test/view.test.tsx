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
import { Controller } from '../src/controller.js';
import { type Session, newSession, reduce } from '../src/session.js';
import { formatSession } from '../src/storage.js';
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

describe('Coordinates', () => {
  const drawn = (flipped: boolean): string => {
    const html = renderToStaticMarkup(
      <Board
        game={GameState.start()}
        selected={null}
        targets={[]}
        flipped={flipped}
        onTap={() => undefined}
      />,
    );
    const group = /<g class="coordinates">(.*?)<\/g>/.exec(html)![1]!;
    const texts = [...group.matchAll(/x="(-?\d+)" y="(-?\d+)"[^>]*>(.)</g)].map(
      ([, x, y, text]) => ({ x: Number(x), y: Number(y), text: text! }),
    );
    const files = texts.filter((t) => /[a-i]/.test(t.text)).sort((a, b) => a.x - b.x);
    const ranks = texts.filter((t) => /[0-9]/.test(t.text)).sort((a, b) => a.y - b.y);
    return [files, ranks].map((group) => group.map((t) => t.text).join('')).join(' ');
  };

  it('reads left to right and top to bottom, and turns with the board', () => {
    expect(drawn(false)).toBe('abcdefghi 9876543210');
    expect(drawn(true)).toBe('ihgfedcba 0123456789');
  });
});

describe('App', () => {
  /** A controller as it is after loading `session`, plus a selection if there is one. */
  const showing = (session: Session): Controller => {
    const controller = new Controller({
      getItem: () => formatSession(session),
      setItem: () => undefined,
    });
    if (session.selected !== null) controller.dispatch({ type: 'tap', square: session.selected });
    return controller;
  };
  const app = (initial = newSession()): string =>
    renderToStaticMarkup(<App controller={showing(initial)} />);

  it('renders a new game', () => {
    const html = app();
    expect(html).toContain('Red to move');
    expect(html).toContain('New game');
    expect(html).toContain('Red moves first.');
    expect(html).toContain('href="./licenses.txt"');
    expect(html).toMatch(/aria-disabled="true"[^>]*>Undo/);
    expect(html).toMatch(/aria-disabled="false"[^>]*>Resign/);
  });

  it('announces the selection, and says that arrow keys work on the board', () => {
    const picked = reduce(newSession(), { type: 'tap', square: parseSquare('a3') });
    expect(app(picked)).toMatch(/role="status">Red soldier on a3 selected, 1 legal move</);
    expect(app()).toContain('role="group" aria-label="Board. Arrow keys move between squares."');
  });

  it('shows whether the board is flipped', () => {
    expect(app()).toMatch(/aria-pressed="false"[^>]*>Flip/);
    expect(app(newSession(GameState.start(), true))).toMatch(/aria-pressed="true"[^>]*>Flip/);
  });

  it('numbers the move list from the starting position, with a gap when Black starts', () => {
    const game = at(INITIAL_FEN.replace('w - - 0 1', 'b - - 3 12'), 'h9g7');
    expect(app(newSession(game))).toMatch(
      /<ol[^>]* start="12"[^>]*><li><span>…<\/span><span class="latest">h9g7</,
    );
  });

  it('does not ask for a move when the position it starts from is already over', () => {
    const html = app(newSession(at('R3k4/1R7/9/9/9/9/9/9/9/3K5 b - - 0 1')));
    expect(html).not.toContain('moves first');
    expect(html).toContain('Licenses');
  });

  it('has a live region for notices from the start', () => {
    expect(app()).toContain('<div class="notices" role="status"></div>');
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
    expect(selectionText(game, parseSquare('a3'), [36])).toBe(
      'Red soldier on a3 selected, 1 legal move',
    );
    expect(selectionText(game, parseSquare('i0'), [])).toBe(
      'Red chariot on i0 selected, 0 legal moves',
    );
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
