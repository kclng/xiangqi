/** Plays many pairs of games at once, one in each worker. */

import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Pair } from './match.ts';
import type { Player } from './players.ts';

export interface Job {
  readonly a: Player;
  readonly b: Player;
  readonly opening: string;
  readonly number: number;
  /** To put into the records of the games. */
  readonly provenance?: object;
}

/** In the order of the jobs, and the same however many workers there are. */
export async function playAll(
  jobs: readonly Job[],
  done: (pair: Pair, index: number) => void = () => {},
  workers = availableParallelism(),
): Promise<Pair[]> {
  // With none, the result would be a list of nothing.
  if (!(workers >= 1)) throw new RangeError(`${workers} workers`);
  const pairs = new Array<Pair>(jobs.length);
  const all: Worker[] = [];
  let next = 0;
  const one = async (): Promise<void> => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { execArgv: [] });
    all.push(worker);
    while (next < jobs.length) {
      const index = next++;
      const pair = await answer(worker, jobs[index]!);
      pairs[index] = pair;
      done(pair, index);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, one));
  } finally {
    // If one failed, nobody waits for the games of the others.
    await Promise.all(all.map((worker) => worker.terminate()));
  }
  return pairs;
}

/** Or an error, also if the worker stops without one: else nobody would ever hear of it. */
export function answer(worker: Worker, job: Job): Promise<Pair> {
  return new Promise((resolve, reject) => {
    const settle = (act: () => void): void => {
      // Only ours: Node has listeners of its own there.
      worker.off('message', onMessage).off('error', onError).off('exit', onExit);
      act();
    };
    const onMessage = (pair: Pair): void => settle(() => resolve(pair));
    const onError = (error: Error): void => settle(() => reject(error));
    const onExit = (code: number): void =>
      settle(() => reject(new Error(`a worker stopped, with code ${code}`)));
    worker.on('message', onMessage).on('error', onError).on('exit', onExit);
    worker.postMessage(job);
  });
}
