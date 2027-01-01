/**
 * What a rating is measured with never changes. If one of these fails, then either a change was a
 * mistake, or ratings from before say nothing any more: the benchmark needs a new number, or
 * `PROTOCOL` a new version. To change what is expected here is never right by itself.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fingerprint, isFinished, readMatches, readReplay } from '../src/benchmark.ts';
import { measure } from '../src/measure.ts';
import { replay } from '../src/replay.ts';

describe('the frozen benchmark', () => {
  it('is the one that all ratings name', () => {
    expect(isFinished()).toBe(true);
    expect(fingerprint()).toBe('41071f97722b');
  });

  it('has bots that play exactly as they did, also the strongest', async () => {
    const stored = readReplay();
    expect(await replay()).toEqual(stored);
    const { bots, matches } = readMatches();
    for (const { a, b, halfPoints } of matches.filter(({ b }) => bots[b]!.depth <= 3)) {
      expect(stored.games[`${a}, ${b}`]!.split(' ')[0]).toBe(halfPoints.slice(0, 2));
    }
    for (const [name, { depth }] of Object.entries(bots)) {
      const games = Object.keys(stored.games).some((pair) => pair.includes(name));
      expect(depth > 3 ? name in stored.moves : games).toBe(true);
    }
  }, 120_000);

  it('rates a network as it did: opponents, seeds, encoding and runtime', async () => {
    // Made up, and it plays badly. In Python: torch.manual_seed(5), n = Network(Shape(1, 8)).eval(),
    // torch.nn.init.normal_(n.policy.weight, std=2), and then halve(to_onnx(n)) from `xiangqi.export`.
    const network = fileURLToPath(new URL('small.onnx', import.meta.url));
    const { games, rating, low, high, matches } = await measure({ network }, 12);
    const scores = Object.fromEntries(matches.map(({ b, scores }) => [b, scores]));
    const rounded = [rating, low, high].map(Math.round);
    expect({ games, rounded, scores }).toMatchInlineSnapshot(`
      {
        "games": 74,
        "rounded": [
          -1071,
          -1165,
          -991,
        ],
        "scores": {
          "depth 1, 70% random": {
            "11": 0,
            "3": 0,
            "7": 0,
          },
          "depth 1, 80% random": {
            "10": 0,
            "2": 0.5,
            "6": 0,
          },
          "depth 1, 90% random": {
            "1": 0.5,
            "5": 1,
            "9": 0.5,
          },
          "random": {
            "0": 0.5,
            "4": 1,
            "8": 1.5,
          },
        },
      }
    `);
  });

  it('has a command that writes down all of this', () => {
    const folder = mkdtempSync(join(tmpdir(), 'rate-'));
    try {
      const network = join(folder, 'network.onnx');
      copyFileSync(new URL('small.onnx', import.meta.url), network);
      const script = fileURLToPath(new URL('../src/rate.ts', import.meta.url));
      execFileSync(process.execPath, [script, network, '4']);
      const strength = JSON.parse(readFileSync(join(folder, 'strength.json'), 'utf8')) as object;
      expect(strength).toMatchObject({
        fingerprint: fingerprint(),
        network: createHash('sha256').update(readFileSync(network)).digest('hex'),
        runtime: expect.stringMatching(/^onnxruntime-web \d/) as string,
        atTheEdge: false,
      });
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
