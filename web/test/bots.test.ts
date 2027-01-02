import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GameState,
  formatIccsMove,
  greedyMove,
  parseIccsMove,
  parseSquare,
  parseFen,
  randomFor,
} from '@xiangqi/engine';
import { BotPlayer } from '../src/bot-player.js';
import { BOT_IDS, type ChooseMove, LIMIT_MS, type MoveRequest } from '../src/bots.js';
import { stopwatch, think } from '../src/brain.js';
import { Controller } from '../src/controller.js';
import { isNetworkBot } from '../src/network.js';
import { type Opponent, currentGame } from '../src/session.js';
import { type Question, type WorkerLike, workerBots } from '../src/worker-bots.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const later = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const start = GameState.start();
/** Few enough pieces that even code-veryhard is done at once. */
const few = GameState.start(parseFen('3k1a3/4a4/9/p8/9/9/P8/9/4A4/3AK4 w - - 0 1').position);

describe('think', () => {
  const never = (): boolean => false;
  it.each(BOT_IDS.filter((id) => !isNetworkBot(id)))(
    '%s plays a legal move, the same one for the same seed',
    (bot) => {
      const { move } = think(bot, few, 3, never);
      expect(few.legalMoves()).toContainEqual(move);
      expect(think(bot, few, 3, never).move).toEqual(move);
    },
  );

  it('leaves a network bot to its own worker', () => {
    expect(() => think('net-first', few, 3, never)).toThrow('own worker');
  });

  it('each level looks as far ahead as the app says, and varies its games', () => {
    for (const [bot, depth] of [
      ['easy', 2],
      ['medium', 3],
      ['hard', 5],
      ['veryhard', 7],
    ] as const) {
      expect(think(bot, few, 1, never).depth).toBe(depth);
    }
    const moves = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      moves.add(formatIccsMove(think('medium', start, seed, never).move));
    }
    expect(moves.size).toBeGreaterThan(3);
  });

  it('code-beginner is code-easy, but for 2 moves in 5 that are like those of Greedy', () => {
    let hurried = 0;
    for (let seed = 0; seed < 200; seed++) {
      // Only a search has a score.
      if (think('beginner', few, seed, never).score === undefined) hurried++;
    }
    expect(hurried / 200).toBeGreaterThan(0.3);
    expect(hurried / 200).toBeLessThan(0.5);
  });

  it('has a move even when it is out of time', () => {
    expect(think('hard', start, 1, () => true).depth).toBe(1);
  });
});

describe('stopwatch', () => {
  it('does not count the time asleep', () => {
    let time = 0;
    const spent = stopwatch(() => time);
    time = 900;
    expect(spent()).toBe(900);
    time = 600_000; // counts for a second
    expect(spent()).toBe(1900);
    time += 300;
    expect(spent()).toBe(2200);
  });
});

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  onmessageerror: WorkerLike['onmessageerror'] = null;
  readonly questions: Question[] = [];
  killed = false;
  postMessage(question: Question): void {
    this.questions.push(structuredClone(question)); // as a real worker would get it
  }
  terminate(): void {
    this.killed = true;
  }
  answer(data: object): void {
    (this.onmessage as ((event: { data: object }) => void) | null)?.({ data });
  }
  fail(message: string): void {
    (this.onerror as ((event: { message: string }) => void) | null)?.({ message });
  }
}

describe('workerBots', () => {
  const move = parseIccsMove('h9g7');
  const setUp = () => {
    const workers: FakeWorker[] = [];
    const chooseMove = workerBots(() => {
      workers.push(new FakeWorker());
      return workers.at(-1)!;
    });
    return { workers, chooseMove };
  };
  const request = (id: number, limitMs = LIMIT_MS): MoveRequest => ({
    id,
    bot: 'hard',
    game: start.applyMove(parseIccsMove('h2e2')),
    seed: 5,
    limitMs,
  });
  const signal = new AbortController().signal;

  it('sends the whole game, and keeps the worker for the next move', async () => {
    const { workers, chooseMove } = setUp();
    for (const id of [1, 2]) {
      const answer = chooseMove(request(id), signal);
      workers[0]!.answer({ id, move, depth: 5 });
      expect(await answer).toEqual({ id, move, depth: 5 });
    }
    expect(workers).toHaveLength(1);
    expect(workers[0]!.killed).toBe(false);
    expect(workers[0]!.questions[1]).toMatchObject({
      id: 2,
      bot: 'hard',
      seed: 5,
      record: { moves_iccs: ['h2e2'] },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('kills the worker on cancelling, and starts another for the next request', async () => {
    const { workers, chooseMove } = setUp();
    const abort = new AbortController();
    const answer = chooseMove(request(1), abort.signal);
    abort.abort(new Error('undo'));
    await expect(answer).rejects.toThrow('undo');
    expect(workers[0]!.killed).toBe(true);
    const next = chooseMove(request(2), signal);
    workers[0]!.answer({ id: 1, move }); // too late
    workers[1]!.answer({ id: 1, move }); // not the one asked for
    workers[1]!.answer({ id: 2, move });
    expect((await next).id).toBe(2);
    await expect(chooseMove(request(3), abort.signal)).rejects.toThrow('undo');
    expect(workers).toHaveLength(2);
  });

  it('does not take back a killed worker whose answer was already on its way', async () => {
    const { workers, chooseMove } = setUp();
    const abort = new AbortController();
    const answer = chooseMove(request(1), abort.signal);
    const late = new FakeWorker();
    late.onmessage = workers[0]!.onmessage;
    late.onerror = workers[0]!.onerror;
    abort.abort(new Error('undo'));
    await expect(answer).rejects.toThrow('undo');
    late.answer({ id: 1, move });
    const next = chooseMove(request(2), signal);
    late.answer({ id: 1, move: null }); // nor may it disturb the next request
    late.fail('too late');
    expect(workers).toHaveLength(2);
    workers[1]!.answer({ id: 2, move });
    expect((await next).id).toBe(2);
  });

  it('a new request cancels the one before', async () => {
    const { workers, chooseMove } = setUp();
    const first = chooseMove(request(1), signal);
    const second = chooseMove(request(2), signal);
    await expect(first).rejects.toThrow('Another move');
    expect(workers[0]!.killed).toBe(true);
    workers[1]!.answer({ id: 2, move });
    expect((await second).id).toBe(2);
  });

  it('plays the greedy move at the limit, if the worker has not finished by itself', async () => {
    const { workers, chooseMove } = setUp();
    const { game, seed } = request(1);
    const done = vi.fn();
    void chooseMove(request(1), signal).then(done);
    expect(workers[0]!.questions[0]!.limitMs).toBe(LIMIT_MS - 5000);
    for (let ms = 1000; ms < LIMIT_MS; ms += 1000) {
      await later(1000);
      workers[0]!.answer({ id: 1, alive: true });
    }
    expect(workers).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    await later(1000);
    expect(done).toHaveBeenCalledWith({
      id: 1,
      move: greedyMove(game, randomFor(game, seed)),
      tookMs: LIMIT_MS,
    });
    expect(workers[0]!.killed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('replaces a worker that goes silent, and asks again with the time left', async () => {
    const { workers, chooseMove } = setUp();
    const answer = chooseMove(request(1), signal);
    await later(9000);
    workers[0]!.answer({ id: 1, alive: true });
    await later(9000);
    expect(workers).toHaveLength(1);
    await later(1000);
    expect(workers).toHaveLength(2);
    expect(workers[0]!.killed).toBe(true);
    expect(workers[1]!.questions[0]).toMatchObject({ id: 1, limitMs: LIMIT_MS - 19_000 - 5000 });
    workers[1]!.answer({ id: 1, move, tookMs: 1200 });
    // With the time that the first worker wasted.
    expect(await answer).toEqual({ id: 1, move, tookMs: 20_200 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('notices that a worker breaks down while it waits', async () => {
    const { workers, chooseMove } = setUp();
    const answer = chooseMove(request(1), signal);
    workers[0]!.answer({ id: 1, move });
    await answer;
    workers[0]!.fail('out of memory');
    expect(workers[0]!.killed).toBe(true);
    void chooseMove(request(2), signal);
    expect(workers).toHaveLength(2);
  });

  it.each([
    null,
    {},
    { id: 1 },
    { id: 1, alive: false },
    { id: 1, move: null },
    { id: 1, move: { from: 0, to: 89 } },
  ])('does not trust an answer like %j', async (data) => {
    const { workers, chooseMove } = setUp();
    const abort = new AbortController();
    const answer = chooseMove(request(1), abort.signal);
    workers[0]!.answer(data as object);
    if (data && !('id' in data)) abort.abort(new Error('ignored')); // not for this request
    await expect(answer).rejects.toThrow();
    expect(workers[0]!.killed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports a worker that breaks down, and does not use it again', async () => {
    const { workers, chooseMove } = setUp();
    const answer = chooseMove(request(1), signal);
    workers[0]!.fail('boom');
    await expect(answer).rejects.toThrow('boom');
    void chooseMove(request(2), signal);
    expect(workers).toHaveLength(2);
    const broken = workerBots(() => {
      throw new Error('no workers here');
    });
    await expect(broken(request(1), signal)).rejects.toThrow('no workers');
    expect(vi.getTimerCount()).toBe(1); // only the second request above
  });
});

describe('BotPlayer', () => {
  /** Bots that answer when told to. */
  const setUp = (color: Opponent['color'], store: ConstructorParameters<typeof Controller>[0]) => {
    const controller = new Controller(store);
    const asked: { request: MoveRequest; signal: AbortSignal; answer: (move: string) => void }[] =
      [];
    let fail = false;
    const chooseMove: ChooseMove = (request, signal) =>
      new Promise((resolve, reject) => {
        if (fail) return reject(new Error('broken'));
        const answer = (text: string): void =>
          resolve({ id: request.id, move: parseIccsMove(text), tookMs: 1500 });
        asked.push({ request, signal, answer });
        // An answer that is already on its way still comes; it must do no harm.
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    const bots = new BotPlayer(controller, chooseMove);
    const tap = (...squares: string[]): void => {
      for (const name of squares) controller.dispatch({ type: 'tap', square: parseSquare(name) });
    };
    controller.dispatch({ type: 'new', opponent: { bot: 'easy', color, seed: 9 } });
    return {
      controller,
      bots,
      asked,
      tap,
      setFail: (value: boolean) => (fail = value),
      moves: () => currentGame(controller.view().session).moves.map(formatIccsMove).join(' '),
    };
  };

  it("answers each of the player's moves, but never at once", async () => {
    const { bots, asked, tap, moves } = setUp('black', null);
    expect(asked).toHaveLength(0);
    tap('h2', 'e2');
    expect(bots.view().state).toBe('thinking');
    expect(asked[0]!.request).toMatchObject({ bot: 'easy', seed: 9, limitMs: LIMIT_MS });
    asked[0]!.answer('h9g7');
    await later(300);
    expect(moves()).toBe('h2e2');
    await later(100);
    expect(moves()).toBe('h2e2 h9g7');
    expect(bots.view().state).toBe('waiting');
    expect(bots.view().tookMs).toBe(1500);
    tap('h0'); // selecting asks for nothing
    expect(asked).toHaveLength(1);
  });

  it('starts when it plays Red', async () => {
    const { asked, moves } = setUp('red', null);
    asked[0]!.answer('b0c2');
    await later(400);
    expect(moves()).toBe('b0c2');
  });

  it.each(['undo', 'resign', 'new'] as const)('stops thinking on %s', async (type) => {
    const { controller, bots, asked, tap, moves } = setUp('black', null);
    tap('h2', 'e2');
    controller.dispatch(type === 'new' ? { type, opponent: null } : { type });
    expect(asked[0]!.signal.aborted).toBe(true);
    expect(bots.view().state).toBe('waiting');
    const before = moves();
    asked[0]!.answer('h9g7');
    await later(1000);
    expect(moves()).toBe(before);
    expect(bots.view().state).toBe('waiting'); // stopped, not failed
  });

  it('forgets an answer that comes just before an undo', async () => {
    const { controller, bots, asked, tap, moves } = setUp('black', null);
    tap('h2', 'e2');
    asked[0]!.answer('h9g7');
    await later(200);
    controller.dispatch({ type: 'undo' });
    tap('b2', 'e2');
    await later(1000);
    expect(moves()).toBe('b2e2');
    expect(bots.view().state).toBe('thinking');
    asked[1]!.answer('b9c7');
    await later(400);
    expect(moves()).toBe('b2e2 b9c7');
    expect(asked[1]!.request.id).not.toBe(asked[0]!.request.id);
  });

  it('forgets how long a move took once that move is taken back', async () => {
    const { controller, bots, asked, tap } = setUp('black', null);
    tap('h2', 'e2');
    asked[0]!.answer('h9g7');
    await later(400);
    controller.dispatch({ type: 'resign' });
    expect(bots.view().tookMs).toBe(1500);
    controller.dispatch({ type: 'undo' });
    expect(bots.view().tookMs).toBe(1500);
    controller.dispatch({ type: 'undo' });
    expect(bots.view().tookMs).toBe(null);
  });

  it('keeps thinking when the board is turned', () => {
    const { controller, asked, tap } = setUp('black', null);
    tap('h2', 'e2');
    controller.dispatch({ type: 'flip' });
    expect(asked[0]!.signal.aborted).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it('says when the bot breaks down or plays an illegal move, and can try again', async () => {
    const { bots, asked, tap, moves, setFail } = setUp('black', null);
    setFail(true);
    tap('h2', 'e2');
    await later(400);
    expect(bots.view().state).toBe('failed');
    setFail(false);
    bots.retry();
    expect(bots.view().state).toBe('thinking');
    asked[0]!.answer('a0a9');
    await later(400);
    expect(bots.view().state).toBe('failed');
    bots.retry();
    asked[1]!.answer('h9g7');
    await later(400);
    expect(moves()).toBe('h2e2 h9g7');
    bots.retry(); // nothing to do
    expect(asked).toHaveLength(2);
  });

  it('keeps a notice up while the bot moves', async () => {
    const { controller, asked, tap } = setUp('black', null);
    tap('h2', 'e2');
    controller.notify('Hello');
    asked[0]!.answer('h9g7');
    await later(400);
    expect(controller.view().notice).toBe('Hello');
  });

  it('two tabs both think, and end up with one move', async () => {
    const items = new Map<string, string>();
    const store = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    };
    const one = setUp('black', store);
    one.tap('h2', 'e2');
    const controller = new Controller(store);
    const answers: ((move: string) => void)[] = [];
    new BotPlayer(controller, ({ id }) => {
      return new Promise((resolve) =>
        answers.push((text) => resolve({ id, move: parseIccsMove(text) })),
      );
    });
    one.asked[0]!.answer('h9g7');
    answers[0]!('h9g7');
    await later(400);
    expect(one.moves()).toBe('h2e2 h9g7');
    expect(currentGame(controller.view().session).moves).toHaveLength(2);
    one.tap('h0', 'g2');
    expect(one.moves()).toBe('h2e2 h9g7 h0g2');
  });
});
