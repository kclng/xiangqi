/** The bots, in a worker: the page's side of `worker.ts`. */

import { type GameRecord, greedyMove, randomFor, toGameRecord } from '@xiangqi/engine';
import type { ChooseMove, MoveResult, Thinker } from './bots.js';

/** What the worker is sent: a request, with the game in a form that can be copied. */
export interface Question {
  readonly id: number;
  readonly bot: Thinker;
  readonly record: GameRecord;
  readonly seed: number;
  readonly limitMs: number;
}
/** What it sends back: signs of life while it thinks, then the move. */
export type Answer = MoveResult | { readonly id: number; readonly alive: true };

/** The part of `Worker` used here. */
export type WorkerLike = Pick<
  Worker,
  'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'
>;

/** How long before the limit the worker is asked to finish by itself, with a better move. */
const SPARE_MS = 5000;
export const TICK_MS = 1000;
/** A worker sends a sign of life every second. After this many ticks without, it is gone. */
export const SILENT_TICKS = 10;

/**
 * Answers one request at a time; a new one cancels the one before. The worker is kept
 * between moves. To cancel, it is killed, which ends the work at once, and the next
 * request starts a new one.
 *
 * A phone may stop a worker without telling the page. So a worker that has gone silent is
 * replaced, and asked again with the time that is left.
 */
export function workerBots(create: () => WorkerLike): ChooseMove {
  let idle: WorkerLike | null = null;
  let cancel: (reason: unknown) => void = () => undefined;

  const drop = (worker: WorkerLike): void => {
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    worker.terminate();
    if (idle === worker) idle = null;
  };

  return (request, signal) =>
    new Promise((resolve, reject) => {
      cancel(new DOMException('Another move was asked for.', 'AbortError'));
      if (signal.aborted) return reject(signal.reason);
      const { id, bot, game, seed, limitMs } = request;
      let worker: WorkerLike | null = null;
      let left = Math.ceil(limitMs / TICK_MS);
      let silent = 0;
      let over = false;

      const finish = (): void => {
        over = true;
        clearInterval(timer);
        signal.removeEventListener('abort', onAbort);
        cancel = () => undefined;
      };
      cancel = (reason) => {
        finish();
        if (worker) drop(worker);
        reject(reason);
      };
      const onAbort = (): void => cancel(signal.reason);
      /** Whatever goes wrong in `step`, the request ends and nothing is left behind. */
      const safely = (step: () => void): void => {
        try {
          step();
        } catch (error) {
          cancel(error);
        }
      };

      const ask = (): void => {
        const current = idle ?? create();
        worker = current;
        idle = null;
        silent = 0;
        // Lost with a worker that went silent, but the player waited for it all the same.
        const before = Math.max(limitMs - left * TICK_MS, 0);
        /** Not once the request or this worker is done with, whatever still arrives. */
        const wanted = (): boolean => !over && worker === current;
        const fail = (message: string): void => {
          if (wanted()) cancel(new Error(message));
        };
        current.onmessage = ({ data }: MessageEvent<Answer>) =>
          safely(() => {
            if (!wanted() || data.id !== id) return;
            silent = 0;
            if ('alive' in data) {
              if (data.alive) return;
              throw new Error('The answer makes no sense.');
            }
            game.applyMove(data.move); // throws if it is not a legal move
            finish();
            // It may still die while it waits for the next request.
            current.onmessage = null;
            current.onerror = current.onmessageerror = () => {
              if (idle === current) drop(current);
            };
            idle = current;
            const { tookMs } = data;
            resolve(tookMs === undefined ? data : { ...data, tookMs: before + tookMs });
          });
        current.onerror = (event) => fail(event.message || 'The worker failed.');
        current.onmessageerror = () => fail('The answer could not be read.');
        const question: Question = {
          id,
          bot,
          record: toGameRecord(game, {}),
          seed,
          limitMs: Math.max(left * TICK_MS - SPARE_MS, 0),
        };
        current.postMessage(question);
      };

      signal.addEventListener('abort', onAbort);
      // Ticks rather than one long timeout, since a page that is asleep does not tick.
      const timer = setInterval(() => {
        left--;
        silent++;
        safely(() => {
          if (left <= 0) {
            const move = greedyMove(game, randomFor(game, seed));
            finish();
            if (worker) drop(worker);
            resolve({ id, move, tookMs: limitMs });
          } else if (silent >= SILENT_TICKS) {
            if (worker) drop(worker);
            worker = null;
            ask();
          }
        });
      }, TICK_MS);
      safely(ask);
    });
}
