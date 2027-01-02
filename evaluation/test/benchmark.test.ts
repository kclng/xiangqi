import app from '../app-ratings.json' with { type: 'json' };
import manifest from '../../models/manifest.json' with { type: 'json' };
import { BOTS } from '../../web/src/bots.js';
import { NETWORK_BOTS } from '../../web/src/network.js';
import { think } from '../../web/src/brain.js';
import { GameState, RULESET, formatIccsMove, parseFen, readGameRecord } from '@xiangqi/engine';
import { readdirSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import {
  ANCHOR,
  ANCHOR_RATING,
  fingerprint,
  readMatches,
  readOpenings,
  readRatings,
  pack,
  unpack,
  unpackScores,
} from '../src/benchmark.ts';
import { jobsOf, linesOf, readDataset, sha256 } from '../src/datasets.ts';
import { PLY_CAP, playPair } from '../src/match.ts';
import { makeOpenings } from '../src/openings.ts';
import { answer, playAll } from '../src/parallel.ts';
import { APP_BOTS, searcher } from '../src/players.ts';
import { rate } from '../src/ratings.ts';

const { made, openings } = readOpenings();
const { bots, matches, ruleset, plyCap } = readMatches();
const ratings = readRatings();

describe('the benchmark', () => {
  it('has openings that can be made again', () => {
    expect(openings).toHaveLength(made.count);
    expect(makeOpenings({ ...made, count: 8 })).toEqual(openings.slice(0, 8));
    for (const opening of openings) expect(parseFen(opening).normalizations).toEqual([]);
  });

  it('never has one opening twice, and can leave some out', () => {
    expect(new Set(openings).size).toBe(openings.length);
    const without = openings.slice(1, 3);
    const others = makeOpenings({ ...made, count: 4 }, without);
    expect(others).toEqual([openings[0], ...openings.slice(3, 6)]);
  });

  it('has the ratings that follow from the results', () => {
    expect([ruleset, plyCap]).toEqual([RULESET, PLY_CAP]);
    const rated = rate(matches.map(unpack), { [ANCHOR]: ANCHOR_RATING });
    expect(Object.keys(ratings)).toEqual(Object.keys(bots));
    for (const [bot, { rating, low, high }] of Object.entries(ratings)) {
      const again = rated[bot] ?? { rating: 100, low: 100, high: 100 };
      expect([rating, low, high]).toEqual([again.rating, again.low, again.high].map(Math.round));
    }
  });

  it('has the bots of the app, as they are', () => {
    for (const [name, settings] of Object.entries(APP_BOTS)) {
      if (name in bots) expect(bots[name]).toEqual(settings);
    }
  });
});

describe('many games at once', () => {
  it('are the same as one after the other, and in the same order', async () => {
    const [a, b] = [bots['depth 1']!, bots['code-beginner']!];
    const jobs = openings.slice(0, 5).map((opening, number) => ({ a, b, opening, number }));
    const order: number[] = [];
    const pairs = await playAll(jobs, (_, index) => order.push(index), 2);
    expect(order.sort()).toEqual([0, 1, 2, 3, 4]);
    for (const [i, { opening, number }] of jobs.entries()) {
      expect(pairs[i]).toEqual(await playPair(searcher(a), searcher(b), opening, number));
    }
  });

  it('stop if one of them fails', async () => {
    const jobs = [{ a: { network: 'nothing.onnx' }, b: bots['depth 1']!, opening: '', number: 0 }];
    await expect(playAll(jobs)).rejects.toThrow('nothing.onnx');
  });

  it('need at least one worker', async () => {
    for (const workers of [0, NaN]) {
      await expect(playAll([], undefined, workers)).rejects.toThrow(RangeError);
    }
  });

  it('do not wait for a worker that stops without a word', async () => {
    const worker = new Worker('setTimeout(() => process.exit(3), 50)', { eval: true });
    const job = { a: bots['random']!, b: bots['random']!, opening: '', number: 0 };
    await expect(answer(worker, job)).rejects.toThrow('code 3');
  });
});

describe('the ratings in the app', () => {
  const measured = { ...ratings, ...app.bots } as Record<string, { rating: number }>;

  it('are the measured ones', () => {
    expect(app.fingerprint).toBe(fingerprint());
    for (const { name, rating } of Object.values(BOTS)) {
      const other = name === 'Random' ? 'random' : name;
      expect({ name, rating }).toEqual({ name, rating: measured[other]?.rating });
    }
  });

  it('follow from the results of the games', () => {
    for (const { halfPoints, rating, low, high } of Object.values(app.bots)) {
      const played = Object.entries(halfPoints).map(([b, digits]) => {
        const scores = unpackScores(digits);
        expect(pack(digits.length, scores)).toBe(digits);
        return { a: 'it', b, scores };
      });
      const fixed = Object.fromEntries(played.map(({ b }) => [b, ratings[b]!.rating]));
      const again = rate(played, fixed)['it']!;
      expect([rating, low, high]).toEqual([again.rating, again.low, again.high].map(Math.round));
    }
  });

  it('are of the bots as they are in the app', async () => {
    expect(app.bots['code-veryhard'].settings).toEqual(APP_BOTS['code-veryhard']);
    // The network of the manifest, with the chance of the app.
    const [first] = manifest.networks.filter(({ id }) => id === 'net-first');
    expect(app.bots['net-first'].settings).toEqual({
      network: `models/${first!.file}`,
      ...NETWORK_BOTS['net-first'],
    });
    // With a seed, it takes another one of moves that are as good. So compare all it can choose.
    const greedy = searcher(app.bots.Greedy.settings);
    for (const opening of openings.slice(0, 5)) {
      const game = GameState.start(parseFen(opening).position);
      const [here, there] = [new Set<string>(), new Set<string>()];
      for (let seed = 0; seed < 400; seed++) {
        here.add(formatIccsMove(await greedy(game, seed)));
        there.add(formatIccsMove(think('greedy', game, seed, () => false).move));
      }
      expect([...here].sort()).toEqual([...there].sort());
    }
  });
});

describe('the datasets', () => {
  const names = readdirSync(new URL('../datasets/', import.meta.url)).map((file) =>
    file.replace('.json', ''),
  );

  it('need the benchmark whose bots they name', () => {
    const { recipe } = readDataset(names[0]!);
    const other = { ...recipe, benchmark: 'benchmark-2' };
    expect(() => jobsOf('any', other, 1)).toThrow('needs the bots of benchmark-2');
  });

  it.each(names)('%s comes out again, as far as its first two games say', async (name) => {
    const { recipe, made } = readDataset(name);
    const [job] = jobsOf(name, recipe, 1);
    const pair = await playPair(
      searcher(job!.a as never),
      searcher(job!.b as never),
      job!.opening,
      job!.number,
      job!.provenance,
    );
    const lines = linesOf(pair, recipe, 0);
    expect(sha256(lines)).toBe(made?.firstTwo);
    for (const line of lines.trim().split('\n'))
      expect(() => readGameRecord(JSON.parse(line))).not.toThrow();
  });
});
