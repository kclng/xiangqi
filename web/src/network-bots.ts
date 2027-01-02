/**
 * The network bots, in a worker: the page's side of `net-worker.ts`.
 *
 * Unlike `worker-bots.ts`, a request that is no longer wanted does not kill the worker. A move
 * takes only milliseconds, and a new worker would have to load ONNX Runtime and the network
 * again. Its answer is simply ignored. There is no other bot to fall back on either: a worker
 * that stops answering, or takes too long, fails the request, and the player can try again.
 */

import { toGameRecord } from '@xiangqi/engine';
import { type ChooseMove, OfflineError } from './bots.js';
import type { NetAnswer, NetQuestion } from './net-worker.js';
import { isNetworkBot } from './network.js';
import { SILENT_TICKS, TICK_MS, type WorkerLike } from './worker-bots.js';

/** `models` is the address of the folder with `manifest.json`. */
export function networkBots(create: () => WorkerLike, models: string): ChooseMove {
  let worker: WorkerLike | null = null;
  let cancel: (reason: unknown) => void = () => undefined;

  return (request, signal) =>
    new Promise((resolve, reject) => {
      cancel(new DOMException('Another move was asked for.', 'AbortError'));
      if (signal.aborted) return reject(signal.reason);
      const { id, bot, game, seed, limitMs, onLoading } = request;
      if (!isNetworkBot(bot)) return reject(new Error(`${bot} has no network`));
      const current = (worker ??= create());
      let silent = 0;
      /** Ticks of thinking: the download does not count (docs/decisions.md). */
      let thought = 0;
      let loading = false;

      const finish = (): void => {
        clearInterval(timer);
        signal.removeEventListener('abort', onAbort);
        cancel = () => undefined;
        current.onmessage = current.onerror = current.onmessageerror = null;
      };
      cancel = (reason) => {
        finish();
        reject(reason);
      };
      const onAbort = (): void => cancel(signal.reason);
      /** A worker that broke down is replaced with the next request. */
      const fail = (message: string): void => {
        current.terminate();
        if (worker === current) worker = null;
        cancel(new Error(message));
      };

      current.onmessage = ({ data }: MessageEvent<NetAnswer>) => {
        if (data.id !== id) return;
        silent = 0;
        try {
          if ('alive' in data) return;
          if ('loading' in data) {
            loading = data.loading;
            return loading ? onLoading?.() : undefined;
          }
          if ('problem' in data) {
            return cancel(data.offline ? new OfflineError(data.problem) : new Error(data.problem));
          }
          game.applyMove(data.move); // throws if it is not a legal move
          finish();
          resolve(data);
        } catch (error) {
          fail(error instanceof Error ? error.message : 'The answer makes no sense.');
        }
      };
      current.onerror = (event) => fail(event.message || 'The worker failed.');
      current.onmessageerror = () => fail('The answer could not be read.');
      // Ticks rather than one long timeout, since a page that is asleep does not tick.
      const timer = setInterval(() => {
        silent++;
        if (!loading) thought++;
        // A phone may stop a worker without telling the page.
        if (silent >= SILENT_TICKS) fail('The network bot stopped answering.');
        else if (thought * TICK_MS >= limitMs) fail('The network bot took too long.');
      }, TICK_MS);
      signal.addEventListener('abort', onAbort);
      const question: NetQuestion = { id, bot, record: toGameRecord(game, {}), seed, models };
      current.postMessage(question);
    });
}
