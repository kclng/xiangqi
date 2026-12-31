/** The bots' own thread, so that the page never freezes. `worker-bots.ts` talks to it. */

import { readGameRecord } from '@xiangqi/engine';
import { stopwatch, think } from './brain.js';
import type { Answer, Question } from './worker-bots.js';

self.onmessage = ({ data }: MessageEvent<Question>): void => {
  const { id, bot, record, seed, limitMs } = data;
  const spent = stopwatch(() => performance.now());
  // If this throws, the page gets an `error` event.
  const choice = think(bot, readGameRecord(record), seed, () => spent() >= limitMs);
  const answer: Answer = { id, ...choice, tookMs: spent() };
  self.postMessage(answer);
};
