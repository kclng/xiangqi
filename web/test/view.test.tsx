import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  GameState,
  INITIAL_FEN,
  WIN_SCORE,
  initialPosition,
  parseFen,
  parseIccsMove,
  parseSquare,
} from '@xiangqi/engine';
import { Analyst, type Mistake } from '../src/analysis.js';
import { App } from '../src/App.js';
import { Board } from '../src/Board.js';
import { BotPlayer, type BotView } from '../src/bot-player.js';
import { BOTS, BOT_IDS } from '../src/bots.js';
import { Coach } from '../src/coach.js';
import { Controller } from '../src/controller.js';
import { NewGame } from '../src/NewGame.js';
import {
  type Opponent,
  type Session,
  captured,
  newSession,
  reduce,
  sessionOf,
} from '../src/session.js';
import { formatSession } from '../src/storage.js';
import {
  actionText,
  capturedText,
  glyph,
  lastMoveText,
  leadText,
  lossText,
  mistakeText,
  moveRows,
  moveText,
  playerName,
  playerText,
  ratingText,
  selectionText,
  statusText,
} from '../src/text.js';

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

  it('shows the moves of a piece that cannot be moved now as something else', () => {
    const html = renderToStaticMarkup(
      <Board
        game={at(INITIAL_FEN, 'h2e2', 'b7b0')}
        selected={parseSquare('b0')}
        targets={[parseSquare('b1'), parseSquare('d0')]}
        peek
        flipped={false}
        onTap={() => undefined}
      />,
    );
    expect(html).toContain('<svg class="peek"');
    for (const label of [
      'b0, Black cannon, showing its moves',
      'b1, empty, could go here',
      'd0, Red advisor, could be captured',
    ]) {
      expect(html).toContain(`"${label}"`);
    }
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

describe('the badge of a move', () => {
  const ply = (loss: number, mistake: Partial<Mistake> | null = null): string =>
    lossText({ lead: 0, rating: 'standard', loss, doubt: false, mistake: mistake as Mistake });

  it('says what the move gave away, in soldiers', () => {
    expect([0, 9, 60, 99, 999, 1000, 2000].map((loss) => ply(loss))).toEqual([
      '0',
      '0',
      '−0.6',
      '−0.9', // not 1.0, where a poor move starts
      '−9.9',
      '−10',
      '−20',
    ]);
    expect(ply(99_000, { missedWin: true })).toBe('??');
    expect(ply(99_000, { allowedWin: true })).toBe('??');
  });

  it('stays inside the board, in the corner too', () => {
    const html = renderToStaticMarkup(
      <Board
        game={GameState.start()}
        badges={[{ square: parseSquare('i9'), rating: 'blunder', text: '−9.7' }]}
        selected={null}
        targets={[]}
        flipped={false}
        onTap={() => undefined}
      />,
    );
    expect(html).toContain('<g class="badge blunder" transform="translate(855 24)">');
  });
});

describe('the last move', () => {
  const text = (game: GameState, before?: GameState, opponent: Opponent | null = null) => {
    const action = actionText(game, lastMoveText(game, before), opponent);
    return action && [action.english, action.chinese];
  };

  it('is told in English and Chinese, with what it took and whether it gives check', () => {
    const one = at(INITIAL_FEN, 'h2e2');
    expect(text(GameState.start())).toBe(null);
    expect(text(one, GameState.start())).toEqual(['Red cannon h2 → e2', '红炮 h2 → e2']);
    const before = at('5k2r/9/9/9/9/9/9/9/9/3K4R w - - 0 1');
    expect(text(before.applyMove(parseIccsMove('i0i9')), before)).toEqual([
      'Red chariot i0 → i9 takes chariot, check',
      '红车 i0 → i9 吃车，将军',
    ]);
  });

  it('gives way to the result once the game is over', () => {
    const start = GameState.start();
    const bot: Opponent = { bot: 'easy', color: 'black', seed: 1 };
    expect(text(start.resign('red'), start, bot)).toEqual([
      'code-easy wins: you resigned',
      '红方认输，黑方胜',
    ]);
    expect(text(start.agreeDraw(), start)).toEqual(['Draw: both sides agreed', '和棋：双方同意']);
    const mate = at('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90', 'b7b9');
    expect(text(mate, start)).toEqual(['Red wins by checkmate', '黑方被将死，红方胜']);
    // Screen readers hear the move first, unless it was not the last thing to happen.
    const before = at('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90');
    expect(lastMoveText(mate, before)?.english).toBe('Red chariot b7 → b9, check');
    expect(lastMoveText(start.resign('red'), start)).toBe(null);
  });

  it('has an arrow from where the piece stood, whichever way the board is turned', () => {
    const arrow = (flipped: boolean, ...moves: string[]): string | undefined => {
      const props = { selected: null, targets: [], flipped, onTap: () => undefined };
      const html = renderToStaticMarkup(<Board game={at(INITIAL_FEN, ...moves)} {...props} />);
      return /class="arrow".*?transform="(.*?)"/.exec(html)?.[1];
    };
    expect(arrow(false)).toBe(undefined);
    expect(arrow(false, 'h2e2')).toBe('translate(750 750) rotate(180)');
    expect(arrow(true, 'h2e2')).toBe('translate(150 250) rotate(0)');
    expect(arrow(false, 'a3a4')).toBe('translate(50 650) rotate(-90)');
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
  /** Bots that never answer. */
  const app = (initial = newSession(), analyzing = false, learning = false): string => {
    const controller = showing(initial);
    const bots = new BotPlayer(controller, () => new Promise(() => undefined));
    const analyst = new Analyst(controller, () => new Promise(() => undefined));
    if (analyzing) analyst.start();
    const coach = new Coach(controller, () => new Promise(() => undefined), null);
    if (learning) coach.toggle();
    return renderToStaticMarkup(
      <App controller={controller} bots={bots} analyst={analyst} coach={coach} />,
    );
  };
  const hard: Opponent = { bot: 'hard', color: 'black', seed: 1 };

  it("keeps the player's move in sight, more faintly, once a bot has answered", () => {
    const arrows = (opponent: Opponent | null, ...moves: string[]): readonly string[] => {
      const html = app({ ...sessionOf(at(INITIAL_FEN, ...moves), false), opponent });
      return [...html.matchAll(/class="(arrow.*?)"/g)].map(([, name]) => name!);
    };
    const bot = { bot: 'easy', color: 'black', seed: 1 } as const;
    expect(arrows(bot, 'h2e2')).toEqual(['arrow']);
    expect(arrows(bot, 'h2e2', 'h9g7')).toEqual(['arrow faint', 'arrow']);
    expect(arrows(bot, 'h2e2', 'h9g7', 'h0g2')).toEqual(['arrow']);
    expect(arrows({ ...bot, color: 'red' }, 'h2e2')).toEqual(['arrow']);
    expect(arrows(null, 'h2e2', 'h9g7')).toEqual(['arrow']);
  });

  it('says who plays, whose turn it is, and when the bot is thinking', () => {
    const html = app({ ...newSession(), opponent: hard });
    expect(html).toContain('Your move');
    expect(html).toContain('You play Red.');
    expect(html).toMatch(/code-hard<\/b><small>Black<.*user<\/b><small>Red · your move</);
    expect(html).toContain('<div class="player active"><span class="disc picture red"');
    expect(html.match(/player active/g)).toHaveLength(1);
    const first = app({ ...newSession(), opponent: { ...hard, color: 'red' } });
    expect(first).toContain('code-hard is thinking…');
    expect(first).toContain('code-hard moves first.');
  });

  it('offers no undo before the player has moved', () => {
    const opened = newSession(at(INITIAL_FEN, 'h2e2'));
    const session = { ...opened, states: [GameState.start(), ...opened.states] };
    expect(app(session)).toMatch(/aria-label="Undo" aria-disabled="false"/);
    expect(app({ ...session, opponent: { ...hard, color: 'red' } })).toMatch(
      /aria-label="Undo" aria-disabled="true"/,
    );
  });

  it('offers a look back in place of resigning once the game is over', () => {
    const played = newSession(at(INITIAL_FEN, 'h2e2', 'h9g7'));
    const states = [GameState.start(), at(INITIAL_FEN, 'h2e2'), ...played.states];
    const over = reduce({ ...played, states }, { type: 'resign' });
    expect(app({ ...played, states })).toMatch(/Resign<.*New game/);
    expect(app(over)).toMatch(/Analyze<.*New game/);
    expect(app(over)).not.toContain('Resign<');
    expect(app(reduce(newSession(), { type: 'resign' }))).not.toContain('Analyze<');
    const html = app(over, true);
    expect(html).toContain('1. Black h9g7</b>');
    // The bars say who won. A mate has no score to show instead, so that is said.
    expect(html).not.toContain('resigned');
    const mate = sessionOf(at('4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90', 'b7b9'), false);
    expect(app(mate, true)).toContain('Red wins by checkmate</p>');
    expect(html).toMatch(/Black<\/b><small>won<.*Red<\/b><small>lost</);
    expect(html).toContain('Analyzing: 0 of 3 positions');
    expect(html).toContain('aria-valuemax="2" aria-valuenow="2" aria-valuetext="1. Black h9g7"');
  });

  it('renders a new game', () => {
    const html = app();
    expect(html).toContain('Red to move');
    expect(html).toContain('New game');
    expect(html).toContain('Tap a piece, or New game');
    expect(html).toMatch(/Black<\/b>.*Red<\/b><small>to move</);
    expect(html).toContain('href="./licenses.txt"');
    expect(html).toMatch(/aria-label="Undo" aria-disabled="true"/);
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

  it('has a button for learning mode, which brings a bar and hints', () => {
    const off = app();
    expect(off).toMatch(/aria-pressed="false"><svg[^]*?<\/svg>Learn</);
    expect(off).not.toMatch(/lead-bar|>Hint</);
    const on = app(newSession(), false, true);
    expect(on).toMatch(/aria-pressed="true"><svg[^]*?<\/svg>Learn</);
    expect(on).toMatch(/aria-label="Who is ahead is not known yet"><span style="height:50.0%"/);
    expect(on).toMatch(/aria-disabled="false">Hint</);
    // Not while the bot is to move, and not once the game is over.
    const waiting = { ...newSession(), opponent: { ...hard, color: 'red' } as const };
    expect(app(waiting, false, true)).toMatch(/aria-disabled="true">Hint</);
    expect(app(reduce(newSession(), { type: 'resign' }), false, true)).not.toContain('>Hint<');
  });

  it('shows the screens of a cannon and the legs of a horse, in learning mode only', () => {
    const pick = (square: string) =>
      reduce(newSession(), { type: 'tap', square: parseSquare(square) });
    expect(app(pick('h2'))).not.toContain('class="sight');
    const cannon = app(pick('h2'), false, true);
    expect(cannon).toContain('aria-label="h7, Black cannon, screen for the cannon"');
    expect(cannon.match(/class="sight line"/g)).toHaveLength(1);
    expect(cannon).toContain('A cannon jumps a screen to take.');
    const horse = app(pick('b0'), false, true);
    expect(horse).toContain('aria-label="c0, Red elephant, blocks the horse"');
    expect(horse.match(/class="sight leg"/g)).toHaveLength(1);
    expect(horse.match(/class="sight blocked"/g)).toHaveLength(1);
    expect(horse).toContain('✕ marks where.');
    // Nothing is said to be marked that is not.
    const pieces = (square: string, fen: string) =>
      app(reduce(newSession(at(fen)), { type: 'tap', square: parseSquare(square) }), false, true);
    const empty = '3k5/9/9/9/4N4/9/9/9/9/C4K3 w - - 0 1';
    expect(pieces('a0', empty)).toContain('None now.');
    expect(pieces('e5', empty)).toContain('None does now.');
  });

  it('has a live region for notices from the start', () => {
    expect(app()).toContain('<div class="notices" role="status"></div>');
  });
});

describe('NewGame', () => {
  const dialog = (session: Session): string =>
    renderToStaticMarkup(
      <NewGame session={session} onStart={() => undefined} onClose={() => undefined} />,
    );
  const chosen = (html: string): string[] =>
    [...html.matchAll(/checked=""\/><span>([\w-]+)/g)].map((m) => m[1]!);
  const played = newSession(at(INITIAL_FEN, 'h2e2'));
  const session = { ...played, states: [GameState.start(), ...played.states] };

  it('starts with the settings of the last game, or suggests a bot', () => {
    expect(chosen(dialog(newSession()))).toEqual(['code-medium', 'Red']);
    expect(chosen(dialog(session))).toEqual(['Person', 'Red']);
    const opponent: Opponent = { bot: 'greedy', color: 'red', seed: 1 };
    expect(chosen(dialog({ ...session, opponent }))).toEqual(['Greedy', 'Black']);
  });

  it('explains the chosen bot, with a joke in italics', () => {
    for (const bot of BOT_IDS) {
      const html = dialog({ ...session, opponent: { bot, color: 'black', seed: 1 } });
      expect(html).toContain(
        `about chosen"><p>${BOTS[bot].about}</p><p><em>${BOTS[bot].quip}</em></p>`,
      );
      // For screen readers, with the name.
      expect(html).toContain(
        `role="status">${BOTS[bot].name}: ${BOTS[bot].about} ${BOTS[bot].quip}</p>`,
      );
    }
    expect(dialog(session)).toContain('<em>Unpredictable.');
  });

  it('shows how strong each bot is, in tens', () => {
    const html = dialog(newSession());
    expect(html).toContain('code-easy<i class="rating"> (790)</i>');
    expect(html).toContain('Random<i class="rating"> (−1160)</i>');
    expect(html).not.toMatch(/Person[^/]*rating/);
    const ratings = BOT_IDS.map((bot) => BOTS[bot].rating);
    expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
  });

  it('says so where a rating is only rough', () => {
    expect(dialog(newSession())).toContain('code-veryhard<i class="rating"> (≈2100)</i>');
    expect(ratingText({ rating: 2149, rough: true })).toBe('≈2100');
  });

  it('warns only when a game in progress would be lost', () => {
    expect(dialog(session)).toContain('This ends the game');
    expect(dialog(newSession())).not.toContain('This ends the game');
    expect(dialog(reduce(session, { type: 'resign' }))).not.toContain('This ends the game');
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

describe('statusText against a bot', () => {
  const bot: Opponent = { bot: 'hard', color: 'black', seed: 1 };
  const MATE = '4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90';
  const CHECKS = ['e1f1', 'f9e9', 'f1e1', 'e9f9'];
  it.each<[GameState, Opponent['color'], string]>([
    [at(MATE, 'b7b9'), 'black', 'You win by checkmate'],
    [at(MATE, 'b7b9'), 'red', 'code-hard wins by checkmate'],
    [GameState.start().resign('red'), 'black', 'code-hard wins: you resigned'],
    [
      at('3k5/9/8R/9/9/9/9/9/9/4K4 w - - 0 90', 'i7i8'),
      'black',
      'You win: code-hard has no legal move',
    ],
    [
      at('3k5/9/8R/9/9/9/9/9/9/4K4 w - - 0 90', 'i7i8'),
      'red',
      'code-hard wins: you have no legal move',
    ],
    [
      at('5k3/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1', ...CHECKS, ...CHECKS),
      'red',
      'You win: code-hard gave perpetual check',
    ],
    [GameState.start(), 'black', 'Your move'],
    [GameState.start(), 'red', 'code-hard is thinking…'],
    [at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1', 'i0i9'), 'red', 'Your move, you are in check'],
  ])('%#', (game, color, text) => {
    expect(statusText(game, { ...bot, color })).toBe(text);
  });
});

describe('the words of the analysis', () => {
  it('names moves, also in a game that starts with Black', () => {
    const start = at('5k3/9/9/9/9/9/9/9/9/3K4R b - - 7 31');
    const positions = [start, start.applyMove(parseIccsMove('f9f8'))];
    expect(moveText(positions, 0)).toBe('Start of the game');
    expect(moveText(positions, 1)).toBe('31. Black f9f8');
    expect(moveText(positions, 1, parseIccsMove('f9e9'))).toBe('31. Black f9e9 instead');
  });

  it.each([
    [0, 'About even'],
    [-49, 'About even'],
    [100, 'Red is ahead by 1.0 soldier'],
    [-1234, 'Black is ahead by 12.3 soldiers'],
    [WIN_SCORE - 1, 'Red can force a win in 1 move'],
    [4 - WIN_SCORE, 'Black can force a win in 2 moves'],
  ])('%d: %s', (lead, text) => {
    expect(leadText(lead)).toBe(text);
  });

  it('says what a poor move cost', () => {
    const text = (loss: number, mistake: Partial<Mistake> = {}): string =>
      mistakeText({
        lead: 0,
        rating: 'poor',
        loss,
        doubt: false,
        mistake: { better: parseIccsMove('h0g2'), ...mistake } as Mistake,
      });
    expect(text(450)).toBe('This cost about 4.5 soldiers. Better: h0g2');
    // Not 2.0, where a blunder starts.
    expect(text(199)).toContain('about 1.9 soldiers');
    expect(text(450, { missedWin: true })).toContain('missed a forced win');
    expect(text(450, { allowedWin: true })).toContain('This move allowed it.');
    const both = text(450, { missedWin: true, allowedWin: true });
    expect(both).toContain('This move allowed it, and missed a forced win.');
    expect(text(450, { allowedWin: true, lost: true })).toContain('lost the game');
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

describe('the players', () => {
  const opponent: Opponent = { bot: 'hard', color: 'black', seed: 1 };
  const waiting = { state: 'waiting', tookMs: null } as const;
  const both = (game: GameState, against: Opponent | null, bot: BotView = waiting): string[] =>
    (['red', 'black'] as const).map((side) => playerText(game, side, against, bot));

  it('are named after the bot and the user, or by color', () => {
    expect(playerName('black', opponent)).toBe('code-hard');
    expect(playerName('red', opponent)).toBe('user');
    expect(playerName('red', null)).toBe('Red');
  });

  it('say whose turn it is, how long the bot thought, and how the game ended', () => {
    const start = GameState.start();
    const moved = at(INITIAL_FEN, 'h2e2');
    expect(both(start, null)).toEqual(['to move', '']);
    expect(both(start, opponent)).toEqual(['your move', '']);
    expect(both(start, opponent, { state: 'waiting', tookMs: 20 })).toEqual(['your move', '']);
    expect(both(start, opponent, { state: 'waiting', tookMs: 1849 })).toEqual([
      'your move',
      '1.8 s',
    ]);
    expect(both(moved, opponent, { state: 'thinking', tookMs: null })).toEqual(['', 'thinking…']);
    expect(both(moved, opponent, { state: 'failed', tookMs: null })).toEqual(['', 'stopped']);
    expect(both(at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1', 'i0i9'), null)).toEqual(['', 'in check']);
    expect(both(start.resign('red'), opponent)).toEqual(['lost', 'won']);
    expect(both(start.resign('red'), opponent, { state: 'waiting', tookMs: 1849 })).toEqual([
      'lost',
      'won · 1.8 s',
    ]);
    expect(both(start.agreeDraw(), null)).toEqual(['draw', 'draw']);
  });

  it('show what they captured in this game, the most valuable first', () => {
    const game = at(
      INITIAL_FEN,
      ...['c3c4', 'c6c5', 'c4c5', 'a6a5', 'h2h9', 'i9h9', 'b2b9', 'a9b9'],
    );
    const types = (side: 'red' | 'black') => captured(game, side).map((piece) => piece.type);
    expect(types('red')).toEqual(['horse', 'horse', 'soldier']);
    expect(types('black')).toEqual(['cannon', 'cannon']);
    expect(capturedText(captured(game, 'red'))).toBe('Captured: 2 horses, 1 soldier');
    // Pieces that a linked position lacks were not captured in this game.
    expect(captured(at('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1'), 'red')).toEqual([]);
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
