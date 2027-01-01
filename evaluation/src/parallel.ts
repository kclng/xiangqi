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
  const pairs = new Array<Pair>(jobs.length);
  let next = 0;
  const one = async (): Promise<void> => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { execArgv: [] });
    try {
      while (next < jobs.length) {
        const index = next++;
        const pair = await new Promise<Pair>((resolve, reject) => {
          worker.once('message', resolve).once('error', reject);
          worker.postMessage(jobs[index]);
        });
        worker.removeAllListeners('error');
        pairs[index] = pair;
        done(pair, index);
      }
    } finally {
      await worker.terminate();
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, one));
  return pairs;
}
