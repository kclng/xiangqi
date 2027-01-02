/**
 * The network bots, in a worker: the page's side of `net-worker.ts`.
 *
 * Unlike `worker-bots.ts`, a request that is no longer wanted does not kill the worker. A move
 * takes only milliseconds, and a new worker would have to load ONNX Runtime and the network
 * again. Its answer is simply ignored.
 */

import { toGameRecord } from '@xiangqi/engine';
import type { ChooseMove } from './bots.js';
import type { NetAnswer, NetQuestion } from './net-worker.js';
import { isNetworkBot } from './network.js';
import type { WorkerLike } from './worker-bots.js';

/** `models` is the address of the folder with `manifest.json`. */
export function networkBots(create: () => WorkerLike, models: string): ChooseMove {
  let worker: WorkerLike | null = null;
  let cancel: (reason: unknown) => void = () => undefined;

  return (request, signal) =>
    new Promise((resolve, reject) => {
      cancel(new DOMException('Another move was asked for.', 'AbortError'));
      if (signal.aborted) return reject(signal.reason);
      const { id, bot, game, seed, onLoading } = request;
      if (!isNetworkBot(bot)) return reject(new Error(`${bot} has no network`));

      const finish = (): void => {
        signal.removeEventListener('abort', onAbort);
        cancel = () => undefined;
        if (current) current.onmessage = current.onerror = current.onmessageerror = null;
      };
      cancel = (reason) => {
        finish();
        reject(reason);
      };
      const onAbort = (): void => cancel(signal.reason);
      /** A worker that broke down is replaced with the next request. */
      const fail = (message: string): void => {
        if (current) current.terminate();
        if (worker === current) worker = null;
        cancel(new Error(message));
      };

      const current = (worker ??= create());
      current.onmessage = ({ data }: MessageEvent<NetAnswer>) => {
        if (data.id !== id) return;
        try {
          if ('loading' in data) return onLoading?.();
          if ('problem' in data) return cancel(new Error(data.problem));
          game.applyMove(data.move); // throws if it is not a legal move
          finish();
          resolve(data);
        } catch (error) {
          fail(error instanceof Error ? error.message : 'The answer makes no sense.');
        }
      };
      current.onerror = (event) => fail(event.message || 'The worker failed.');
      current.onmessageerror = () => fail('The answer could not be read.');
      signal.addEventListener('abort', onAbort);
      const question: NetQuestion = { id, bot, record: toGameRecord(game, {}), seed, models };
      current.postMessage(question);
    });
}
