/** What the speed test says about its measurements. */

export interface Timing {
  /** How many positions the network got at once. */
  readonly batch: number;
  /** Milliseconds for one position: half of the runs were faster. */
  readonly median: number;
  /** 95 of 100 runs were faster. */
  readonly p95: number;
}

export interface NetworkResult {
  readonly name: string;
  readonly megabytes: number;
  readonly loadMs: number;
  readonly timings: readonly Timing[];
}

export interface Report {
  readonly device: string;
  readonly runtimeMs: number;
  /** Positions a second, for the rules and the encoding alone. */
  readonly rules: number;
  readonly networks: readonly NetworkResult[];
  /** Positions a second in each part of the long test. */
  readonly long: { readonly name: string; readonly rates: readonly number[] } | null;
}

/** The value that `share` of the others are at most as large as. */
export function quantile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]!;
}

export const timing = (batch: number, runs: readonly number[]): Timing => ({
  batch,
  median: quantile(runs, 0.5) / batch,
  p95: quantile(runs, 0.95) / batch,
});

/** How many positions a search could look at in a while, with the best batch size. */
export function positionsIn(seconds: number, result: NetworkResult, rules: number): number {
  const best = Math.min(...result.timings.map(({ median }) => median));
  return Math.floor((seconds * 1000) / (best + 1000 / rules));
}

/** As plain text, to copy and send. */
export function asText(report: Report): string {
  const { device, runtimeMs, rules, networks, long } = report;
  const lines = [
    'Xiangqi speed test',
    device,
    ...(networks.length > 0
      ? [`runtime ${runtimeMs.toFixed(0)} ms, rules and encoding ${rules.toFixed(0)}/s`]
      : []),
    ...networks.map(
      (network) =>
        `${network.name}: load ${network.loadMs.toFixed(0)} ms; ` +
        network.timings
          .map(({ batch, median, p95 }) => `x${batch} ${median.toFixed(2)} (${p95.toFixed(2)}) ms`)
          .join(', '),
    ),
  ];
  if (long) lines.push(`long, ${long.name}: ${long.rates.map((r) => r.toFixed(0)).join(' ')} /s`);
  return lines.join('\n');
}
