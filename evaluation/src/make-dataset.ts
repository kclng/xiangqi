/**
 * Plays the games of a dataset: `node evaluation/src/make-dataset.ts practice-1`, after
 * `npm run build`. They go to `data/practice-1.jsonl`, one on each line.
 *
 * The first time, it adds to the dataset's file in `evaluation/datasets/` what came out. After
 * that, it says whether the same came out again.
 */

import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { type Made, datasetFile, jobsOf, linesOf, readDataset, sha256 } from './datasets.ts';
import { playAll } from './parallel.ts';

const [name] = process.argv.slice(2);
if (!name) throw new Error('usage: make-dataset.ts <name of a file in evaluation/datasets>');
const { recipe, made: before } = readDataset(name);

const folder = new URL('../../data/', import.meta.url);
mkdirSync(folder, { recursive: true });
const path = new URL(`${name}.jsonl`, folder);
const jobs = jobsOf(name, recipe);
console.log(`${jobs.length} openings`);

// In order, although the games end in another one.
const waiting = new Map<number, string>();
let [written, moves] = [0, 0];
const file = openSync(path, 'w');
await playAll(jobs, (pair, index) => {
  moves += pair.games.reduce((sum, game) => sum + game.moves_iccs.length, 0);
  waiting.set(index, linesOf(pair, recipe, index));
  for (; waiting.has(written); written++) {
    writeSync(file, waiting.get(written)!);
    waiting.delete(written);
  }
});
closeSync(file);

const text = readFileSync(path, 'utf8');
const made: Made = {
  games: 2 * jobs.length,
  moves,
  bytes: Buffer.byteLength(text),
  sha256: sha256(text),
  firstTwo: sha256(text.split('\n').slice(0, 2).join('\n') + '\n'),
};
console.log(path.pathname, made);
if (!before) {
  writeFileSync(datasetFile(name), `${JSON.stringify({ recipe, made }, null, 2)}\n`);
} else if (before.sha256 !== made.sha256) {
  console.error(`Not the same as before: ${before.sha256}. Did the engine or the bots change?`);
  process.exitCode = 1;
}
