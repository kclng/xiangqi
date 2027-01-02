/**
 * The teacher's score of every legal move, in every position of a dataset's games:
 * `node evaluation/src/label.ts data/practice-1.jsonl data/practice-1-scores.jsonl [games]`.
 * With `--only code-medium`, only the positions in which that player is to move get scores, and the
 * others an empty `{}`: those that `xiangqi.dataset --learn-from code-medium` leaves out anyway.
 *
 * A move's score is what a search two plies deep gives the position after it, for the side that
 * played it, in hundredths of a soldier. That is about what code-medium, three plies deep, knows of
 * the move before it chooses. A move that ends the game scores its result. Forced wins and losses
 * are ±2,000, less one for every ply until then, so that a quicker win is still better.
 *
 * One line for each game, in the same order: for each position, the moves in ICCS with their
 * scores. `xiangqi.dataset --teacher` turns them into chances to learn.
 */

import { closeSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  GameState,
  WIN_SCORE,
  formatIccsMove,
  isForced,
  parseFen,
  parseIccsMove,
  search,
} from '@xiangqi/engine';

export const DEPTH = 2;
export const FORCED_SCORE = 2000;

interface Line {
  readonly initial_fen: string;
  readonly moves_iccs: readonly string[];
  readonly ply_cap: number | null;
  readonly provenance?: { readonly red?: string; readonly black?: string };
}

/** For the side that played the move. */
export function scoreOf(after: GameState): number {
  if (after.isOver) {
    if (after.result === 'draw') return 0;
    // The side to move now has lost, or the game would not be over with a winner.
    const winner = after.result === 'red_win' ? 'red' : 'black';
    return winner === after.position.sideToMove ? -FORCED_SCORE : FORCED_SCORE;
  }
  const { score } = search(after, { depth: DEPTH });
  const ours = -score;
  if (!isForced(ours)) return Math.max(-FORCED_SCORE + 100, Math.min(FORCED_SCORE - 100, ours));
  const plies = WIN_SCORE - Math.abs(ours) + 1;
  return Math.sign(ours) * (FORCED_SCORE - plies);
}

/**
 * For each position of the game in which a move was played. With `only`, the positions in which
 * another player is to move get no scores.
 */
export function labelGame(line: Line, only?: string): Record<string, number>[] {
  if (only !== undefined && line.provenance?.red !== only && line.provenance?.black !== only)
    throw new Error(`${only} does not play in this game`);
  let game = GameState.start(parseFen(line.initial_fen).position, { plyCap: line.ply_cap });
  const positions: Record<string, number>[] = [];
  for (const text of line.moves_iccs) {
    const scores: Record<string, number> = {};
    const player = line.provenance?.[game.position.sideToMove];
    if (only === undefined || player === only)
      for (const move of game.legalMoves())
        scores[formatIccsMove(move)] = scoreOf(game.applyMove(move));
    positions.push(scores);
    game = game.applyMove(parseIccsMove(text));
  }
  return positions;
}

if (isMainThread) {
  const options = process.argv.slice(2);
  const at = options.indexOf('--only');
  const only = at >= 0 ? options.splice(at, 2)[1] : undefined;
  const [from, to, count] = options;
  if (!from || !to || (at >= 0 && !only))
    throw new Error('usage: label.ts <games.jsonl> <scores.jsonl> [games] [--only <player>]');
  const lines = readFileSync(from, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0);
  const games = count ? lines.slice(0, Number(count)) : lines;
  const start = performance.now();
  const results = new Array<string>(games.length);
  let [next, written, positions] = [0, 0, 0];
  const unfinished = `${to}.${process.pid}.unfinished`;
  const file = openSync(unfinished, 'w');
  const one = async (): Promise<void> => {
    const worker = new Worker(new URL(import.meta.url), { workerData: only ?? null });
    try {
      while (next < games.length) {
        const index = next++;
        const answer = await new Promise<string>((resolve, reject) => {
          worker.once('message', (text: string) => {
            worker.off('error', reject);
            resolve(text);
          });
          worker.once('error', reject);
          worker.postMessage(games[index]);
        });
        results[index] = answer;
        positions += JSON.parse(games[index]!).moves_iccs.length;
        for (; written < games.length && results[written] !== undefined; written++) {
          writeSync(file, `${results[written]}\n`);
          results[written] = '';
        }
        if (index % 50 === 0) {
          const seconds = (performance.now() - start) / 1000;
          console.log(`${written} games, ${positions} positions, ${seconds.toFixed(0)} s`);
        }
      }
    } finally {
      await worker.terminate();
    }
  };
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), games.length) }, one));
  closeSync(file);
  renameSync(unfinished, to);
  const seconds = (performance.now() - start) / 1000;
  console.log(`${games.length} games, ${positions} positions in ${seconds.toFixed(1)} s: ${to}`);
} else {
  const only = (workerData as string | null) ?? undefined;
  parentPort!.on('message', (text: string) => {
    parentPort!.postMessage(JSON.stringify(labelGame(JSON.parse(text) as Line, only)));
  });
}
