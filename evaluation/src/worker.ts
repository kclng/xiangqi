/** Plays one pair of games after another. The other side is `parallel.ts`. */

import { parentPort } from 'node:worker_threads';
import { playPair } from './match.ts';
import type { Job } from './parallel.ts';
import { type Choose, type Player, load } from './players.ts';

const port = parentPort!;
const loaded = new Map<string, Promise<Choose>>();

function get(player: Player): Promise<Choose> {
  const key = JSON.stringify(player);
  if (!loaded.has(key)) loaded.set(key, load(player));
  return loaded.get(key)!;
}

port.on('message', ({ a, b, opening, number, provenance }: Job) => {
  void (async () => {
    port.postMessage(await playPair(await get(a), await get(b), opening, number, provenance));
  })();
});
