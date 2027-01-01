/** What the speed test says about its measurements. */

export interface Timing {
  /** How many positions the network got at once. */
  readonly batch: number;
  /** How often it was measured. */
  readonly runs: number;
  /**
   * Milliseconds for one position, over all runs together. Not the median: Safari's clock only
   * shows whole milliseconds, which is too coarse for a single run.
   */
  readonly mean: number;
  /** 95 of 100 runs were at most this slow. As coarse as the clock. */
  readonly p95: number;
}

/** One round of one network. */
export interface NetworkResult {
  readonly name: string;
  readonly megabytes: number;
  readonly loadMs: number;
  readonly timings: readonly Timing[];
}

export interface Runtime {
  readonly version: string;
  readonly ms: number;
  /** What came over the network: 0 from the cache, or if the browser does not say. */
  readonly megabytes: number;
}

export interface Report {
  readonly device: string;
  readonly runtime: Runtime | null;
  /** Positions a second, for the rules and the encoding alone. */
  readonly rules: number;
  /** In the order of measuring, with every network once in each round. */
  readonly networks: readonly NetworkResult[];
  /** Positions a second in each part of the long test. */
  readonly long: { readonly name: string; readonly rates: readonly number[] } | null;
  readonly problems: readonly string[];
}

/** The value that `share` of the others are at most as large as. */
export function quantile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]!;
}

/** `total` is the time of all runs together, which is more exact than the sum of `runs`. */
export const timing = (batch: number, runs: readonly number[], total: number): Timing => ({
  batch,
  runs: runs.length,
  mean: total / runs.length / batch,
  p95: quantile(runs, 0.95) / batch,
});

export interface Summary {
  readonly name: string;
  readonly megabytes: number;
  /** For one position, given to the network alone. */
  readonly ms: number;
}

/** Every network once, with the mean of its rounds. */
export function summaries(results: readonly NetworkResult[]): Summary[] {
  return [...new Set(results.map(({ name }) => name))].map((name) => {
    const rounds = results.filter((result) => result.name === name);
    const ms = rounds.map(({ timings }) => timings.find(({ batch }) => batch === 1)!.mean);
    return {
      name,
      megabytes: rounds[0]!.megabytes,
      ms: ms.reduce((sum, value) => sum + value, 0) / ms.length,
    };
  });
}

/** The most positions that a search could look at: its own work would come on top. */
export const positionsIn = (seconds: number, ms: number, rules: number): number =>
  Math.floor((seconds * 1000) / (ms + 1000 / rules));

/** As plain text, to copy and send. */
export function asText({ device, runtime, rules, networks, long, problems }: Report): string {
  const lines = ['Xiangqi speed test', device];
  if (runtime) {
    const { version, ms, megabytes } = runtime;
    const source = megabytes > 0 ? `${megabytes.toFixed(1)} MB downloaded` : 'no download seen';
    lines.push(`ONNX Runtime ${version}, ready after ${ms.toFixed(0)} ms, ${source}`);
  }
  if (rules > 0) lines.push(`rules and encoding ${rules.toFixed(0)}/s`);
  if (networks.length > 0) lines.push('ms for each position: mean (95%, runs)');
  for (const { name, loadMs, timings } of networks) {
    const times = timings.map(
      ({ batch, mean, p95, runs }) => `x${batch} ${mean.toFixed(2)} (${p95.toFixed(2)}, ${runs})`,
    );
    lines.push(`${name}: ${times.join(', ')}; load ${loadMs.toFixed(0)} ms`);
  }
  if (long) lines.push(`long, ${long.name}: ${long.rates.map((r) => r.toFixed(0)).join(' ')} /s`);
  lines.push(...problems.map((problem) => `PROBLEM ${problem}`));
  return lines.join('\n');
}
