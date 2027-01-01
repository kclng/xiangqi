import { describe, expect, it, vi } from 'vitest';
import {
  GameState,
  WIN_SCORE,
  formatIccsMove,
  parseFen,
  parseIccsMove,
  parseSquare,
  toGameRecord,
} from '@xiangqi/engine';
import {
  Analyst,
  type Found,
  type Pass,
  judge as judgeBoth,
  positionsOf,
} from '../src/analysis.js';
import type { ChooseMove } from '../src/bots.js';
import { think } from '../src/brain.js';
import { Controller } from '../src/controller.js';
import { newSession, sessionOf } from '../src/session.js';

const gameOf = (moves: string, fen?: string): GameState =>
  moves
    .split(' ')
    .filter(Boolean)
    .reduce(
      (game, move) => game.applyMove(parseIccsMove(move)),
      GameState.start(fen ? parseFen(fen).position : undefined),
    );
const positions = (game: GameState): readonly GameState[] => positionsOf(sessionOf(game, false));
const found = (move: string, score: number, shallow = score): Found => ({
  move: parseIccsMove(move),
  score,
  shallow,
});
/** After i0i9, Black has one move. */
const ONE_MOVE = '5k3/9/9/9/9/9/9/9/9/3K4R w - - 0 1';

type Answers = readonly (Found | null)[];
const pass = (found: Answers, closer: Answers = []): Pass => ({ found, closer });
/** From the quick pass only. */
const judge = (all: readonly GameState[], found: Answers, closer?: Answers) =>
  judgeBoth(all, pass(found, closer));
/** With the real search. */
const analyze = (game: GameState) => {
  const all = positions(game);
  return judge(
    all,
    all.map((one) => (one.isOver ? null : think('analyst', one, 0, () => false))),
  );
};

describe('positionsOf', () => {
  it('has one position more than moves, with or without a resignation', () => {
    const game = gameOf('h2e2 h9g7');
    for (const end of [game, game.resign('red')]) {
      const all = positions(end);
      expect(all.map((one) => one.moves.length)).toEqual([0, 1, 2]);
      expect(all.at(-1)!.isOver).toBe(false);
    }
  });
});

describe('judge', () => {
  const all = positions(gameOf('h2e2 h9g7 b2b9'));

  it("turns every score to Red's side", () => {
    const plies = judge(all, [
      found('h2e2', 40),
      found('h9g7', -30),
      found('h0g2', 10),
      found('a9b9', 80),
    ]);
    expect(plies.map((ply) => ply.lead)).toEqual([40, 30, 10, -80]);
  });

  it('finds a mistake where a move leaves its side much worse off than the best one', () => {
    const plies = judge(all, [
      found('h2e2', 40),
      found('h9g7', -30),
      found('h0g2', 100),
      found('a9b9', 350),
    ]);
    expect(plies.map((ply) => ply.loss ?? 0)).toEqual([0, 0, 0, 450]);
    expect(plies[3]!.mistake).toMatchObject({
      better: parseIccsMove('h0g2'),
      missedWin: false,
      allowedWin: false,
      marked: true,
    });
  });

  it('blames no move that the search would have played, or that it likes on a further look', () => {
    const last = (best: string, after: Found): unknown =>
      judge(all, [null, null, found(best, 100), after])[3]!.mistake;
    expect(last('b2b9', found('a9b9', 900))).toBe(null);
    expect(last('h0g2', found('a9b9', -100, 900))).toBe(null);
    expect(last('h0g2', found('a9b9', 900, -100))).toBe(null);
    expect(last('h0g2', found('a9b9', 900, 900))).not.toBe(null);
  });

  it('takes a closer look when the score falls for no visible reason', () => {
    const first = [null, null, found('h0g2', 100), found('a9b9', 350, -100)];
    const last = (closer?: Found) => judge(all, first, [null, null, closer ?? null])[3]!;
    expect(last()).toMatchObject({ mistake: null, doubt: true });
    // There was a better move, or everything was as bad, or the search would have played it.
    expect(last(found('h0g2', 90))).toMatchObject({ loss: 440, doubt: false });
    expect(last(found('h0g2', -300))).toMatchObject({ mistake: null, doubt: false });
    expect(last(found('b2b9', 90))).toMatchObject({ mistake: null, doubt: false });
  });

  it('does not care how much a decided game is won by', () => {
    const last = (score: number, after: number): unknown =>
      judge(all, [null, null, found('h0g2', score), found('a9b9', after)])[3]!.mistake;
    expect(last(2500, -1200)).toBe(null);
    expect(last(WIN_SCORE - 3, -1500)).toBe(null);
    expect(last(WIN_SCORE - 3, -300)).toMatchObject({ missedWin: true, allowedWin: false });
    expect(last(100, WIN_SCORE - 2)).toMatchObject({ missedWin: false, allowedWin: true });
  });

  it('weighs leads beyond ten soldiers as ten, in the rating and in the words', () => {
    const last = (before: number, after: number) =>
      judge(all, [null, null, found('h0g2', before), found('a9b9', after)])[3]!;
    expect(last(2500, -800)).toMatchObject({ rating: 'blunder', loss: 200 });
    expect(last(1200, -900)).toMatchObject({ rating: 'poor', loss: 100 });
  });

  it('does not judge a move when time ran out on either side of it', () => {
    const last = (cutBest: boolean, cutAfter: boolean) =>
      judge(all, [
        null,
        null,
        { ...found('h0g2', 100), cut: cutBest },
        { ...found('a9b9', 900), cut: cutAfter },
      ])[3]!;
    expect(last(false, false).mistake).not.toBe(null);
    const unjudged = { lead: -900, rating: null, loss: null, mistake: null, doubt: false };
    expect(last(true, false)).toEqual(unjudged);
    expect(last(false, true)).toEqual(unjudged);
    const doubtful = [null, null, found('h0g2', 100), found('a9b9', 350, -100)];
    const closer = [null, null, { ...found('h0g2', 90), cut: true }];
    expect(judge(all, doubtful, closer)[3]!).toMatchObject({ mistake: null, doubt: false });
  });

  it('rates every move by what it gave away', () => {
    const last = (best: string, before: number, after: Found) =>
      judge(all, [null, null, found(best, before), after])[3]!;
    // The computer's own move, and one that is as good.
    expect(last('b2b9', 100, found('a9b9', -20))).toMatchObject({ rating: 'strong', loss: 0 });
    expect(last('h0g2', 100, found('a9b9', -100))).toMatchObject({ rating: 'strong', loss: 0 });
    expect(last('h0g2', 100, found('a9b9', -40))).toMatchObject({ rating: 'standard', loss: 60 });
    // Looks as good only on a further look, which the best move did not get.
    expect(last('h0g2', 100, found('a9b9', -150, 0)).rating).toBe('standard');
    expect(last('h0g2', 100, found('a9b9', 50))).toMatchObject({ rating: 'poor', loss: 150 });
    expect(last('h0g2', 100, found('a9b9', 100))).toMatchObject({ rating: 'blunder', loss: 200 });
    // Still unclear, and a poor move is never marked on the graph.
    expect(last('h0g2', 100, found('a9b9', 350, -100))).toMatchObject({ rating: null, loss: null });
    expect(last('h0g2', 100, found('a9b9', 50)).mistake).toMatchObject({ marked: false });
  });

  it('does not praise the only move there was', () => {
    const plies = analyze(gameOf('i0i9 f9f8', ONE_MOVE));
    expect(plies.map((ply) => ply.rating)).toEqual([null, expect.any(String), 'standard']);
  });

  it('marks the three worst mistakes of each side', () => {
    const long = positions(gameOf('a0a1 a9a8 b0c2 b9c7 i0i1 i9i8 h0g2 h9g7 a3a4 a6a5'));
    // Every move costs its side something, later ones more.
    const plies = judge(
      long,
      long.map((_, i) => found('e3e4', i * 60)),
    );
    const marked = plies.flatMap((ply, i) => (ply.mistake?.marked ? [i] : []));
    expect(plies.filter((ply) => ply.mistake).length).toBeGreaterThan(6);
    expect(marked).toHaveLength(6);
    expect(marked.filter((i) => i % 2 === 0)).toHaveLength(3);
    expect(Math.min(...marked)).toBe(5);
  });

  it('goes by the deeper pass once that knows both sides of a move', () => {
    const quick = pass([null, null, found('b2b9', 100), found('a9b9', -100)]);
    const last = (before: Found | null, after: Found | null, closer: Answers = []) =>
      judgeBoth(all, quick, pass([null, null, before, after], closer))[3]!;
    const praised = { rating: 'strong', mistake: null };
    expect(last(null, null)).toMatchObject({ ...praised, lead: 100 });
    // A score from each pass would make this a blunder, without grounds. The lead waits too.
    expect(last(null, found('a9b9', 900))).toMatchObject({ ...praised, lead: 100 });
    expect(last(found('h0g2', 100), { ...found('a9b9', 900), cut: true })).toMatchObject({
      ...praised,
      lead: 100,
    });
    expect(last(found('h0g2', 100), found('a9b9', 900))).toMatchObject({
      rating: 'blunder',
      loss: 1000,
      mistake: { marked: true },
    });
    // Until the closer look of the deeper pass is there, or if time ran out in it.
    const doubtful = [found('h0g2', 100), found('a9b9', 350, -100)] as const;
    expect(last(...doubtful)).toMatchObject(praised);
    const closer = { ...found('h0g2', 90), cut: true };
    expect(last(...doubtful, [null, null, closer])).toMatchObject(praised);
    expect(last(...doubtful, [null, null, found('h0g2', 90)]).rating).toBe('blunder');
  });

  it('says nothing about positions it does not know yet', () => {
    const plies = judge(all, [null, null, null, found('a9b9', 80)]);
    expect(plies.map((ply) => ply.lead)).toEqual([null, null, null, -80]);
  });
});

describe('judge, with the real search', () => {
  it('finds the captures that were not made', () => {
    // Red takes a horse, Black does not take back, and Red leaves its cannon there.
    const plies = analyze(gameOf('h2h9 b9c7 a0a1'));
    expect(plies.map((ply) => ply.lead)).toEqual([40, -30, 350, -40]);
    expect(plies.map((ply) => ply.mistake && formatIccsMove(ply.mistake.better))).toEqual([
      null,
      null,
      'i9h9',
      'h9h8',
    ]);
  });

  it('sees a forced win, its length, and the result', () => {
    const MATE = '4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 90';
    const won = analyze(gameOf('b7b9', MATE));
    expect(won.map((ply) => ply.lead)).toEqual([WIN_SCORE - 1, WIN_SCORE]);
    const missed = analyze(gameOf('b7c7', MATE));
    expect(missed[0]!.lead).toBe(WIN_SCORE - 1);
  });

  it('takes the score from the next position when there was only one move', () => {
    const plies = analyze(gameOf('i0i9 f9f8', ONE_MOVE));
    expect(plies[2]!.lead).toBe(WIN_SCORE - 3);
    expect(plies[1]!.lead).toBe(WIN_SCORE - 4);
  });

  it('counts a draw as even', () => {
    const SHUFFLE = 'b0c2 b9c7 c2b0 c7b9';
    expect(analyze(gameOf(`${SHUFFLE} ${SHUFFLE}`)).at(-1)!.lead).toBe(0);
  });
});

describe('think, for the analyst', () => {
  it('says whether it had the time to look as far as it should', () => {
    const start = GameState.start();
    for (const bot of ['analyst', 'analyst-closer', 'analyst-deep'] as const) {
      expect(think(bot, start, 0, () => false).cut).toBe(false);
      expect(think(bot, start, 0, () => true).cut).toBe(true);
    }
  });

  it('does not trust the short look at a position with one move, unless it saw the end', () => {
    const one = gameOf('i0i9', ONE_MOVE);
    expect(one.legalMoves()).toHaveLength(1);
    expect(think('analyst', one, 0, () => false).cut).toBe(true);
  });
});

describe('Analyst', () => {
  const setUp = () => {
    const controller = new Controller(null);
    const asked: { ply: number; bot: string; signal: AbortSignal; answer: () => void }[] = [];
    let score: number | undefined = 10;
    let shallow: number | undefined;
    const chooseMove: ChooseMove = (request, signal) =>
      new Promise((resolve, reject) => {
        const move = request.game.legalMoves()[0]!;
        const answer = (): void =>
          resolve({
            id: request.id,
            move,
            ...(score !== undefined && { score }),
            ...(shallow !== undefined && { shallow }),
          });
        asked.push({ ply: request.game.moves.length, bot: request.bot, signal, answer });
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    const analyst = new Analyst(controller, chooseMove);
    for (const square of ['h2', 'e2', 'h9', 'g7']) {
      controller.dispatch({ type: 'tap', square: parseSquare(square) });
    }
    /** Answer the open question, and let the next one be asked. */
    const answer = async (): Promise<void> => {
      asked.at(-1)!.answer();
      await new Promise((resolve) => setTimeout(resolve));
    };
    return {
      controller,
      analyst,
      asked,
      answer,
      setScore: (deep?: number, less?: number) => ([score, shallow] = [deep, less]),
    };
  };

  it('does nothing before the game is over, or without a move', () => {
    const { controller, analyst, asked } = setUp();
    analyst.start();
    expect(analyst.view()).toBe(null);
    controller.dispatch({ type: 'new', opponent: null });
    controller.dispatch({ type: 'resign' });
    analyst.start();
    expect(analyst.view()).toBe(null);
    expect(asked).toHaveLength(0);
  });

  it('works from the last position to the first, quickly and then deeper', async () => {
    const { controller, analyst, asked, answer } = setUp();
    controller.dispatch({ type: 'resign' });
    analyst.start();
    expect(analyst.view()).toMatchObject({ state: 'working' });
    for (let i = 0; i < 3; i++) await answer();
    expect(analyst.view()).toMatchObject({ state: 'deepening', seen: 0 });
    await answer();
    expect(analyst.view()).toMatchObject({ state: 'deepening', seen: 1 });
    for (let i = 0; i < 2; i++) await answer();
    expect(asked.map(({ ply, bot }) => `${bot} ${ply}`)).toEqual([
      'analyst 2',
      'analyst 1',
      'analyst 0',
      'analyst-deep 2',
      'analyst-deep 1',
      'analyst-deep 0',
    ]);
    expect(analyst.view()!.state).toBe('done');
    expect(analyst.view()!.plies.map((ply) => ply.lead)).toEqual([10, -10, 10]);
  });

  it('looks again where a move is in doubt', async () => {
    const { controller, analyst, asked, answer, setScore } = setUp();
    controller.dispatch({ type: 'resign' });
    analyst.start();
    setScore(400, 0); // bad for the side that has just moved, but only on a further look
    await answer();
    setScore(0);
    for (let i = 0; i < 3; i++) await answer();
    expect(asked[3]).toMatchObject({ bot: 'analyst-closer', ply: 1 });
    expect(analyst.view()).toMatchObject({ state: 'deepening' });
    expect(analyst.view()!.plies[2]!).toMatchObject({ rating: 'blunder', loss: 400 });
    setScore(300, 0);
    await answer();
    setScore(0);
    for (let i = 0; i < 3; i++) await answer();
    expect(asked.slice(4).map(({ ply, bot }) => `${bot} ${ply}`)).toEqual([
      'analyst-deep 2',
      'analyst-deep 1',
      'analyst-deep 0',
      'analyst-deep-closer 1',
    ]);
    expect(analyst.view()).toMatchObject({ state: 'done' });
    expect(analyst.view()!.plies[2]!).toMatchObject({ rating: 'blunder', loss: 300 });
  });

  it('does not search where there was only one move', async () => {
    const game = gameOf('i0i9 f9f8 i9i7', ONE_MOVE).resign('black');
    const session = JSON.stringify({
      version: 2,
      flipped: false,
      opponent: null,
      record: toGameRecord(game, {}),
    });
    const controller = new Controller({ getItem: () => session, setItem: () => undefined });
    const plies: number[] = [];
    const analyst = new Analyst(controller, (request) => {
      plies.push(request.game.moves.length);
      return Promise.resolve({
        id: request.id,
        ...think(request.bot, request.game, 0, () => false),
      });
    });
    analyst.start();
    await vi.waitFor(() => expect(analyst.view()!.state).toBe('done'));
    expect(plies).toEqual([3, 2, 0, 3, 2, 0]);
    expect(analyst.view()!.plies.every((ply) => ply.lead !== null)).toBe(true);
    // Black's only move cannot be faulted, nor praised.
    expect(analyst.view()!.plies[2]).toMatchObject({ rating: 'standard', loss: 0 });
  });

  it('stops when closed, and goes on from there when opened again', async () => {
    const { controller, analyst, asked, answer } = setUp();
    controller.dispatch({ type: 'resign' });
    analyst.start();
    await answer();
    analyst.stop();
    expect(asked[1]!.signal.aborted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(analyst.view()).toBe(null);
    analyst.start();
    expect(asked.map(({ ply }) => ply)).toEqual([2, 1, 1]);
    // The same in the deeper pass, which goes on at once.
    for (let i = 0; i < 3; i++) await answer();
    expect(analyst.view()).toMatchObject({ state: 'deepening', seen: 1 });
    analyst.stop();
    await new Promise((resolve) => setTimeout(resolve));
    expect(analyst.view()).toBe(null);
    analyst.start();
    await vi.waitFor(() => expect(analyst.view()).toMatchObject({ state: 'deepening', seen: 1 }));
    expect(asked.map(({ ply }) => ply)).toEqual([2, 1, 1, 0, 2, 1, 1]);
  });

  it.each(['undo', 'new'] as const)('goes away on %s', async (type) => {
    const { controller, analyst, asked } = setUp();
    controller.dispatch({ type: 'resign' });
    analyst.start();
    controller.dispatch({ type: 'flip' });
    expect(analyst.view()).not.toBe(null);
    controller.dispatch(type === 'new' ? { type, opponent: null } : { type });
    expect(analyst.view()).toBe(null);
    expect(asked[0]!.signal.aborted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(analyst.view()).toBe(null);
  });

  it('keeps what it has when an answer brings no score, and can go on', async () => {
    const { controller, analyst, asked, answer, setScore } = setUp();
    controller.dispatch({ type: 'resign' });
    analyst.start();
    await answer();
    setScore(undefined);
    await answer();
    expect(analyst.view()!.state).toBe('failed');
    expect(analyst.view()!.plies.map((ply) => ply.lead)).toEqual([null, null, 10]);
    setScore(20);
    analyst.retry();
    await answer();
    await answer();
    // The same goes for the deeper pass, and the quick ratings stay.
    setScore(undefined);
    await answer();
    expect(analyst.view()!.state).toBe('failed');
    expect(analyst.view()!.plies.every((ply, i) => i === 0 || ply.rating)).toBe(true);
    setScore(20);
    analyst.retry();
    // There is nothing left to ask quickly, so the next question comes a moment later.
    await vi.waitFor(() => expect(asked).toHaveLength(6));
    for (let i = 0; i < 3; i++) await answer();
    expect(analyst.view()!.state).toBe('done');
    expect(asked.map(({ ply }) => ply)).toEqual([2, 1, 1, 0, 2, 2, 1, 0]);
  });
});

// Keeps the helpers honest: the session starts where the game does.
it('newSession has the one position', () => {
  expect(positionsOf(newSession()).map((game) => game.moves.map(formatIccsMove))).toEqual([[]]);
});
