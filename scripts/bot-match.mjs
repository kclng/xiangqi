// Plays two of the app's bots against each other, exactly as the app would set them up.
//
//   npm run build -w @xiangqi/engine
//   node scripts/bot-match.mjs medium easy 100 1     (bot, bot, games, first seed)
//
// The bots alternate colors and start from the initial position. Game i uses seed
// `first + i`, so a match can be repeated exactly. The usual rules apply, no ply cap.
import { GameState } from '@xiangqi/engine';
import { think } from '../web/src/brain.ts';

const [a, b, games = '20', first = '1'] = process.argv.slice(2);
if (!a || !b) throw new Error('usage: bot-match.mjs <bot> <bot> [games] [first seed]');
const score = { wins: 0, losses: 0, draws: 0 };
for (let i = 0; i < Number(games); i++) {
  const aSide = i % 2 === 0 ? 'red' : 'black';
  let game = GameState.start();
  while (!game.isOver) {
    const bot = game.position.sideToMove === aSide ? a : b;
    game = game.applyMove(think(bot, game, Number(first) + i, () => false).move);
  }
  if (game.result === 'draw') score.draws++;
  else if (game.result === `${aSide}_win`) score.wins++;
  else score.losses++;
}
console.log(`${a} against ${b}, seeds ${first} to ${Number(first) + Number(games) - 1}:`, score);
