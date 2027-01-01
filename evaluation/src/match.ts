/** Two players, one opening, two games. */

import { type GameRecord, GameState, parseFen, toGameRecord } from '@xiangqi/engine';
import type { Choose } from './players.ts';

/** A draw after so many plies, which saves much time with weak players. */
export const PLY_CAP = 300;

export interface Pair {
  /** What the first player got as red and as black: 1, 0.5 or 0 each. */
  readonly scores: readonly [number, number];
  readonly games: readonly [GameRecord, GameRecord];
}

/**
 * Every opening is played twice with the sides swapped, so that it does not matter if one side
 * has the better position. `number` decides all chance in the two games.
 */
export async function playPair(
  a: Choose,
  b: Choose,
  opening: string,
  number: number,
  provenance: object = {},
): Promise<Pair> {
  const asRed = await play(a, b, opening, 4 * number, provenance);
  const asBlack = await play(b, a, opening, 4 * number + 2, provenance);
  return {
    scores: [score(asRed, 'red_win'), score(asBlack, 'black_win')],
    games: [asRed, asBlack],
  };
}

const score = ({ result }: GameRecord, win: GameRecord['result']): number =>
  result === 'draw' ? 0.5 : result === win ? 1 : 0;

/** Each side gets a seed of its own, or two equal bots would choose by the same numbers. */
export async function play(
  red: Choose,
  black: Choose,
  opening: string,
  seed: number,
  provenance: object,
): Promise<GameRecord> {
  let game = GameState.start(parseFen(opening).position, { plyCap: PLY_CAP });
  while (!game.isOver) {
    const isRed = game.position.sideToMove === 'red';
    game = game.applyMove(await (isRed ? red(game, seed) : black(game, seed + 1)));
  }
  return toGameRecord(game, { ...provenance });
}
