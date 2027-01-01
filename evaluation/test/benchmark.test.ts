import { RULESET, parseFen, readGameRecord } from '@xiangqi/engine';
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ANCHOR,
  ANCHOR_RATING,
  readMatches,
  readOpenings,
  readRatings,
  unpack,
} from '../src/benchmark.ts';
import { jobsOf, linesOf, readDataset, sha256 } from '../src/datasets.ts';
import { PLY_CAP, playPair } from '../src/match.ts';
import { makeOpenings } from '../src/openings.ts';
import { playAll } from '../src/parallel.ts';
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

  it('has results that come out again', async () => {
    // Of the quick ones, two openings each. If this fails, the engine plays differently now, and
    // no rating from before says anything: the benchmark needs a new number.
    for (const { a, b, halfPoints } of matches.filter(({ b }) => bots[b]!.depth <= 3)) {
      for (const number of [0, 1]) {
        const [x, y] = [searcher(bots[a]!), searcher(bots[b]!)];
        const { scores } = await playPair(x, y, openings[number]!, number);
        expect(`${a}, ${b}: ${2 * (scores[0] + scores[1])}`).toBe(
          `${a}, ${b}: ${halfPoints[number]}`,
        );
      }
    }
  }, 120_000);

  it('has the ratings that follow from the results', () => {
    expect([ruleset, plyCap]).toEqual([RULESET, PLY_CAP]);
    const rated = rate(matches.map(unpack), { [ANCHOR]: ANCHOR_RATING });
    expect(Object.keys(ratings)).toEqual(Object.keys(bots));
    for (const [bot, { rating, low, high }] of Object.entries(ratings)) {
      const again = rated[bot] ?? { rating: 1000, low: 1000, high: 1000 };
      expect([rating, low, high]).toEqual([again.rating, again.low, again.high].map(Math.round));
    }
  }, 60_000);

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
  }, 30_000);

  it('stop if one of them fails', async () => {
    const jobs = [{ a: { network: 'nothing.onnx' }, b: bots['depth 1']!, opening: '', number: 0 }];
    await expect(playAll(jobs)).rejects.toThrow('nothing.onnx');
  });
});

describe('the datasets', () => {
  const names = readdirSync(new URL('../datasets/', import.meta.url)).map((file) =>
    file.replace('.json', ''),
  );

  it.each(names)(
    '%s comes out again, as far as its first two games say',
    async (name) => {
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
    },
    30_000,
  );
});
