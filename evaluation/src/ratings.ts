/** From the results of matches to ratings like Elo's, and how sure they are. */

export interface Match {
  readonly a: string;
  readonly b: string;
  /** What `a` got in the two games of each opening, by the number of the opening: 0 to 2. */
  readonly scores: Readonly<Record<number, number>>;
}

export interface Rating {
  readonly rating: number;
  /** With the same players and other openings, 95 of 100 times it would be between these. */
  readonly low: number;
  readonly high: number;
}

/** What a player should get for a game, at so many points more than the other one. */
export const expected = (lead: number): number => 1 / (1 + 10 ** (-lead / 400));

/** The other way round. Infinite for 0 and 1. */
export const lead = (score: number): number => 400 * Math.log10(score / (1 - score));

const PER_POINT = Math.LN10 / 400;

/**
 * The ratings that make the results most likely (Bradley and Terry; a draw is half a win).
 * Those in `fixed` stay as they are, and there has to be at least one that every other player is
 * connected with.
 *
 * Every match gets one drawn game more than were played. Otherwise somebody who won all games
 * would be infinitely strong. So after a clean score, a rating is not to be taken at its word.
 * `times` says how often to count each opening.
 */
export function fit(
  matches: readonly Match[],
  fixed: Readonly<Record<string, number>>,
  times: (opening: number) => number = () => 1,
): Record<string, number> {
  const free = [...new Set(matches.flatMap(({ a, b }) => [a, b]))].filter((p) => !(p in fixed));
  const results = matches.map(({ a, b, scores }) => {
    let [games, score] = [1, 0.5];
    for (const [opening, both] of Object.entries(scores)) {
      games += 2 * times(Number(opening));
      score += both * times(Number(opening));
    }
    return { a, b, games, score };
  });
  const ratings: Record<string, number> = { ...fixed };
  const start = Object.values(fixed)[0];
  if (start === undefined) throw new RangeError('a rating has to be fixed');
  for (const player of free) ratings[player] = start;
  // Newton's method. What it looks for has a single maximum.
  for (let round = 0; round < 200; round++) {
    const slope = free.map(() => 0);
    const curve = free.map(() => free.map(() => 0));
    for (const { a, b, games, score } of results) {
      const chance = expected(ratings[a]! - ratings[b]!);
      const [i, j] = [free.indexOf(a), free.indexOf(b)];
      const pull = (score - games * chance) * PER_POINT;
      const bend = games * chance * (1 - chance) * PER_POINT ** 2;
      for (const [k, sign] of [
        [i, 1],
        [j, -1],
      ] as const) {
        if (k < 0) continue;
        slope[k]! += sign * pull;
        curve[k]![k]! += bend;
      }
      if (i >= 0 && j >= 0) {
        curve[i]![j]! -= bend;
        curve[j]![i]! -= bend;
      }
    }
    const steps = solve(curve, slope);
    const largest = Math.max(0, ...steps.map(Math.abs));
    if (!Number.isFinite(largest)) throw new RangeError('not every player is connected');
    // Not too far at once, or it can jump over the maximum and never come back.
    const scale = Math.min(1, 200 / largest);
    free.forEach((player, k) => (ratings[player]! += scale * steps[k]!));
    if (largest < 1e-6) return ratings;
  }
  throw new Error('the ratings do not settle');
}

/** Gauss: x, so that matrix times x is the vector. */
function solve(matrix: readonly number[][], vector: readonly number[]): number[] {
  const rows = matrix.map((row, i) => [...row, vector[i]!]);
  const n = rows.length;
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(rows[k]![i]!) > Math.abs(rows[best]![i]!)) best = k;
    }
    [rows[i], rows[best]] = [rows[best]!, rows[i]!];
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const factor = rows[k]![i]! / rows[i]![i]!;
      for (let j = i; j <= n; j++) rows[k]![j]! -= factor * rows[i]![j]!;
    }
  }
  return rows.map((row, i) => row[n]! / row[i]!);
}

/**
 * Ratings with their margins, by the bootstrap: it draws as many openings as there were, some of
 * them more than once, and looks how much the ratings change. Whole openings and not single
 * games, since the two games of one depend on each other, and so do the same openings in
 * different matches.
 */
export function rate(
  matches: readonly Match[],
  fixed: Readonly<Record<string, number>>,
  rounds = 1000,
): Record<string, Rating> {
  const best = fit(matches, fixed);
  const openings = [...new Set(matches.flatMap(({ scores }) => Object.keys(scores).map(Number)))];
  const random = numbers(1);
  const drawn = Array.from({ length: rounds }, () => {
    const times = new Map<number, number>();
    for (let i = 0; i < openings.length; i++) {
      const opening = openings[Math.floor(random() * openings.length)]!;
      times.set(opening, (times.get(opening) ?? 0) + 1);
    }
    return fit(matches, fixed, (opening) => times.get(opening) ?? 0);
  });
  const rated = Object.keys(best).filter((player) => !(player in fixed));
  return Object.fromEntries(
    rated.map((player) => {
      const sorted = drawn.map((ratings) => ratings[player]!).sort((x, y) => x - y);
      const at = (share: number): number => sorted[Math.round(share * (rounds - 1))]!;
      return [player, { rating: best[player]!, low: at(0.025), high: at(0.975) }];
    }),
  );
}

/** Random numbers that are always the same (mulberry32, public domain). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}
