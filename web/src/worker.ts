/** The bots' own thread, so that the page never freezes. `worker-bots.ts` talks to it. */

import { readGameRecord } from '@xiangqi/engine';
import { stopwatch, think } from './brain.js';
import type { Answer, Question } from './worker-bots.js';

const send = (answer: Answer): void => self.postMessage(answer);

self.onmessage = ({ data }: MessageEvent<Question>): void => {
  const { id, bot, record, seed, limitMs } = data;
  send({ id, alive: true });
  const spent = stopwatch(() => performance.now());
  let told = 0;
  const outOfTime = (): boolean => {
    const ms = spent();
    if (ms - told >= 1000) {
      told = ms;
      send({ id, alive: true });
    }
    return ms >= limitMs;
  };
  // If this throws, the page gets an `error` event.
  const choice = think(bot, readGameRecord(record), seed, outOfTime);
  send({ id, ...choice, tookMs: spent() });
};
