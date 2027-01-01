import { describe, expect, it } from 'vitest';
import { type Report, asText, positionsIn, quantile, timing } from '../src/speed/stats.js';
import { madeUpBytes, madeUpWeights } from '../src/speed/weights.js';

describe('the speed test', () => {
  it('makes up the same weights as Python', () => {
    // Also in training/tests/test_model.py.
    const expected = [-0.026354447, -0.013072933, 0.000424203, 0.020488326, -0.044945636];
    madeUpWeights(5).forEach((weight, i) => expect(weight).toBeCloseTo(expected[i]!, 8));
    expect([...madeUpBytes(5)]).toEqual([-34, -17, 0, 26, -58]);
  });

  it('says how long half and nearly all of the runs took', () => {
    const runs = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(quantile(runs, 0.5)).toBe(50);
    expect(quantile(runs, 0.95)).toBe(95);
    expect(quantile([7], 0.95)).toBe(7);
    expect(timing(8, [80, 8, 16])).toEqual({ batch: 8, median: 2, p95: 10 });
  });

  const network = {
    name: '6x64',
    megabytes: 1,
    loadMs: 20.4,
    timings: [
      { batch: 1, median: 5, p95: 6 },
      { batch: 8, median: 4, p95: 4.5 },
    ],
  };

  it('counts the rules when it says how much a bot could look at', () => {
    // 4 ms with the best batch size, and 1 ms for the rules.
    expect(positionsIn(10, network, 1000)).toBe(2000);
  });

  it('gives a text to send', () => {
    const report: Report = {
      device: 'a phone',
      runtimeMs: 300,
      rules: 50_000,
      networks: [network],
      long: { name: '6x64', rates: [200, 190.4] },
    };
    expect(asText(report).split('\n')).toEqual([
      'Xiangqi speed test',
      'a phone',
      'runtime 300 ms, rules and encoding 50000/s',
      '6x64: load 20 ms; x1 5.00 (6.00) ms, x8 4.00 (4.50) ms',
      'long, 6x64: 200 190 /s',
    ]);
  });
});
