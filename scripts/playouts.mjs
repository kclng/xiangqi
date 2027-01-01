// Random games, written out move by move, to compare with the Python rules (spec §3.1).
// `training/xiangqi/playouts.py` plays the same games and must write exactly the same lines.
// Change the two together. Needs `npm run build` first.
import { readFileSync } from 'node:fs';
import {
  GameState,
  INITIAL_FEN,
  formatFen,
  formatIccsMove,
  parseFen,
  parseIccsMove,
} from '@xiangqi/engine';

const PLY_CAP = 300;
const INITIAL_TIMES = 10;
const WIDTHS = [0, 0, 4, 2, 1];
const rounds = Number(process.argv[2] ?? 1);

const fixtures = (name) =>
  JSON.parse(readFileSync(new URL(`../shared/fixtures/${name}.json`, import.meta.url), 'utf8'))
    .cases;
const starts = new Set([
  ...fixtures('movegen').map(({ fen }) => fen),
  ...fixtures('game').map(({ initial_fen }) => initial_fen),
]);

const lines = [];
let number = 0;
for (const fen of starts) {
  const { position } = parseFen(fen, { mode: 'permissive' });
  const times = rounds * (fen === INITIAL_FEN ? INITIAL_TIMES : 1);
  for (const width of Array.from({ length: times }, () => WIDTHS).flat()) {
    number++;
    let state = number;
    let game = GameState.start(position, { plyCap: PLY_CAP });
    for (;;) {
      const moves = game.legalMoves().map(formatIccsMove).sort();
      const last = game.moves.at(-1);
      lines.push(
        [
          number,
          last ? formatIccsMove(last) : '-',
          formatFen(game.position),
          game.inCheck ? 'check' : '-',
          game.occurrences,
          game.result,
          game.reason ?? '-',
          moves.join(','),
        ].join(' '),
      );
      if (game.isOver) break;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const choices = width ? moves.slice(0, width) : moves;
      game = game.applyMove(parseIccsMove(choices[(state >>> 16) % choices.length]));
    }
  }
}
process.stdout.write(lines.join('\n') + '\n');
