/** The speed test page (speed.html). A tool for us, and not part of the game. */

import { type NetworkResult, type Report, asText, positionsIn } from './stats.js';
import type { Message, Order } from './worker.js';
import './speed.css';

const find = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const start = find<HTMLButtonElement>('start');
const long = find<HTMLButtonElement>('long');
const copy = find<HTMLButtonElement>('copy');
const choice = find<HTMLSelectElement>('choice');
const status = find('status');
const text = find('text');

let report: Report = {
  device: navigator.userAgent,
  runtimeMs: 0,
  rules: 0,
  networks: [],
  long: null,
};

const row = (cells: readonly string[]): HTMLTableRowElement => {
  const element = document.createElement('tr');
  element.append(
    ...cells.map((cell, i) => {
      const item = document.createElement(i === 0 ? 'th' : 'td');
      item.textContent = cell;
      return item;
    }),
  );
  return element;
};

const describe = (result: NetworkResult): string[] => [
  result.name,
  `${result.megabytes.toFixed(1)} MB`,
  `${Math.min(...result.timings.map(({ median }) => median)).toFixed(1)} ms`,
  ...[10, 60].map((seconds) => positionsIn(seconds, result, report.rules).toLocaleString('en')),
];

function show(change: Partial<Report>): void {
  report = { ...report, ...change };
  find('results').hidden = report.networks.length === 0 && !report.long;
  find('table').hidden = report.networks.length === 0;
  find('rows').replaceChildren(...report.networks.map((result) => row(describe(result))));
  text.textContent = asText(report);
}

let running: Worker | null = null;

/** Keeps the screen on, where the browser can: a phone that locks stops the test. */
async function stayAwake(): Promise<WakeLockSentinel | null> {
  try {
    return await navigator.wakeLock.request('screen');
  } catch {
    return null;
  }
}

function run(order: Order): void {
  running?.terminate();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  running = worker;
  const awake = stayAwake();
  const end = (message: string): void => {
    status.textContent = message;
    worker.terminate();
    running = null;
    start.disabled = long.disabled = choice.disabled = false;
    void awake.then((lock) => lock?.release());
  };
  start.disabled = long.disabled = choice.disabled = true;
  worker.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.kind === 'doing') status.textContent = `Measuring: ${data.what} …`;
    else if (data.kind === 'runtime') show({ runtimeMs: data.ms });
    else if (data.kind === 'rules') show({ rules: data.perSecond });
    else if (data.kind === 'network') show({ networks: [...report.networks, data.result] });
    else if (data.kind === 'rate') {
      show({
        long: { name: choice.value, rates: [...(report.long?.rates ?? []), data.perSecond] },
      });
    } else end('Done.');
  };
  worker.onerror = (event) => end(`It failed: ${event.message || 'the worker did not load'}`);
  worker.postMessage(order);
}

start.onclick = () => {
  show({ networks: [] });
  run({ kind: 'all', quick: location.hash === '#quick' });
};
long.onclick = () => {
  show({ long: null });
  run({ kind: 'long', name: choice.value });
};
copy.onclick = () => {
  navigator.clipboard.writeText(asText(report)).then(
    () => (copy.textContent = 'Copied'),
    // The text is on the page, to select by hand.
    () => (copy.textContent = 'Could not copy: select the text below'),
  );
};
