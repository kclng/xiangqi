// Imports the built engine package the way a consumer (the web app) will, and
// checks that it works. Run after `npm run build`.
import {
  GameState,
  INITIAL_FEN,
  formatFen,
  initialPosition,
  perft,
  readGameRecord,
  toGameRecord,
} from '@xiangqi/engine';

const fen = formatFen(initialPosition());
const nodes = perft(initialPosition(), 2);
const game = GameState.start();
const played = game.applyMove(game.legalMoves()[0]).resign('black');
const reloaded = readGameRecord(JSON.parse(JSON.stringify(toGameRecord(played, {}))));
const outcome = `${reloaded.result} ${reloaded.reason} ${reloaded.moves.length}`;
if (fen !== INITIAL_FEN || nodes !== 1920 || outcome !== 'red_win resignation 1') {
  console.error(`dist smoke test failed: fen=${fen} perft(2)=${nodes} record=${outcome}`);
  process.exit(1);
}
console.log('dist smoke test passed: @xiangqi/engine imports and runs');
