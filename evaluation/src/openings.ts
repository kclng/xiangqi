/** Positions to start matches from: random first moves, but only if neither side is much better. */

import {
  GameState,
  type Position,
  formatFen,
  mirrorPosition,
  parseFen,
  randomFor,
  randomMove,
  search,
} from '@xiangqi/engine';

export interface OpeningOptions {
  readonly count: number;
  /** Moves of both sides together. Even, so that Red is to move, as at the start. */
  readonly plies: number;
  readonly firstSeed: number;
  /** In hundredths of a soldier, by a search to `depth`. */
  readonly limit: number;
  readonly depth: number;
}

/**
 * All bots play almost the same games from the initial position. Random moves make the games
 * differ, and nobody owns them, unlike the openings of a book. Most of them lose a piece
 * somewhere, so most are refused. None is like one of `without`, also not mirrored.
 */
export function makeOpenings(options: OpeningOptions, without: readonly string[] = []): string[] {
  const { count, plies, firstSeed, limit, depth } = options;
  const taken = new Set(without.map((fen) => sameFromBothSides(parseFen(fen).position)));
  const found: string[] = [];
  for (let seed = firstSeed; found.length < count; seed++) {
    let game = GameState.start();
    while (game.moves.length < plies && !game.isOver) {
      game = game.applyMove(randomMove(game, randomFor(game, seed)));
    }
    if (game.isOver || game.inCheck) continue;
    // Without the moves before it: a match starts from the position alone.
    const fen = formatFen(game.position);
    const key = sameFromBothSides(game.position);
    if (taken.has(key)) continue;
    const start = GameState.start(parseFen(fen).position);
    if (Math.abs(search(start, { depth }).score) > limit) continue;
    taken.add(key);
    found.push(fen);
  }
  return found;
}

const sameFromBothSides = (position: Position): string =>
  [position, mirrorPosition(position)].map((p) => formatFen(p).split(' ')[0]!).sort()[0]!;
