/** Measures how fast networks run, away from the page's own thread, as the bots do. */

import {
  GameState,
  INPUT_SIZE,
  PLANES,
  encode,
  parseFen,
  parseIccsMove,
  policyIndex,
} from '@xiangqi/engine';
import * as ort from 'onnxruntime-web/wasm';
import runtimeUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import networks from './networks/networks.json';
import { type NetworkResult, type Runtime, timing } from './stats.js';
import { madeUpBytes, madeUpHalves } from './weights.js';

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
  | { readonly kind: 'runtime'; readonly runtime: Runtime }
  | { readonly kind: 'rules'; readonly perSecond: number }
  | { readonly kind: 'network'; readonly result: NetworkResult }
  | { readonly kind: 'rate'; readonly perSecond: number }
  | { readonly kind: 'problem'; readonly what: string }
  | { readonly kind: 'done' };

const BATCHES = [1, 8, 16];
/** For each measurement, which has at least so many runs. */
const FULL = { ms: 1000, runs: 5 };
const QUICK = { ms: 50, runs: 1 };
type Effort = typeof FULL;
/** The first runs are slower and do not count. */
const WARM_UP = 5;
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
  const made = bits === 8 ? madeUpBytes(weights) : madeUpHalves(weights);
  return ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()), {
    executionProviders: ['wasm'],
    externalData: [{ path: 'weights', data: new Uint8Array(made.buffer) }],
  });
}

/**
 * The initial position, and two from a perpetual check, where every plane for the whole board is
 * set in one or the other. The same ones are in `training/xiangqi/speed_networks.py`.
 */
function examples(): GameState[] {
  const found = [GameState.start()];
  let game = GameState.start(parseFen('4k4/9/9/9/5R3/9/9/9/9/3K5 w - - 0 1').position);
  ['f5e5', 'e9f9', 'e5f5', 'f9e9', 'f5e5'].forEach((move, i) => {
    game = game.applyMove(parseIccsMove(move));
    if (i >= 3) found.push(game);
  });
  return found;
}

const input = (positions: number): { planes: ort.Tensor } => {
  const planes = new Float32Array(positions * INPUT_SIZE);
  const games = examples();
  for (let i = 0; i < positions; i++) encode(games[i % games.length]!, planes, i * INPUT_SIZE);
  return { planes: new ort.Tensor('float32', planes, [positions, PLANES, 10, 9]) };
};

/** Whether this device works out the same as ONNX Runtime did in Python. */
async function isRight({ answers, bits }: Network, session: ort.InferenceSession) {
  const { policy, value } = await session.run(input(answers.length));
  // In 8 bits, processors may round the last one differently.
  const tolerance = bits === 8 ? 5e-3 : 1e-4;
  const close = (found: unknown, expected: number) =>
    Math.abs(Number(found) - expected) < tolerance;
  return answers.every(
    (answer, n) =>
      answer.value.every((expected, i) => close(value!.data[n * 3 + i], expected)) &&
      answer.policy.every((expected, i) => close(policy!.data[n * 8100 + i * 900], expected)),
  );
}

async function measure(network: Network, effort: Effort): Promise<void> {
  const { name, bits, weights } = network;
  const start = performance.now();
  const session = await load(network);
  const loadMs = performance.now() - start;
  if (!(await isRight(network, session))) {
    send({ kind: 'problem', what: `${name}: wrong answers` });
  }
  const timings = [];
  for (const batch of BATCHES) {
    const feeds = input(batch);
    for (let i = 0; i < WARM_UP; i++) await session.run(feeds);
    const runs: number[] = [];
    const begin = performance.now();
    let now = begin;
    while (now - begin < effort.ms || runs.length < effort.runs) {
      await session.run(feeds);
      const end = performance.now();
      runs.push(end - now);
      now = end;
    }
    timings.push(timing(batch, runs, now - begin));
  }
  await session.release();
  send({
    kind: 'network',
    result: { name, megabytes: (weights * bits) / 8 / 1e6, loadMs, timings },
  });
}

/** Loads a small network, and the runtime with it. */
async function startRuntime(): Promise<void> {
  const start = performance.now();
  const session = await load(networks[0]!);
  const ms = performance.now() - start;
  await session.release();
  const loaded = performance
    .getEntriesByType('resource')
    .find(({ name }) => name.endsWith('.wasm')) as PerformanceResourceTiming | undefined;
  const megabytes = (loaded?.transferSize ?? 0) / 1e6;
  send({ kind: 'runtime', runtime: { version: ort.env.versions.web ?? '?', ms, megabytes } });
}

/** The same network for five minutes: a phone that gets warm becomes slower. */
async function measureLong(name: string): Promise<void> {
  const network = networks.find((each) => each.name === name)!;
  const session = await load(network);
  if (!(await isRight(network, session))) {
    send({ kind: 'problem', what: `${name}: wrong answers` });
  }
  const feeds = input(LONG_BATCH);
  for (let i = 0; i < WARM_UP; i++) await session.run(feeds);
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
    send({ kind: 'doing', what: 'loading the runtime' });
    await startRuntime();
    await measureLong(order.name);
  } else {
    const effort = order.quick ? QUICK : FULL;
    send({ kind: 'doing', what: 'the rules' });
    send({ kind: 'rules', perSecond: measureRules(effort.ms) });
    send({ kind: 'doing', what: 'loading the runtime' });
    await startRuntime();
    // Once more in the opposite order: a device that gets slower does not favor the first ones,
    // and the difference between the rounds shows it.
    const rounds = order.quick ? [networks] : [networks, [...networks].reverse()];
    for (const [i, round] of rounds.entries()) {
      for (const network of round) {
        const { name } = network;
        send({ kind: 'doing', what: `network ${name}, round ${i + 1} of ${rounds.length}` });
        // The others can still be measured.
        await measure(network, effort).catch((error: unknown) =>
          send({ kind: 'problem', what: `${name}: ${String(error)}` }),
        );
      }
    }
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
