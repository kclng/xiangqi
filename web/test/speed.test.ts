import { describe, expect, it } from 'vitest';
import {
  type Report,
  asText,
  positionsIn,
  quantile,
  summaries,
  timing,
} from '../src/speed/stats.js';
import { madeUpBytes, madeUpHalves } from '../src/speed/weights.js';

describe('the speed test', () => {
  it('makes up the same weights as Python', () => {
    // Also in training/tests/test_model.py.
    expect([...madeUpHalves(5)]).toEqual([9700, 9972, 41992, 42403, 9319]);
    expect([...madeUpBytes(5)]).toEqual([-34, -17, 0, 26, -58]);
  });

  it('says how long a position took, and nearly all of them', () => {
    const runs = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(quantile(runs, 0.95)).toBe(95);
    expect(quantile([7], 0.95)).toBe(7);
    // A clock that only shows whole milliseconds, and 10 runs of 1.6 ms.
    const coarse = [1, 2, 1, 2, 2, 1, 2, 1, 2, 2];
    expect(timing(2, coarse, 16)).toEqual({ batch: 2, runs: 10, mean: 0.8, p95: 1 });
  });

  const round = (mean: number) => ({
    name: '6x64',
    megabytes: 1,
    loadMs: 20.4,
    timings: [
      { batch: 1, runs: 200, mean, p95: 6 },
      { batch: 8, runs: 30, mean: 3, p95: 4.5 },
    ],
  });

  it('shows the mean of both rounds, for one position at a time', () => {
    const other = { ...round(9), name: '8x96' };
    expect(summaries([round(3), other, other, round(5)])).toEqual([
      { name: '6x64', megabytes: 1, ms: 4 },
      { name: '8x96', megabytes: 1, ms: 9 },
    ]);
  });

  it('counts the rules when it says how much a bot could look at', () => {
    // 4 ms for the network and 1 ms for the rules.
    expect(positionsIn(10, 4, 1000)).toBe(2000);
  });

  it('gives a text to send', () => {
    const report: Report = {
      device: 'a phone',
      runtime: { version: '1.2.3', ms: 300, megabytes: 4.06 },
      rules: 50_000,
      networks: [round(5)],
      long: { name: '6x64', rates: [200, 190.4] },
      problems: ['8x96: wrong answers'],
    };
    expect(asText(report).split('\n')).toEqual([
      'Xiangqi speed test',
      'a phone',
      'ONNX Runtime 1.2.3, ready after 300 ms, 4.1 MB downloaded',
      'rules and encoding 50000/s',
      'ms for each position: mean (95%, runs)',
      '6x64: x1 5.00 (6.00, 200), x8 3.00 (4.50, 30); load 20 ms',
      'long, 6x64: 200 190 /s',
      'PROBLEM 8x96: wrong answers',
    ]);
  });
});
