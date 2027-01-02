import { GameState, formatIccsMove, parseIccsMove, policyIndex, randomFor } from '@xiangqi/engine';
import { describe, expect, it, vi } from 'vitest';
import { BotPlayer } from '../src/bot-player.js';
import { type ChooseMove, OfflineError, nextId } from '../src/bots.js';
import { Controller } from '../src/controller.js';
import { MAX_BYTES, checkManifest } from '../src/models.js';
import type { NetQuestion } from '../src/net-worker.js';
import { networkBots } from '../src/network-bots.js';
import { networkMove } from '../src/network.js';
import manifest from '../../models/manifest.json';
import { botText, playerText } from '../src/text.js';
import type { WorkerLike } from '../src/worker-bots.js';

const start = GameState.start();
/** Numbers for every one of the 8,100 moves: `best` far ahead, the others all the same. */
const policyFor = (game: GameState, best: string, lead: number): Float32Array => {
  const policy = new Float32Array(8100);
  policy[policyIndex(parseIccsMove(best), game.position.sideToMove)] = lead;
  return policy;
};

describe('networkMove', () => {
  it('always takes the favorite at temperature 0, and the first of equal ones', () => {
    const policy = policyFor(start, 'h2e2', 0.01);
    expect(formatIccsMove(networkMove(start, policy, 0, () => 0.99))).toBe('h2e2');
    const first = start.legalMoves()[0]!;
    expect(networkMove(start, new Float32Array(8100), 0, () => 0.5)).toEqual(first);
  });

  it('plays other moves as well, less often when it is colder, and the same for a seed', () => {
    const policy = policyFor(start, 'h2e2', 2);
    const share = (temperature: number): number => {
      let favorite = 0;
      for (let seed = 0; seed < 400; seed++) {
        const move = networkMove(start, policy, temperature, randomFor(start, seed));
        if (formatIccsMove(move) === 'h2e2') favorite++;
      }
      return favorite / 400;
    };
    // e^2 against 43 others with e^0: 15% of the time, and at 0.5, e^4 against 43: 56%.
    expect(share(1)).toBeCloseTo(Math.exp(2) / (Math.exp(2) + 43), 1);
    expect(share(0.5)).toBeCloseTo(Math.exp(4) / (Math.exp(4) + 43), 1);
    const again = (seed: number) => networkMove(start, policy, 1, randomFor(start, seed));
    expect(again(7)).toEqual(again(7));
  });

  it('refuses what makes no sense', () => {
    const policy = new Float32Array(8100);
    expect(() => networkMove(start, policy, -1, Math.random)).toThrow(RangeError);
    policy[policyIndex(start.legalMoves()[3]!, 'red')] = Number.NaN;
    expect(() => networkMove(start, policy, 1, Math.random)).toThrow('no number');
  });
});

describe('checkManifest', () => {
  it('refuses a manifest that the app could not trust', () => {
    const [entry] = manifest.networks;
    const wrong = (change: object) => ({ ...manifest, networks: [{ ...entry, ...change }] });
    expect(checkManifest(manifest)).toBe(manifest);
    expect(() => checkManifest({ ...manifest, schemaVersion: 2 })).toThrow('schema version');
    expect(() => checkManifest(wrong({ file: '../secret.onnx' }))).toThrow('no file');
    expect(() => checkManifest(wrong({ file: 'other.onnx' }))).toThrow('SHA-256');
    expect(() => checkManifest(wrong({ sizeBytes: MAX_BYTES + 1 }))).toThrow('bytes');
    expect(() => checkManifest({ ...manifest, networks: [entry, entry] })).toThrow('twice');
    // The spec's default until the data has been looked at: not to be published.
    expect(() => checkManifest(wrong({ license: 'TBD — do not publish' }))).toThrow('license');
    expect(() => checkManifest(wrong({ license: ' ' }))).toThrow('license');
    const provenance = { ...entry!.provenance, dataLicense: '' };
    expect(() => checkManifest(wrong({ provenance }))).toThrow('dataLicense');
  });
});

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  onmessageerror: WorkerLike['onmessageerror'] = null;
  readonly questions: NetQuestion[] = [];
  killed = false;
  postMessage(question: NetQuestion): void {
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

describe('networkBots', () => {
  const models = 'https://example.test/xiangqi/models/';
  const setUp = () => {
    const workers: FakeWorker[] = [];
    const chooseMove = networkBots(() => {
      workers.push(new FakeWorker());
      return workers.at(-1)!;
    }, models);
    const ask = (signal = new AbortController().signal, onLoading = () => {}) => {
      const request = {
        id: nextId(),
        bot: 'net-first' as const,
        game: start,
        seed: 5,
        limitMs: 60_000,
      };
      return { id: request.id, answer: chooseMove({ ...request, onLoading }, signal) };
    };
    return { workers, ask };
  };

  it('asks its worker, says when it downloads, and keeps the worker for the next move', async () => {
    const { workers, ask } = setUp();
    const loading = vi.fn();
    const { id, answer } = ask(undefined, loading);
    expect(workers[0]!.questions[0]).toMatchObject({ id, bot: 'net-first', seed: 5, models });
    workers[0]!.answer({ id, loading: true });
    expect(loading).toHaveBeenCalledOnce();
    workers[0]!.answer({ id, move: parseIccsMove('h2e2'), tookMs: 3 });
    expect(await answer).toMatchObject({ id, tookMs: 3 });
    ask();
    expect(workers).toHaveLength(1);
  });

  it('keeps the worker and what it loaded when a move is no longer wanted', async () => {
    const { workers, ask } = setUp();
    const abort = new AbortController();
    const first = ask(abort.signal);
    abort.abort(new Error('undone'));
    await expect(first.answer).rejects.toThrow('undone');
    // Its answer still comes, and is not taken for the next one's.
    const second = ask();
    workers[0]!.answer({ id: first.id, move: parseIccsMove('h2e2') });
    workers[0]!.answer({ id: second.id, move: parseIccsMove('b2e2') });
    expect((await second.answer).move).toEqual(parseIccsMove('b2e2'));
    expect(workers).toHaveLength(1);
    expect(workers[0]!.killed).toBe(false);
  });

  it('fails when the network cannot be loaded, and tries again with the next request', async () => {
    const { workers, ask } = setUp();
    const first = ask();
    workers[0]!.answer({ id: first.id, problem: 'no connection', offline: true });
    await expect(first.answer).rejects.toThrow(OfflineError);
    // Anything else is not blamed on the connection.
    const again = ask();
    workers[0]!.answer({ id: again.id, problem: 'not the network it should be', offline: false });
    await expect(again.answer).rejects.toThrow(/^not the network/);
    await expect(again.answer).rejects.not.toThrow(OfflineError);
    const second = ask();
    expect(workers[0]!.questions).toHaveLength(3);
    // A worker that breaks down, or answers nonsense, is replaced.
    workers[0]!.answer({ id: second.id, move: parseIccsMove('a0a9') });
    await expect(second.answer).rejects.toThrow();
    expect(workers[0]!.killed).toBe(true);
    const third = ask();
    workers[1]!.fail('gone');
    await expect(third.answer).rejects.toThrow('gone');
    expect(workers).toHaveLength(2);
  });
});

describe('networkBots, when the worker does not answer', () => {
  const setUp = () => {
    vi.useFakeTimers();
    const workers: FakeWorker[] = [];
    const chooseMove = networkBots(() => {
      workers.push(new FakeWorker());
      return workers.at(-1)!;
    }, 'https://example.test/models/');
    const ask = () => {
      const request = { id: nextId(), bot: 'net-first' as const, game: start, seed: 5 };
      const answer = chooseMove({ ...request, limitMs: 30_000 }, new AbortController().signal);
      answer.catch(() => {}); // looked at later
      return { id: request.id, answer };
    };
    return { workers, ask };
  };

  it('gives up on a worker that is silent for ten seconds, and starts a new one', async () => {
    const { workers, ask } = setUp();
    try {
      const { answer } = ask();
      await vi.advanceTimersByTimeAsync(9000);
      expect(workers[0]!.killed).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      await expect(answer).rejects.toThrow('stopped answering');
      expect(workers[0]!.killed).toBe(true);
      ask();
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits out a download as long as the worker is alive, but not a move', async () => {
    const { workers, ask } = setUp();
    try {
      const { id, answer } = ask();
      workers[0]!.answer({ id, loading: true });
      for (let second = 0; second < 100; second++) {
        await vi.advanceTimersByTimeAsync(1000);
        workers[0]!.answer({ id, alive: true });
      }
      workers[0]!.answer({ id, loading: false });
      // From here, the limit of 30 seconds counts.
      for (let second = 0; second < 29; second++) {
        await vi.advanceTimersByTimeAsync(1000);
        workers[0]!.answer({ id, alive: true });
      }
      expect(workers[0]!.killed).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      await expect(answer).rejects.toThrow('took too long');
      expect(workers[0]!.killed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the player', () => {
  it('sees when a network bot downloads, and when it could not', async () => {
    const controller = new Controller(null);
    let load = (): void => {};
    let fail: (error: Error) => void = () => {};
    const chooseMove: ChooseMove = (request) =>
      new Promise((_, reject) => {
        load = () => request.onLoading?.();
        fail = (error) => reject(error);
      });
    const bots = new BotPlayer(controller, chooseMove);
    controller.dispatch({ type: 'new', opponent: { bot: 'net-first', color: 'red', seed: 1 } });
    expect(bots.view().state).toBe('thinking');
    load();
    expect(bots.view().state).toBe('loading');
    expect(playerText(start, 'red', { bot: 'net-first', color: 'red', seed: 1 }, bots.view())).toBe(
      'downloading…',
    );
    expect(botText('net-first', 'loading')).toBe('Downloading net-first, about 5 MB.');
    fail(new OfflineError('no connection'));
    await vi.waitFor(() => expect(bots.view().state).toBe('offline'));
    expect(botText('net-first', 'offline')).toBe(
      'net-first could not be downloaded. Are you online?',
    );
    expect(playerText(start, 'red', { bot: 'net-first', color: 'red', seed: 1 }, bots.view())).toBe(
      'stopped',
    );
    // Any other problem, and trying again.
    bots.retry();
    expect(bots.view().state).toBe('thinking');
    fail(new Error('not the network it should be'));
    await vi.waitFor(() => expect(bots.view().state).toBe('failed'));
    expect(botText('net-first', 'failed')).toBe('net-first ran into a problem');
    expect(botText('easy', 'failed')).toBe('code-easy ran into a problem');
    expect(botText('easy', 'thinking')).toBeNull();
  });
});
