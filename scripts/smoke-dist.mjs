// Imports the built engine package the way a consumer (the web app) will, and
// checks that it works. Run after `npm run build`.
import { formatFen, initialPosition, perft, INITIAL_FEN } from '@xiangqi/engine';

const fen = formatFen(initialPosition());
const nodes = perft(initialPosition(), 2);
if (fen !== INITIAL_FEN || nodes !== 1920) {
  console.error(`dist smoke test failed: fen=${fen} perft(2)=${nodes}`);
  process.exit(1);
}
console.log('dist smoke test passed: @xiangqi/engine imports and runs');
