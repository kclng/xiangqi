/** The bots, in a worker: the page's side of `worker.ts`. */

import { type GameRecord, greedyMove, randomFor, toGameRecord } from '@xiangqi/engine';
import type { BotId, ChooseMove, MoveResult } from './bots.js';

/** What the worker is sent: a request, with the game in a form that can be copied. */
export interface Question {
  readonly id: number;
  readonly bot: BotId;
  readonly record: GameRecord;
  readonly seed: number;
  readonly limitMs: number;
}
export type Answer = MoveResult;

/** The part of `Worker` used here. */
export type WorkerLike = Pick<
  Worker,
  'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'
>;

/** How long before the limit the worker is asked to finish by itself, with a better move. */
const SPARE_MS = 5000;
const TICK_MS = 1000;

/**
 * Answers one request at a time; a new one cancels the one before. The worker is kept
 * between moves. To cancel, it is killed, which ends the work at once, and the next
 * request starts a new one.
 */
export function workerBots(create: () => WorkerLike): ChooseMove {
  let idle: WorkerLike | null = null;
  let cancel: (reason: unknown) => void = () => undefined;

  return (request, signal) =>
    new Promise((resolve, reject) => {
      cancel(new DOMException('Another move was asked for.', 'AbortError'));
      if (signal.aborted) return reject(signal.reason);
      const { id, bot, game, seed, limitMs } = request;
      const worker = idle ?? create();
      idle = null;

      const finish = (keep: boolean): void => {
        clearInterval(timer);
        signal.removeEventListener('abort', onAbort);
        cancel = () => undefined;
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        if (keep) idle = worker;
        else worker.terminate();
      };
      cancel = (reason) => {
        finish(false);
        reject(reason);
      };
      const onAbort = (): void => cancel(signal.reason);
      signal.addEventListener('abort', onAbort);

      // Ticks rather than one long timeout, since a page that is asleep does not tick.
      let left = Math.ceil(limitMs / TICK_MS);
      const timer = setInterval(() => {
        if (--left > 0) return;
        finish(false);
        resolve({ id, move: greedyMove(game, randomFor(game, seed)), tookMs: limitMs });
      }, TICK_MS);

      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if (data.id !== id) return;
        finish(true);
        resolve(data);
      };
      worker.onerror = (event) => cancel(new Error(event.message || 'The worker failed.'));
      worker.onmessageerror = () => cancel(new Error('The answer could not be read.'));
      const question: Question = {
        id,
        bot,
        record: toGameRecord(game, {}),
        seed,
        limitMs: Math.max(limitMs - SPARE_MS, 0),
      };
      worker.postMessage(question);
    });
}
