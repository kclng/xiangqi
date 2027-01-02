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
  /** Every second while it works on a question, so that the page sees it is still there. */
  | { readonly id: number; readonly alive: true }
  /** It has to download first (true), and is done with that (false). */
  | { readonly id: number; readonly loading: boolean }
  /** `offline`: it could not download, so the connection may be the problem. */
  | { readonly id: number; readonly problem: string; readonly offline: boolean };

// GitHub Pages cannot send the headers that more threads would need.
ort.env.wasm.numThreads = 1;
// Only if `wasmBinary` were missing: `loadRuntime` sets it.
ort.env.wasm.wasmPaths = { wasm: new URL(runtimeUrl, self.location.href).href };
ort.env.logLevel = 'error';

/** A download that gets no data for this long is given up. */
const STALLED_MS = 20_000;

class Offline extends Error {}

/**
 * Fetches a whole file. Fails with `Offline` if the connection does: also when it stops sending
 * for `STALLED_MS`, which `fetch` would wait out forever.
 */
async function bytesOf(url: URL, init: RequestInit = {}): Promise<ArrayBuffer> {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), STALLED_MS);
  let response: Response;
  const parts: Uint8Array[] = [];
  try {
    response = await fetch(url, { ...init, signal: stop.signal });
    if (response.ok) {
      const reader = response.body!.getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        parts.push(part.value);
        clearTimeout(timer);
        timer = setTimeout(() => stop.abort(), STALLED_MS);
      }
    }
  } catch (error) {
    throw new Offline(error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
  // A server that answers, even with an error, is not a connection that fails.
  if (!response.ok) throw new Error(`${url.pathname}: ${response.status}`);
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes.buffer;
}

/**
 * ONNX Runtime's own code, fetched here rather than by ONNX Runtime, so that a download that
 * stops is noticed. Forgotten if it fails, so that the next move tries again.
 */
let runtime: Promise<void> | null = null;
function loadRuntime(): Promise<void> {
  runtime ??= bytesOf(new URL(runtimeUrl, self.location.href)).then((bytes) => {
    ort.env.wasm.wasmBinary = bytes;
  });
  runtime.catch(() => (runtime = null));
  return runtime;
}

async function entryOf(models: string, id: string): Promise<NetworkEntry> {
  // Asked again each time a network is loaded: after an update, the old file may be gone.
  const manifest: Manifest = checkManifest(
    JSON.parse(
      new TextDecoder().decode(
        await bytesOf(new URL('manifest.json', models), { cache: 'no-cache' }),
      ),
    ),
  );
  const entry = manifest.networks.find((each) => each.id === id);
  if (!entry) throw new Error(`no network ${id}: the page may be out of date`);
  return entry;
}

const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function load(models: string, id: string): Promise<ort.InferenceSession> {
  const [entry] = await Promise.all([entryOf(models, id), loadRuntime()]);
  const bytes = await bytesOf(new URL(entry.file, models));
  // Before ONNX Runtime sees it (spec §3.4).
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== entry.sha256) {
    throw new Error(`${entry.file} is not the network it should be`);
  }
  return ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] });
}

/** By the network's id. A failed one is forgotten, so that the next move tries again. */
const sessions = new Map<string, Promise<ort.InferenceSession>>();

async function session(
  models: string,
  id: string,
  loading: (now: boolean) => void,
): Promise<ort.InferenceSession> {
  const found = sessions.get(id);
  if (found) return found;
  const loaded = load(models, id);
  sessions.set(id, loaded);
  loaded.catch(() => sessions.delete(id));
  loading(true);
  try {
    return await loaded;
  } finally {
    loading(false);
  }
}

async function answer(question: NetQuestion): Promise<NetAnswer> {
  const { id, bot, record, seed, models } = question;
  const game = readGameRecord(record);
  const network = await session(models, bot, loading);
  const start = performance.now();
  const planes = new Float32Array(INPUT_SIZE);
  const input = new ort.Tensor('float32', encode(game, planes), [1, PLANES, 10, 9]);
  const { policy } = await network.run({ planes: input });
  const { temperature } = NETWORK_BOTS[bot];
  const move = networkMove(game, policy!.data as Float32Array, temperature, randomFor(game, seed));
  return { id, move, tookMs: performance.now() - start };
}

/**
 * One question at a time: two would share the network while one of them is still running.
 * A question that a newer one replaced before its turn is not answered: the page no longer
 * waits for it. Signs of life and downloads are told to the newest, which may wait for an
 * older one's download.
 */
let queue = Promise.resolve();
let latest = 0;
let waiting = 0;
let downloading = false;

function loading(now: boolean): void {
  downloading = now;
  self.postMessage({ id: latest, loading: now });
}

setInterval(() => {
  if (waiting > 0) self.postMessage({ id: latest, alive: true });
}, 1000);

self.onmessage = ({ data }: MessageEvent<NetQuestion>): void => {
  latest = data.id;
  waiting++;
  if (downloading) self.postMessage({ id: latest, loading: true });
  queue = queue.then(async () => {
    try {
      if (data.id === latest) self.postMessage(await answer(data));
    } catch (error) {
      self.postMessage({
        id: data.id,
        problem: error instanceof Error ? error.message : String(error),
        offline: error instanceof Offline,
      });
    } finally {
      waiting--;
    }
  });
};
