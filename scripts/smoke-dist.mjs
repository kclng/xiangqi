// Checks both build outputs. Run after `npm run build`.
//
// 1. Imports the built engine package the way a consumer (the web app) will, and
// checks that it works.
import { readFileSync } from 'node:fs';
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

// 2. The web build must ship the licenses of what it bundles (NOTICE.md), and
// use relative URLs, since GitHub Pages serves it from /xiangqi/.
const web = new URL('../web/dist/', import.meta.url);
const licenses = readFileSync(new URL('licenses.md', web), 'utf8');
const missing = ['react', 'react-dom', 'scheduler'].filter((n) => !licenses.includes(`## ${n} - `));
const html = readFileSync(new URL('index.html', web), 'utf8');
const urls = [...html.matchAll(/(?:src|href)="([^"]*)"/g)].map((match) => match[1]);
const assets = urls.filter((url) => url.startsWith('./assets/'));
const absolute = urls.filter((url) => !url.startsWith('./') && !url.startsWith('data:'));
if (missing.length > 0 || absolute.length > 0 || assets.length < 2) {
  console.error(
    `web build check failed: missing licenses [${missing}], URLs not relative [${absolute}], ` +
      `${assets.length} assets`,
  );
  process.exit(1);
}
console.log('web build check passed: licenses included, URLs relative');
