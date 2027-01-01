/** Measures how fast networks run, away from the page's own thread, as the bots do. */

import { GameState, INPUT_SIZE, PLANES, encode, policyIndex } from '@xiangqi/engine';
import * as ort from 'onnxruntime-web/wasm';
import runtimeUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import networks from './networks/networks.json';
import { type NetworkResult, timing } from './stats.js';
import { madeUpBytes, madeUpWeights } from './weights.js';

const graphs = import.meta.glob<string>('./networks/*.onnx', {
  query: '?url',
  import: 'default',
  eager: true,
});

/** `quick` is for the browser test, which only wants to know whether it works. */
export type Order =
  | { readonly kind: 'all'; readonly quick: boolean }
  | { readonly kind: 'long'; readonly name: string };

export type Message =
  | { readonly kind: 'doing'; readonly what: string }
  | { readonly kind: 'runtime'; readonly ms: number }
  | { readonly kind: 'rules'; readonly perSecond: number }
  | { readonly kind: 'network'; readonly result: NetworkResult }
  | { readonly kind: 'rate'; readonly perSecond: number }
  | { readonly kind: 'done' };

const BATCHES = [1, 8, 16];
/** For each measurement. The first runs are slower and do not count. */
const MEASURE_MS = 2000;
const QUICK_MS = 50;
const WARM_UP = 3;
const LONG_PARTS = 10;
const LONG_PART_MS = 30_000;
const LONG_BATCH = 8;

const send = (message: Message): void => self.postMessage(message);

// GitHub Pages cannot send the headers that more threads would need.
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(runtimeUrl, self.location.href).href };

/** Random games: for every position a move, the encoding, and the policy index of every move. */
function measureRules(ms: number): number {
  const planes = new Float32Array(INPUT_SIZE);
  const start = performance.now();
  let game = GameState.start();
  let count = 0;
  let random = 1;
  while (performance.now() - start < ms) {
    if (game.isOver) game = GameState.start();
    const moves = game.legalMoves();
    encode(game, planes);
    for (const move of moves) policyIndex(move, game.position.sideToMove);
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    game = game.applyMove(moves[(random >>> 16) % moves.length]!);
    count++;
  }
  return (count * 1000) / (performance.now() - start);
}

type Network = (typeof networks)[number];

async function load({ name, file, bits, weights }: Network): Promise<ort.InferenceSession> {
  const response = await fetch(new URL(graphs[`./networks/${file}`]!, self.location.href));
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const made = bits === 8 ? madeUpBytes(weights) : madeUpWeights(weights);
  return ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()), {
    executionProviders: ['wasm'],
    externalData: [{ path: 'weights', data: new Uint8Array(made.buffer) }],
  });
}

const input = (positions: number): { planes: ort.Tensor } => {
  const planes = new Float32Array(positions * INPUT_SIZE);
  for (let i = 0; i < positions; i++) encode(GameState.start(), planes, i * INPUT_SIZE);
  return { planes: new ort.Tensor('float32', planes, [positions, PLANES, 10, 9]) };
};

/** That the phone works out the same as PyTorch and ONNX Runtime did elsewhere. */
async function check(network: Network, session: ort.InferenceSession): Promise<void> {
  const { policy, value } = await session.run(input(1));
  const { name, answers, bits } = network;
  // In 8 bits, processors may round the last one differently.
  const tolerance = bits === 8 ? 5e-3 : 1e-4;
  const close = (found: unknown, expected: number) =>
    Math.abs(Number(found) - expected) < tolerance;
  const same =
    answers.value.every((expected, i) => close(value!.data[i], expected)) &&
    answers.policy.every((expected, i) => close(policy!.data[i * 900], expected));
  if (!same) throw new Error(`${name}: wrong answers`);
}

async function measure(network: Network, ms: number): Promise<void> {
  const { name, bits, weights } = network;
  send({ kind: 'doing', what: `network ${name}` });
  const start = performance.now();
  const session = await load(network);
  const loadMs = performance.now() - start;
  await check(network, session);
  const timings = [];
  for (const batch of BATCHES) {
    const feeds = input(batch);
    for (let i = 0; i < WARM_UP; i++) await session.run(feeds);
    const runs: number[] = [];
    const begin = performance.now();
    while (performance.now() - begin < ms) {
      const before = performance.now();
      await session.run(feeds);
      runs.push(performance.now() - before);
    }
    timings.push(timing(batch, runs));
  }
  await session.release();
  // As a download: what is not in 8 bits would be stored in 16.
  const megabytes = (weights * (bits === 8 ? 1 : 2)) / 1e6;
  send({ kind: 'network', result: { name, megabytes, loadMs, timings } });
}

/** The same network for five minutes: a phone that gets warm becomes slower. */
async function measureLong(name: string): Promise<void> {
  const session = await load(networks.find((network) => network.name === name)!);
  const feeds = input(LONG_BATCH);
  for (let part = 1; part <= LONG_PARTS; part++) {
    send({ kind: 'doing', what: `long test, part ${part} of ${LONG_PARTS}` });
    const start = performance.now();
    let count = 0;
    while (performance.now() - start < LONG_PART_MS) {
      await session.run(feeds);
      count += LONG_BATCH;
    }
    send({ kind: 'rate', perSecond: (count * 1000) / (performance.now() - start) });
  }
  await session.release();
}

async function carryOut(order: Order): Promise<void> {
  if (order.kind === 'long') {
    await measureLong(order.name);
  } else {
    const ms = order.quick ? QUICK_MS : MEASURE_MS;
    send({ kind: 'doing', what: 'the rules' });
    send({ kind: 'rules', perSecond: measureRules(ms) });
    send({ kind: 'doing', what: 'loading the runtime' });
    const start = performance.now();
    const first = await load(networks[0]!);
    send({ kind: 'runtime', ms: performance.now() - start });
    await first.release();
    for (const network of networks) await measure(network, ms);
  }
  send({ kind: 'done' });
}

self.onmessage = ({ data }: MessageEvent<Order>): void => {
  // Thrown outside the promise, so that the page gets an `error` event.
  carryOut(data).catch((error: unknown) =>
    setTimeout(() => {
      throw error;
    }),
  );
};
