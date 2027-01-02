/**
 * The network bots' own thread. Loads ONNX Runtime and a network only when a game with one of
 * them needs it, and keeps them for the next move. `network-bots.ts` talks to it.
 */

import { INPUT_SIZE, PLANES, encode, randomFor, readGameRecord } from '@xiangqi/engine';
import type { GameRecord } from '@xiangqi/engine';
import * as ort from 'onnxruntime-web/wasm';
import runtimeUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { type Manifest, type NetworkEntry, checkManifest } from './models.js';
import { NETWORK_BOTS, type NetworkBotId, networkMove } from './network.js';
import type { MoveResult } from './bots.js';

export interface NetQuestion {
  readonly id: number;
  readonly bot: NetworkBotId;
  readonly record: GameRecord;
  readonly seed: number;
  /** The address of the folder with `manifest.json`: this worker does not know the page's. */
  readonly models: string;
}

export type NetAnswer =
  | MoveResult
  /** It has to download first. */
  | { readonly id: number; readonly loading: true }
  | { readonly id: number; readonly problem: string };

// GitHub Pages cannot send the headers that more threads would need.
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(runtimeUrl, self.location.href).href };
ort.env.logLevel = 'error';

/** By the network's id. A failed one is forgotten, so that the next move tries again. */
const sessions = new Map<string, Promise<ort.InferenceSession>>();

async function entryOf(models: string, id: string): Promise<NetworkEntry> {
  // Asked again each time a network is loaded: after an update, the old file may be gone.
  const response = await fetch(new URL('manifest.json', models), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`the list of networks: ${response.status}`);
  const manifest: Manifest = checkManifest(await response.json());
  const entry = manifest.networks.find((each) => each.id === id);
  if (!entry) throw new Error(`no network ${id}: the page may be out of date`);
  return entry;
}

const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function load(models: string, id: string): Promise<ort.InferenceSession> {
  const entry = await entryOf(models, id);
  const response = await fetch(new URL(entry.file, models));
  if (!response.ok) throw new Error(`${entry.file}: ${response.status}`);
  const bytes = await response.arrayBuffer();
  // Before ONNX Runtime sees it (spec §3.4).
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== entry.sha256) {
    throw new Error(`${entry.file} is not the network it should be`);
  }
  return ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] });
}

function session(models: string, id: string, loading: () => void): Promise<ort.InferenceSession> {
  let found = sessions.get(id);
  if (!found) {
    loading();
    found = load(models, id);
    sessions.set(id, found);
    found.catch(() => sessions.delete(id));
  }
  return found;
}

const planes = new Float32Array(INPUT_SIZE);

async function answer({ id, bot, record, seed, models }: NetQuestion): Promise<NetAnswer> {
  const game = readGameRecord(record);
  const network = await session(models, bot, () => self.postMessage({ id, loading: true }));
  const start = performance.now();
  const input = new ort.Tensor('float32', encode(game, planes), [1, PLANES, 10, 9]);
  const { policy } = await network.run({ planes: input });
  const { temperature } = NETWORK_BOTS[bot];
  const move = networkMove(game, policy!.data as Float32Array, temperature, randomFor(game, seed));
  return { id, move, tookMs: performance.now() - start };
}

self.onmessage = ({ data }: MessageEvent<NetQuestion>): void => {
  answer(data).then(
    (reply) => self.postMessage(reply),
    (error: unknown) =>
      self.postMessage({
        id: data.id,
        problem: error instanceof Error ? error.message : String(error),
      }),
  );
};
