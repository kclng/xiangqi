/** The speed test page (speed.html). A tool for us, and not part of the game. */

import { type Report, type Summary, asText, positionsIn, summaries } from './stats.js';
import type { Message, Order } from './worker.js';
import './speed.css';

const find = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const start = find<HTMLButtonElement>('start');
const long = find<HTMLButtonElement>('long');
const copy = find<HTMLButtonElement>('copy');
const choice = find<HTMLSelectElement>('choice');
const status = find('status');
const text = find('text');

const EMPTY: Report = {
  device: navigator.userAgent,
  runtime: null,
  rules: 0,
  networks: [],
  long: null,
  problems: [],
};
let report = EMPTY;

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

const describe = ({ name, megabytes, ms }: Summary): string[] => [
  name,
  megabytes.toFixed(1),
  ms.toFixed(1),
  ...[10, 60].map((seconds) => positionsIn(seconds, ms, report.rules).toLocaleString('en')),
];

function show(change: Partial<Report>): void {
  report = { ...report, ...change };
  const { networks, long, problems } = report;
  find('results').hidden = networks.length === 0 && !long && problems.length === 0;
  find('table').hidden = networks.length === 0;
  find('rows').replaceChildren(...summaries(networks).map((summary) => row(describe(summary))));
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
    else if (data.kind === 'runtime') show({ runtime: data.runtime });
    else if (data.kind === 'problem') show({ problems: [...report.problems, data.what] });
    else if (data.kind === 'rules') show({ rules: data.perSecond });
    else if (data.kind === 'network') show({ networks: [...report.networks, data.result] });
    else if (data.kind === 'rate') {
      show({
        long: { name: choice.value, rates: [...(report.long?.rates ?? []), data.perSecond] },
      });
    } else end(report.problems.length === 0 ? 'Done.' : 'Done, with problems: see below.');
  };
  worker.onerror = (event) => end(`It failed: ${event.message || 'the worker did not load'}`);
  worker.postMessage(order);
}

start.onclick = () => {
  // The long test may have been first.
  show({ ...EMPTY, long: report.long });
  run({ kind: 'all', quick: location.hash === '#quick' });
};
long.onclick = () => {
  show({ long: null, problems: [] });
  run({ kind: 'long', name: choice.value });
};
copy.onclick = () => {
  navigator.clipboard.writeText(asText(report)).then(
    () => (copy.textContent = 'Copied'),
    // The text is on the page, to select by hand.
    () => (copy.textContent = 'Could not copy: select the text below'),
  );
};
