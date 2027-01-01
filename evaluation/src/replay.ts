/**
 * How the bots of the benchmark play, in a form that is quick to check. Results alone would not
 * do: a bot can play differently and still win the same games. And whole games of the strongest
 * bots take minutes.
 */

import { GameState, formatIccsMove, parseFen, parseIccsMove } from '@xiangqi/engine';
import { readMatches, readOpenings, store } from './benchmark.ts';
import { sha256 } from './datasets.ts';
import { type Job, playAll } from './parallel.ts';
import { searcher } from './players.ts';

export interface Replay {
  /** For every match of two quick bots: its first two results, and a hash of all their moves. */
  readonly games: Readonly<Record<string, string>>;
  /** For every slower bot: the moves it chooses in some positions from games of quick ones. */
  readonly moves: Readonly<Record<string, string>>;
}

const QUICK = 3;
/** The match whose games have the positions, and how many moves apart those are. */
const FROM = ['depth 2.5', 'code-medium'] as const;
const APART = 9;
const POSITIONS = 12;

export async function replay(): Promise<Replay> {
  const { bots, matches } = readMatches();
  const { openings } = readOpenings();
  const quick = matches.filter(({ b }) => bots[b]!.depth <= QUICK);
  const job = (a: string, b: string, number: number): Job => ({
    a: bots[a]!,
    b: bots[b]!,
    opening: openings[number]!,
    number,
  });

  const games: Record<string, string> = {};
  const pairs = await playAll(quick.flatMap(({ a, b }) => [job(a, b, 0), job(a, b, 1)]));
  for (const [i, { a, b }] of quick.entries()) {
    const both = pairs.slice(2 * i, 2 * i + 2);
    const played = both.flatMap((each) => each.games.map((game) => game.moves_iccs.join(' ')));
    const results = store(both.map(({ scores: [red, black] }) => red + black));
    games[`${a}, ${b}`] = `${results} ${sha256(played.join('\n')).slice(0, 12)}`;
  }

  const positions: GameState[] = [];
  for (const { games: played } of await playAll([job(...FROM, 2), job(...FROM, 3)])) {
    let game = GameState.start(parseFen(played[0].initial_fen).position);
    for (const [i, move] of played[0].moves_iccs.slice(0, (APART * POSITIONS) / 2).entries()) {
      if (i % APART === 0) positions.push(game);
      game = game.applyMove(parseIccsMove(move));
    }
  }
  const moves: Record<string, string> = {};
  for (const [name, settings] of Object.entries(bots).filter(([, { depth }]) => depth > QUICK)) {
    const choose = searcher(settings);
    const chosen = [];
    for (const [seed, game] of positions.entries()) {
      chosen.push(formatIccsMove(await choose(game, seed)));
    }
    moves[name] = chosen.join(' ');
  }
  return { games, moves };
}
