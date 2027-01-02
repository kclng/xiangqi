/** Who can play: a search with any settings, or a network. */

import { readFileSync } from 'node:fs';
import {
  type GameState,
  INPUT_SIZE,
  type Move,
  encode,
  greedyMove,
  policyIndex,
  randomFor,
  randomMove,
  search,
} from '@xiangqi/engine';
import * as ort from 'onnxruntime-web/wasm';
import { networkMove } from '../../web/src/network.ts';

/** The bots of the app are four of these. All others are only for measuring and for data. */
export interface Settings {
  /** How many plies to look ahead. 2.25 is depth 3 for a quarter of the moves, and else 2. */
  readonly depth: number;
  /** As in the engine's `search`. */
  readonly temperature: number;
  /** How often to play any legal move instead, from 0 to 1. */
  readonly random: number;
  /** How often to play the greedy bot's move instead. */
  readonly greedy: number;
}

/**
 * `network` is the path of an ONNX file. It plays the move it likes most, without a search. With
 * a `temperature`, it plays as the network bot of the app: see `networkMove`.
 */
export interface NetworkPlayer {
  readonly network: string;
  readonly temperature?: number;
}
export type Player = Settings | NetworkPlayer;

/** The same game and seed always give the same move. */
export type Choose = (game: GameState, seed: number) => Move | Promise<Move>;

export const APP_BOTS = {
  'code-beginner': { depth: 2, temperature: 25, random: 0, greedy: 0.4 },
  'code-easy': { depth: 2, temperature: 25, random: 0, greedy: 0 },
  'code-medium': { depth: 3, temperature: 5, random: 0, greedy: 0 },
  'code-hard': { depth: 5, temperature: 5, random: 0, greedy: 0 },
  'code-veryhard': { depth: 7, temperature: 5, random: 0, greedy: 0 },
} as const satisfies Record<string, Settings>;

export function searcher(settings: Settings): Choose {
  const { depth, temperature, random: randomShare, greedy: greedyShare } = settings;
  const shares = [randomShare, greedyShare, randomShare + greedyShare];
  if (!(depth >= 1) || !shares.every((share) => share >= 0 && share <= 1)) {
    throw new RangeError(`settings that make no sense: ${JSON.stringify(settings)}`);
  }
  const whole = Math.floor(depth);
  return (game, seed) => {
    const random = randomFor(game, seed);
    // Takes a random number only if something depends on it, as the bots of the app do.
    if (randomShare + greedyShare > 0) {
      const chance = random();
      if (chance < randomShare) return randomMove(game, random);
      if (chance < randomShare + greedyShare) return greedyMove(game, random);
    }
    const deeper = depth > whole && random() < depth - whole;
    return search(game, { depth: deeper ? whole + 1 : whole, temperature, random }).move;
  };
}

export const RUNTIME = `onnxruntime-web ${ort.env.versions.web}`;

/** As the app will run it: the same runtime, with one thread. */
export async function network({ network: path, temperature }: NetworkPlayer): Promise<Choose> {
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(path)), {
    executionProviders: ['wasm'],
  });
  const planes = new Float32Array(INPUT_SIZE);
  return async (game, seed) => {
    const input = new ort.Tensor('float32', encode(game, planes), [1, 18, 10, 9]);
    const { policy } = await session.run({ planes: input });
    const numbers = policy!.data as Float32Array;
    return temperature === undefined
      ? favorite(game, numbers)
      : networkMove(game, numbers, temperature, randomFor(game, seed));
  };
}

/** The legal move with the highest number. Of equal ones the first. */
export function favorite(game: GameState, policy: ArrayLike<number>): Move {
  const side = game.position.sideToMove;
  const [first, ...others] = game.legalMoves();
  if (!first) throw new RangeError('no move to choose: the game is over');
  const likes = (move: Move): number => {
    const value = policy[policyIndex(move, side)];
    if (value === undefined || Number.isNaN(value)) throw new Error('the network gave no number');
    return value;
  };
  let [best, most] = [first, likes(first)];
  for (const move of others) {
    const value = likes(move);
    if (value > most) [best, most] = [move, value];
  }
  return best;
}

export const load = async (player: Player): Promise<Choose> =>
  'network' in player ? network(player) : searcher(player);
