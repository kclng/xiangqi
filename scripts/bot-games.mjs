// Writes games of the app's bots, one game record (contract §6) on each line:
//
//   npm run build -w @xiangqi/engine
//   node scripts/bot-games.mjs medium medium 100 1 > data/games.jsonl   (bot, bot, games, first seed)
//
// For trying out the training, not for a network that we would publish: where its data comes
// from is still to be decided (spec §3.5). Every game begins with a few random moves, or they
// would all be alike. Those are not in the record, so that nobody learns them: it starts from
// the position after them. Game i uses seed `first + i`, and the same seed gives the same game.
import { GameState, toGameRecord } from '@xiangqi/engine';
import { think } from '../web/src/brain.ts';

const RANDOM_MOVES = 8;
const PLY_CAP = 300;

const [a, b, games = '20', first = '1'] = process.argv.slice(2);
if (!a || !b) throw new Error('usage: bot-games.mjs <bot> <bot> [games] [first seed]');
const never = () => false;
for (let seed = Number(first); seed < Number(first) + Number(games); seed++) {
  let opening = GameState.start();
  while (opening.moves.length < RANDOM_MOVES && !opening.isOver) {
    opening = opening.applyMove(think('random', opening, seed, never).move);
  }
  if (opening.isOver) continue;
  let game = GameState.start(opening.position, { plyCap: PLY_CAP });
  const aSide = seed % 2 === 0 ? 'red' : 'black';
  while (!game.isOver) {
    const bot = game.position.sideToMove === aSide ? a : b;
    game = game.applyMove(think(bot, game, seed, never).move);
  }
  const [red, black] = aSide === 'red' ? [a, b] : [b, a];
  const provenance = { source: 'scripts/bot-games.mjs', red, black, seed, license: 'MIT' };
  console.log(JSON.stringify(toGameRecord(game, provenance)));
}
