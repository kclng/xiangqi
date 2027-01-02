// Plays the built app in a real browser: what the unit tests cannot reach, above all the
// bots' worker. Run after `npm run build`. Uses the installed Chrome, or the browser that
// CHROME points to. Served under /xiangqi/, as on GitHub Pages.
//
// CI uses the Chrome of the runner image, which changes by itself. If this fails in CI on
// a change that cannot matter, compare the browser version it prints with an older run.
/* global document, performance, setTimeout, window */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium } from 'playwright-core';

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
};
const dist = new URL('../web/dist/', import.meta.url);
const server = createServer(async ({ url }, response) => {
  const { pathname } = new URL(url, 'http://localhost');
  const name = pathname.replace(/^\/xiangqi\/?/, '') || 'index.html';
  try {
    const body = await readFile(new URL(name, dist));
    response.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'text/plain' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const page = `http://127.0.0.1:${server.address().port}/xiangqi/`;

const { CHROME } = process.env;
const browser = await chromium.launch(CHROME ? { executablePath: CHROME } : { channel: 'chrome' });

console.log(`browser ${browser.version()}`);

/** Runs in the page before the app: lets a test hold back what the worker says, or break it. */
function holdWorker() {
  let held = null;
  window.hold = () => (held = []);
  window.release = () => {
    const calls = held;
    held = null;
    for (const call of calls) call();
  };
  const Native = window.Worker;
  window.Worker = class extends Native {
    constructor(...args) {
      if (window.broken) throw new Error('no worker, for a test');
      super(...args);
    }
    get onmessage() {
      return super.onmessage;
    }
    set onmessage(listener) {
      const slow = (event) => (held ? held.push(() => listener(event)) : listener(event));
      super.onmessage = listener && slow;
    }
  };
}

let pageErrors = [];

/** Open the app, or another page, with nothing saved, on a phone-sized touch screen. */
async function open(path = '') {
  const context = await browser.newContext({
    viewport: { width: 390, height: 664 },
    hasTouch: true,
    isMobile: true,
  });
  context.setDefaultTimeout(15_000);
  await context.addInitScript(holdWorker);
  const tab = await context.newPage();
  const errors = (pageErrors = []);
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  tab.on('dialog', (dialog) => dialog.accept());
  await tab.goto(page + path);
  const button = (name) => tab.getByRole('button', { name, exact: true });
  return {
    tab,
    errors,
    button,
    tap: async (...squares) => {
      for (const square of squares) await tab.locator(`.hits [aria-label^="${square},"]`).tap();
    },
    newGame: async (bot, color) => {
      await button('New game').tap();
      await tab.getByRole('radio', { name: bot }).tap();
      if (color) await tab.getByRole('radio', { name: color }).tap();
      await button('Start').tap();
    },
    status: (text) => tab.locator('.status', { hasText: text }).waitFor(),
    verdict: (text) => tab.locator('.verdict', { hasText: text }).waitFor(),
    moves: () => tab.locator('.moves span').allInnerTexts(),
    count: (n) =>
      tab.waitForFunction((n) => document.querySelectorAll('.moves span').length === n, n),
  };
}

const tests = {
  async 'plays a bot as Red: reply, undo, reload'() {
    const app = await open();
    await app.newGame('code-medium', 'Red');
    await app.status('Your move');
    await app.tab.evaluate(() => window.hold());
    await app.tap('h2', 'e2');
    await app.status('code-medium is thinking');
    await app.tap('h9'); // not the player's piece: only shows its moves
    await app.tab.locator('.hits [aria-label="g7, empty, could go here"]').waitFor();
    await app.tap('g7');
    await app.tab.evaluate(() => window.release());
    await app.count(2);
    await app.status('Your move');
    const before = await app.moves();
    await app.tab.reload();
    await app.status('Your move');
    await app.tab.locator('.player.active', { hasText: 'your move' }).waitFor();
    assert.deepEqual(await app.moves(), before);
    await app.button('Undo').tap();
    await app.count(0);
    await app.button('Redo').tap();
    await app.count(2);
    assert.deepEqual(await app.moves(), before, 'redo');
    await app.button('Undo').tap();
    await app.count(0);
    await app.tap('h2', 'e2');
    await app.count(2);
    assert.deepEqual(await app.moves(), before, 'the same seed gives the same reply');
    return app;
  },

  async 'plays a bot as Black, with Black at the bottom'() {
    const app = await open();
    await app.newGame('Greedy', 'Black');
    await app.count(1);
    await app.status('Your move');
    const first = await app.tab.locator('.hits button').first().getAttribute('aria-label');
    assert.match(first, /^i0,/);
    assert.equal(await app.button('Undo').getAttribute('aria-disabled'), 'true');
    return app;
  },

  async 'undo while the bot thinks stops the worker'() {
    const app = await open();
    await app.newGame('code-hard', 'Red');
    await app.tab.evaluate(() => window.hold()); // however fast code-hard is, it still thinks
    await app.tap('h2', 'e2');
    const worker = app.tab.workers()[0] ?? (await app.tab.waitForEvent('worker'));
    const closed = new Promise((resolve) => worker.once('close', resolve));
    await app.button('Undo').tap();
    await closed;
    await app.tab.evaluate(() => window.release());
    await app.status('Your move');
    await app.tap('b2', 'e2');
    await app.count(2);
    assert.equal((await app.moves())[0], 'b2e2');
    assert.equal(await app.button('Try again').count(), 0);
    return app;
  },

  async 'a game fits the smallest screen without scrolling'() {
    const app = await open();
    await app.tab.setViewportSize({ width: 320, height: 454 });
    await app.newGame('Greedy', 'Red');
    await app.tap('h2', 'e2');
    await app.count(2);
    const below = await app.tab.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    assert.equal(below, 0);
    return app;
  },

  async 'learning mode shows who is ahead, hints, a move, and what blocks a horse'() {
    const app = await open();
    const says = (text) => app.tab.locator('.action', { hasText: text }).waitFor();
    const bar = () => app.tab.locator('.lead-bar span').evaluate((span) => span.style.height);
    await app.button('Learn').tap();
    // Red takes a horse, and could lose the cannon for it.
    await app.tap('h2', 'h9');
    await app.tab.getByRole('img', { name: 'is ahead' }).waitFor();
    const before = await bar();
    await app.button('Hint').tap();
    await says('Tap Hint again for more.');
    await app.button('Hint').tap();
    await says('The cannon on h9 is not protected.');
    await app.button('Hint').tap();
    await says('Look at your chariot on i9.');
    assert.equal(await app.tab.locator('.ring.pointed').count(), 1);
    await app.button('Suggest a move').tap();
    await says('Try your chariot: i9 → h9');
    assert.equal(await app.tab.locator('.arrow.suggested').count(), 1);
    // The bar follows, and the hint goes away with the move.
    await app.tap('i9', 'h9');
    await says('Chariot i9 → h9 takes cannon');
    await app.tab.waitForFunction(
      (before) => document.querySelector('.lead-bar span').style.height !== before,
      before,
    );
    assert.equal(await app.tab.locator('.arrow.suggested').count(), 0);
    await app.tap('b0');
    assert.equal(await app.tab.locator('.sight.blocked').count(), 1);
    // Remembered after a reload.
    await app.tab.reload();
    await app.tab.locator('.lead-bar').waitFor();
    return app;
  },

  async 'the page stays usable while the bot thinks'() {
    const app = await open();
    await app.newGame('code-hard', 'Red');
    // Slows down the page but not the worker, so that a search in the page would stand out.
    const devtools = await app.tab.context().newCDPSession(app.tab);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    // Watch from before the move, since a frozen page could not start to.
    await app.tab.evaluate(() => {
      let last = performance.now();
      window.longest = 0;
      const look = () => {
        window.longest = Math.max(window.longest, performance.now() - last);
        last = performance.now();
        setTimeout(look);
      };
      look();
    });
    await app.tap('h2', 'e2');
    await app.count(2);
    const longest = await app.tab.evaluate(() => window.longest);
    assert(longest < 1000, `the page was stuck for ${longest} ms`);
    console.log(
      `     longest time without a response: ${Math.round(longest)} ms, slowed down 6 times`,
    );
    return app;
  },

  async 'looks back at a finished game'() {
    const app = await open();
    // Red takes a horse, Black does not take back, and Red leaves its cannon there.
    for (const move of ['h2h9', 'b9c7', 'a0a1']) await app.tap(move.slice(0, 2), move.slice(2));
    await app.button('Resign').tap();
    await app.button('Analyze').tap();
    await app.verdict('2. Red a0a1');
    await app.tab.getByText('Better: h9h8').waitFor();
    await app.tab.locator('.progress').waitFor({ state: 'detached' });
    // Both sides' last moves were blunders, and are labelled as such.
    assert.equal(await app.tab.locator('.badge.blunder').count(), 2);
    await app.button('Previous move').tap();
    await app.verdict('1. Black b9c7');
    await app.button('Better move').tap();
    await app.verdict('1. Black i9h9 instead');
    // It goes where Red's last move went, whose own label must not be under it.
    assert.equal(await app.tab.locator('.badge').count(), 1);
    assert.equal(await app.tab.locator('.hits [aria-label="h9, Black chariot"]').count(), 1);
    // The graph: a tap at its left end goes to the start, and arrow keys move on from there.
    const graph = app.tab.getByRole('slider');
    const { height } = await graph.boundingBox();
    await graph.tap({ position: { x: 3, y: height / 2 } });
    await app.verdict('Start of the game');
    await app.tab.keyboard.press('ArrowRight');
    await app.verdict('1. Red h2h9');
    const mark = await app.tab.locator('.mark').last().boundingBox();
    await app.tab.touchscreen.tap(mark.x + mark.width / 2, mark.y + mark.height / 2);
    await app.verdict('2. Red a0a1');
    // A slow drag back to the start, one pixel at a time, with a second finger in the way.
    const { x, y, width } = await graph.boundingBox();
    const devtools = await app.tab.context().newCDPSession(app.tab);
    const touch = (type, ...points) =>
      devtools.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([dx, id]) => ({ x: x + dx, y: y + height / 2, id })),
      });
    await touch('touchStart', [width - 1, 0]);
    for (let dx = width - 2; dx > width / 2; dx--) await touch('touchMove', [dx, 0]);
    await touch('touchStart', [width / 2, 0], [width - 5, 1]);
    for (let dx = width / 2; dx > 1; dx--) await touch('touchMove', [dx, 0], [width - 5, 1]);
    await app.verdict('Start of the game');
    await touch('touchEnd');
    await app.button('Done').tap();
    await app.status('Red wins: Black resigned');
    const taken = app.tab.locator('.player', { hasText: 'won' }).locator('.captured i');
    assert.deepEqual(await taken.allInnerTexts(), ['马']);
    assert.deepEqual(await app.moves(), ['h2h9', 'b9c7', 'a0a1']);
    return app;
  },

  async 'an analysis that fails says so, fits the screen, and can go on'() {
    const app = await open();
    await app.tab.setViewportSize({ width: 375, height: 553 });
    for (const move of ['h2h9', 'b9c7', 'a0a1']) await app.tap(move.slice(0, 2), move.slice(2));
    await app.button('Resign').tap();
    await app.tab.evaluate(() => (window.broken = true));
    await app.button('Analyze').tap();
    const retry = app.button('The analysis stopped. Try again');
    await retry.waitFor();
    assert.ok(await retry.evaluate((button) => button === document.activeElement));
    const below = await app.tab.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    assert.equal(below, 0);
    await app.tab.evaluate(() => (window.broken = false));
    await retry.tap();
    await app.tab.getByText('Better: h9h8').waitFor();
    await app.tab.locator('.progress').waitFor({ state: 'detached' });
    assert.equal(await retry.count(), 0);
    return app;
  },

  async 'plays net-first, whose network is downloaded once, or says when it could not be'() {
    const app = await open();
    // As without a connection.
    await app.tab.route('**/models/**', (route) => route.abort());
    await app.newGame('net-first', 'Black');
    await app.status('net-first could not be downloaded. Are you online?');
    await app.tab.locator('.action', { hasText: 'could not be downloaded' }).waitFor();
    await app.tab.unroute('**/models/**');
    let downloads = 0;
    app.tab.on('request', (request) => request.url().endsWith('.onnx') && downloads++);
    await app.button('Try again').tap();
    await app.count(1);
    await app.status('Your move');
    await app.tap('h9', 'g7');
    await app.count(3);
    assert.equal(downloads, 1, 'the worker keeps the network for the next move');
    // The analysis is still the search's.
    await app.button('Resign').tap();
    await app.button('Analyze').tap();
    await app.tab.locator('.verdict').first().waitFor();
    return app;
  },

  async 'a link to a game brings back the moves, the bot and the analysis'() {
    const app = await open();
    await app.newGame('code-easy', 'Black');
    await app.count(1);
    await app.tap('h9', 'g7');
    await app.count(3);
    await app.button('Resign').tap();
    await app.status('resign');
    const moves = await app.moves();
    await app.tab.evaluate(() => {
      window.navigator.share = async ({ url }) => void (window.shared = url);
    });
    await app.button('Share').tap();
    await app.tab.waitForFunction(() => window.shared);
    const link = await app.tab.evaluate(() => window.shared);

    const other = await open(link.slice(page.length));
    assert.deepEqual(await other.moves(), moves);
    assert.equal(await other.tab.locator('.player', { hasText: 'code-easy' }).count(), 1);
    assert.equal(new URL(other.tab.url()).hash, '', 'a reload does not open it again');
    await other.button('Analyze').tap();
    await other.tab.locator('.verdict').first().waitFor();
    await other.button('Done').tap();
    await other.button('Undo').tap();
    await other.status('Your move');
    return other;
  },

  async 'a move in another tab closes the new game dialog'() {
    const app = await open();
    await app.tap('h2', 'e2');
    await app.button('New game').tap();
    await app.tab.locator('dialog').waitFor();
    const other = await app.tab.context().newPage();
    await other.goto(page);
    for (const square of ['h9', 'g7']) {
      await other.locator(`.hits [aria-label^="${square},"]`).tap();
    }
    await app.tab.locator('dialog').waitFor({ state: 'detached' });
    await app.tab.getByText('updated in another tab').waitFor();
    assert.deepEqual(await app.moves(), ['h2e2', 'h9g7']);
    return app;
  },

  async 'cancelling the new game dialog changes nothing'() {
    const app = await open();
    await app.newGame('Person');
    await app.tap('h2', 'e2');
    await app.button('New game').tap();
    await app.tab.getByText('This ends the game you are playing.').waitFor();
    await app.button('Cancel').tap();
    await app.tab.locator('dialog').waitFor({ state: 'detached' });
    assert.deepEqual(await app.moves(), ['h2e2']);
    await app.status('Black to move');
    return app;
  },

  async 'the speed test runs every network, and they give the right answers'() {
    const app = await open('speed.html#quick');
    await app.button('Start').tap();
    // With a wrong answer, or a network that fails, it would be "Done, with problems".
    await app.tab.getByText('Done.', { exact: true }).waitFor({ timeout: 30_000 });
    assert.deepEqual(await app.tab.locator('#rows th').allInnerTexts(), [
      '4x48',
      '6x64',
      '6x64 8-bit',
      '8x96',
      '10x128',
      '10x128 8-bit',
    ]);
    return app;
  },
};

/** So that a test that waits for something that never happens fails, and CI goes on. */
const tooLong = () =>
  new Promise((_, reject) => {
    setTimeout(() => reject(new Error('took more than 40 seconds')), 40_000).unref();
  });

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    const { errors } = await Promise.race([run(), tooLong()]);
    assert.deepEqual(errors, []);
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL ${name}\n${error.stack}`);
    if (pageErrors.length > 0) console.error('errors in the page:', pageErrors);
  } finally {
    // Also after a timeout, so that a stuck page cannot slow down the next test.
    for (const context of browser.contexts()) await context.close();
  }
}
await browser.close();
server.close();
if (failed > 0) process.exit(1);
