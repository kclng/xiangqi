import { describe, expect, it } from 'vitest';
import { GameState, WIN_SCORE, parseFen, parseSquare } from '@xiangqi/engine';
import type { ChooseMove } from '../src/bots.js';
import { Coach, LEARNING_KEY, shareOf } from '../src/coach.js';
import { Controller } from '../src/controller.js';
import { newSession } from '../src/session.js';
import { formatSession } from '../src/storage.js';

const pause = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve));

const setUp = (fen?: string) => {
  const saved = new Map<string, string>();
  if (fen) {
    const session = newSession(GameState.start(parseFen(fen).position));
    saved.set('xiangqi.game', formatSession(session));
  }
  const store = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, text: string) => void saved.set(key, text),
  };
  const controller = new Controller(store);
  const asked: {
    what: string;
    signal: AbortSignal;
    answer: (score?: number, cut?: boolean) => Promise<unknown>;
  }[] = [];
  const chooseMove: ChooseMove = ({ id, bot, game }, signal) =>
    new Promise((resolve, reject) => {
      asked.push({
        what: `${bot} ${game.moves.length}`,
        signal,
        answer: (score, cut = false) => {
          const move = game.legalMoves()[0]!;
          resolve({ id, move, cut, ...(score !== undefined && { score }) });
          return pause();
        },
      });
      signal.addEventListener('abort', () => reject(signal.reason));
    });
  const coach = new Coach(controller, chooseMove, store);
  const play = (...squares: string[]): void => {
    for (const square of squares) {
      controller.dispatch({ type: 'tap', square: parseSquare(square) });
    }
  };
  const what = (): string[] => asked.map((one) => one.what);
  return { controller, coach, asked, what, play, store };
};

describe('Coach', () => {
  it('does nothing until it is turned on, and remembers that', async () => {
    const { controller, coach, asked, play, store, what } = setUp();
    play('h2', 'e2');
    coach.hint();
    coach.suggest();
    expect(asked).toHaveLength(0);
    coach.toggle();
    expect(what()).toEqual(['analyst-deep 1']);
    expect(JSON.parse(store.getItem(LEARNING_KEY)!)).toEqual({ on: true, by: 'hard' });
    expect(new Coach(controller, () => new Promise(() => undefined), store).view().on).toBe(true);
    coach.toggle();
    expect(asked[0]!.signal.aborted).toBe(true);
    await pause();
    expect(coach.view()).toMatchObject({ on: false, failed: false });
  });

  it('starts turned off if the saved choice makes no sense or cannot be read', () => {
    const { controller } = setUp();
    const view = (getItem: () => string): unknown =>
      new Coach(controller, () => new Promise(() => undefined), {
        getItem,
        setItem: () => undefined,
      }).view();
    const off = { on: false, by: 'hard' };
    expect(view(() => '{"on":1,"by":"greedy"}')).toMatchObject(off);
    expect(view(() => 'x')).toMatchObject(off);
    expect(
      view(() => {
        throw new Error('blocked');
      }),
    ).toMatchObject(off);
  });

  it("says who is ahead, from Red's side, and keeps the last answer until the next", async () => {
    const { coach, asked, play, controller, what } = setUp();
    coach.toggle();
    expect(coach.view().lead).toBe(null);
    await asked[0]!.answer(40);
    expect(coach.view().lead).toBe(40);
    play('h2', 'e2');
    expect(coach.view().lead).toBe(40);
    await asked[1]!.answer(-60);
    expect(coach.view().lead).toBe(60);
    // Undo needs no new search.
    controller.dispatch({ type: 'undo' });
    expect(coach.view().lead).toBe(40);
    controller.dispatch({ type: 'resign' });
    expect(coach.view().lead).toBe(-WIN_SCORE);
    expect(what()).toEqual(['analyst-deep 0', 'analyst-deep 1']);
  });

  it('says when the score is of an earlier position, also when time ran out', async () => {
    const { coach, asked, play, what } = setUp();
    coach.toggle();
    expect(coach.view().old).toBe(false);
    await asked[0]!.answer(40);
    play('h2', 'e2');
    expect(coach.view()).toMatchObject({ lead: 40, old: true });
    await asked[1]!.answer(-60);
    expect(coach.view()).toMatchObject({ lead: 60, old: false });
    play('h9', 'g7');
    await asked[2]!.answer(300, true);
    expect(coach.view()).toMatchObject({ lead: 60, old: true, failed: false });
    // The move is still worth showing, with a word of warning, and without another search.
    coach.suggest();
    expect(coach.view().tip).toMatchObject({ hurried: true });
    expect(what()).toHaveLength(3);
  });

  it('looks past a position with only one move', async () => {
    const { coach, asked, play, what } = setUp('5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1');
    coach.toggle();
    play('i0', 'i9');
    expect(what().at(-1)).toBe('analyst-deep 2');
    await asked.at(-1)!.answer(WIN_SCORE - 1);
    // A win one move later than from there.
    expect(coach.view().lead).toBe(WIN_SCORE - 2);
  });

  it('gives a hint step by step, and the move on request, until the next move', async () => {
    const { coach, asked, play, what } = setUp();
    coach.toggle();
    coach.hint();
    coach.hint(); // still looking, so this counts for nothing
    expect(coach.view()).toMatchObject({ step: 1, tip: null });
    await asked[0]!.answer(40);
    expect(coach.view().tip).toMatchObject({ move: { from: 0, to: 9 } });
    for (const step of [2, 3, 3]) {
      coach.hint();
      expect(coach.view()).toMatchObject({ step, suggesting: false });
    }
    coach.suggest();
    expect(coach.view().suggesting).toBe(true);
    coach.suggest();
    expect(coach.view().suggesting).toBe(false);
    // One search was enough for all of it.
    expect(what()).toEqual(['analyst-deep 0']);
    play('h2', 'e2');
    expect(coach.view()).toMatchObject({ step: 0, tip: null, suggesting: false });
  });

  it('asks the chosen bot for the hint, and the same one as ever for the bar', async () => {
    const { coach, asked, what } = setUp();
    coach.toggle();
    await asked[0]!.answer(40);
    coach.choose('veryhard');
    coach.suggest();
    expect(what()).toEqual(['analyst-deep 0', 'analyst-deepest 0']);
    // Another choice stops it.
    coach.choose('medium');
    expect(asked[1]!.signal.aborted).toBe(true);
    await pause();
    expect(coach.view()).toMatchObject({ suggesting: false, failed: false });
    coach.hint();
    expect(what().at(-1)).toBe('analyst 0');
    await asked.at(-1)!.answer(900);
    expect(coach.view().tip).not.toBe(null);
    expect(coach.view().lead).toBe(40);
  });

  it('gives no hint while the bot is to move', async () => {
    const { controller, coach, asked } = setUp();
    controller.dispatch({ type: 'new', opponent: { bot: 'easy', color: 'red', seed: 1 } });
    coach.toggle();
    coach.hint();
    coach.suggest();
    await asked[0]!.answer(40);
    expect(coach.view()).toMatchObject({ step: 0, suggesting: false, tip: null, lead: 40 });
  });

  it('says when it failed, and can go on', async () => {
    const { coach, asked } = setUp();
    coach.toggle();
    coach.hint();
    await asked[0]!.answer();
    expect(coach.view()).toMatchObject({ failed: true, tip: null });
    coach.hint();
    await asked[1]!.answer(40);
    expect(coach.view()).toMatchObject({ failed: false, step: 1 });
    expect(coach.view().tip).not.toBe(null);
  });
});

describe('shareOf', () => {
  it('grows with the lead, is even at 0, and full only for a win', () => {
    expect(shareOf(null)).toBe(0.5);
    expect(shareOf(0)).toBeCloseTo(0.5);
    expect(shareOf(100)).toBeGreaterThan(0.54);
    expect(shareOf(-100)).toBeCloseTo(1 - shareOf(100));
    expect(shareOf(5000)).toBeLessThan(0.98);
    expect(shareOf(WIN_SCORE - 3)).toBe(1);
    expect(shareOf(-WIN_SCORE)).toBe(0);
  });
});
