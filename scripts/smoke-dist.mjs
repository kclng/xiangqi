// Checks the build outputs. Run after `npm run build`.
//
// 1. Imports the built engine and chess packages the way a consumer (the web app) will,
// and checks that they work.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  GameState,
  INITIAL_FEN,
  formatFen,
  initialPosition,
  perft,
  readGameRecord,
  toGameRecord,
} from '@xiangqi/engine';
import * as chess from '@xiangqi/chess';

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

// A promotion, as that is where a chess move differs from a Xiangqi one.
const chessStart = chess.initialPosition();
const chessNodes = chess.perft(chessStart, 2);
const promoted = chess.playMove(
  chess.parseFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1').position,
  chess.parseUciMove('a7a8q'),
);
const chessFen = chess.formatFen(promoted);
// The shortest mate, through a record and back.
const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map(chess.parseUciMove);
const beforeMate = mate.slice(0, 3).reduce((g, m) => g.applyMove(m), chess.GameState.start());
const mated = beforeMate.applyMove(mate[3]);
const chessRecord = JSON.parse(JSON.stringify(chess.toGameRecord(mated, {})));
const chessGame = chess.readGameRecord(chessRecord);
const lastName = chess.moveName(beforeMate.position, mate[3]);
const chessOutcome = `${chessGame.result} ${chessGame.reason} ${lastName}`;
if (
  chess.formatFen(chessStart) !== chess.INITIAL_FEN ||
  chessNodes !== 400 ||
  chessFen !== 'Q3k3/8/8/8/8/8/8/4K3 b - - 0 1' ||
  chessOutcome !== 'black_win checkmate Qh4#'
) {
  console.error(
    `chess dist smoke test failed: perft(2)=${chessNodes} after a7a8q=${chessFen} game=${chessOutcome}`,
  );
  process.exit(1);
}
console.log('dist smoke test passed: @xiangqi/chess imports and runs');

// 2. The web build must ship the licenses of what it bundles (NOTICE.md). The page
// must load only its own files, by relative URL, since GitHub Pages serves it from
// /xiangqi/. This reads Vite's output, not any HTML: quoted attributes, no srcset.
const web = new URL('../web/dist/', import.meta.url);
const read = (name) => readFileSync(new URL(name, web), 'utf8');
const problems = [];

const sections = read('licenses.txt').split(/^## /m);
for (const name of ['react', 'react-dom', 'scheduler']) {
  const section = sections.find((text) => text.startsWith(`${name} - `));
  if (!section?.includes('Permission is hereby granted')) problems.push(`no license for ${name}`);
}

// Vite does not list what is in a worker. web/vite.config.ts stops the build for a package
// there that it does not know, and this is the text for the one that it does.
const { version } = JSON.parse(
  readFileSync(new URL('../node_modules/onnxruntime-web/package.json', import.meta.url), 'utf8'),
);
const texts = read('onnxruntime-licenses.txt');
if (!texts.startsWith(`ONNX Runtime ${version},`)) {
  problems.push(`onnxruntime-licenses.txt is not for version ${version}`);
}
// As it was when it was compared with the package that NOTICE.md names.
const checked = '69ce8957811a26105e51ac48e3b152e2371d377eb789e5fb219d788ba7844011';
if (createHash('sha256').update(texts).digest('hex') !== checked) {
  problems.push('onnxruntime-licenses.txt was changed: compare it with the package again');
}

const tags =
  `${read('index.html')}${read('speed.html')}`.match(/<(?:script|link|img)\b[^>]*>/g) ?? [];
const urls = tags.flatMap((tag) =>
  [...tag.matchAll(/\s(?:src|href)=(["'])(.*?)\1/g)].map((match) => match[2]),
);
for (const extension of ['.js', '.css', '.webmanifest']) {
  if (!urls.some((url) => url.endsWith(extension))) problems.push(`no ${extension} file loaded`);
}
const manifest = JSON.parse(read('manifest.webmanifest'));
urls.push(manifest.start_url, manifest.scope, ...manifest.icons.map((icon) => icon.src));
const site = 'https://example.org/xiangqi/';
for (const url of urls) {
  const { href } = new URL(url, site);
  if (/^(\w+:|\/)/.test(url) || !href.startsWith(site)) problems.push(`not a relative URL: ${url}`);
  else if (!existsSync(new URL(href.slice(site.length), web)))
    problems.push(`missing file: ${url}`);
}

if (problems.length > 0) {
  console.error(`web build check failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`web build check passed: licenses included, ${urls.length} URLs found`);
