import { describe, expect, it } from 'vitest';
import { type Match, expected, fit, lead, rate } from '../src/ratings.ts';
import { PLAYER, strengthOf } from '../src/strength.ts';

/** `scores` of a player who gets exactly this share, spread evenly over the openings. */
const even = (share: number, openings: number): Record<number, number> =>
  Object.fromEntries(
    Array.from({ length: openings }, (_, i) => [
      i,
      (Math.round(2 * share * 2 * (i + 1)) - Math.round(2 * share * 2 * i)) / 2,
    ]),
  );

describe('ratings', () => {
  it('has the usual scale', () => {
    expect(expected(0)).toBe(0.5);
    expect(expected(200)).toBeCloseTo(0.76, 2);
    expect(expected(400)).toBeCloseTo(10 / 11, 9);
    expect(lead(expected(123))).toBeCloseTo(123, 9);
  });

  it('finds the ratings that the results came from', () => {
    const real: Record<string, number> = { a: 1000, b: 850, c: 700, d: 400 };
    const pairs = [
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c'],
      ['c', 'd'],
    ] as const;
    const matches = pairs.map(([a, b]) => ({
      a,
      b,
      scores: even(expected(real[a]! - real[b]!), 5000),
    }));
    const found = fit(matches, { a: 1000 });
    for (const player of Object.keys(real)) {
      expect(Math.abs(found[player]! - real[player]!)).toBeLessThan(2);
    }
  });

  it('gives a player who won everything a number, and not infinity', () => {
    const matches = [{ a: 'x', b: 'y', scores: even(1, 50) }];
    const { x } = fit(matches, { y: 0 });
    // 100.5 points of 101 games.
    expect(x).toBeCloseTo(lead(100.5 / 101), 6);
  });

  it('refuses players that nothing connects with the one that is fixed', () => {
    const matches = [
      { a: 'x', b: 'y', scores: { 0: 1 } },
      { a: 'p', b: 'q', scores: { 0: 1 } },
    ];
    expect(() => fit(matches, { y: 0 })).toThrow('connected');
    expect(() => fit(matches, {})).toThrow('fixed');
  });

  const margin = (scores: Match['scores']): number => {
    const { low, high } = rate([{ a: 'x', b: 'y', scores }], { y: 0 })['x']!;
    return (high - low) / 2;
  };

  it('is about 35 points unsure after 400 games', () => {
    // Every opening gives 0, 0.5, 1, 1.5 or 2, as two independent games without draws would.
    const scores = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [i, [0, 1, 1, 2][i % 4]!]),
    );
    expect(margin(scores)).toBeGreaterThan(30);
    expect(margin(scores)).toBeLessThan(40);
  });

  it('knows that the two games of an opening belong together', () => {
    // Half of all games won in both, but in one of them every opening goes to one player.
    const openings = Array.from({ length: 200 }, (_, i) => i);
    const swept = Object.fromEntries(openings.map((i) => [i, 2 * (i % 2)]));
    const shared = Object.fromEntries(openings.map((i) => [i, 1]));
    expect(margin(shared)).toBe(0);
    expect(margin(swept)).toBeGreaterThan(40);
  });
});

describe('the strength of a player', () => {
  const ratings = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`bot ${i}`, 100 * i]));
  const playing =
    (rating: number, asked: string[] = []) =>
    (bot: string, openings: readonly number[]): Promise<number[]> => {
      asked.push(bot);
      const scores = Object.values(even(expected(rating - ratings[bot]!), openings.length));
      return Promise.resolve(scores);
    };

  it.each([130, 655, 1210, 1840])('comes out right at %i, against bots nearby', async (real) => {
    const { rating, matches, atTheEdge } = await strengthOf(playing(real), ratings, 200);
    expect(Math.abs(rating - real)).toBeLessThan(25);
    expect(atTheEdge).toBe(false);
    expect(matches).toHaveLength(4);
    for (const { a, b } of matches) {
      expect(a).toBe(PLAYER);
      expect(Math.abs(ratings[b]! - real)).toBeLessThan(400);
    }
    // Every opening once.
    const openings = matches.flatMap(({ scores }) => Object.keys(scores).map(Number));
    expect(openings.sort((x, y) => x - y)).toEqual(Array.from({ length: 200 }, (_, i) => i));
  });

  it('says so if the player is off the scale', async () => {
    const all = (score: number) => (_: string, openings: readonly number[]) =>
      Promise.resolve(openings.map(() => score));
    for (const [score, bot] of [
      [0, 'bot 0'],
      [2, 'bot 19'],
    ] as const) {
      const { matches, atTheEdge } = await strengthOf(all(score), ratings, 40);
      expect(atTheEdge).toBe(true);
      expect(matches.map(({ b }) => b)).toContain(bot);
    }
  });
});
