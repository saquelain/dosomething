// Plays the built page in a real browser. Needs Playwright; skipped without it.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from '../scripts/build.js';
import { generate } from '../src/core/generate.js';
import { MARGIN } from '../src/web/board.js';
import { SEA } from '../src/core/grid.js';

let chromium = null;
for (const from of [import.meta.url, 'file:///']) {
  try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* try the next place */ }
}
const options = { skip: chromium ? false : 'Playwright is not installed', concurrency: true };
const DAY = '2030-03-14';
const html = build();
const sheets = { easy: 5, medium: 6 };
const puzzles = Object.fromEntries(Object.entries(sheets).map(([grade, w]) => [grade, generate({ seed: DAY, w, grade })]));
let browser;

before(async () => { if (chromium) browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** Open the page on a fixed day, with no network, and fail on any script error. */
async function open(settings = {}, { init, context } = {}) {
  const ctx = context || await browser.newContext({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce', ...settings });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await ctx.route('**/*', (route) => (route.request().url() === 'http://tributary.test/'
    ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort()));
  await page.clock.setFixedTime(new Date(2030, 2, 14, 12));
  if (init) await page.addInitScript(init);
  await page.goto('http://tributary.test/');
  await page.waitForSelector('#message .lead');
  return page;
}

/** The page point for a place in board units. */
async function spot(page, w, x, y) {
  const box = await page.locator('#map').boundingBox();
  const cell = box.width / (w + 2 * MARGIN);
  return [box.x + (x + MARGIN) * cell, box.y + (y + MARGIN) * cell];
}
const middle = (page, w, c) => spot(page, w, (c % w) + 0.5, Math.floor(c / w) + 0.5);
const saved = (page) => page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('tributary/1'));
  return { ...data.games[data.open].state, id: data.open, atlas: data.atlas };
});

async function drag(page, w, cells) {
  await page.mouse.move(...await middle(page, w, cells[0]));
  await page.mouse.down();
  for (const c of cells.slice(1)) await page.mouse.move(...await middle(page, w, c), { steps: 4 });
  await page.mouse.up();
}

/** Draw every stream of the solution, one drag per source, as a person would. */
function* sources({ w, solution }) {
  const step = [-w, 1, w, -1];
  const fed = new Set();
  solution.forEach((d, c) => { if (d !== SEA) fed.add(c + step[d]); });
  const drawn = new Set();
  for (let c = 0; c < solution.length; c++) {
    if (fed.has(c)) continue;
    const path = [c];
    for (let k = c; solution[k] !== SEA && !drawn.has(k); ) { drawn.add(k); k += step[solution[k]]; path.push(k); }
    if (path.length > 1) yield path;
  }
}

test('solving the day’s easy sheet with the mouse', options, async () => {
  const page = await open();
  const p = puzzles.easy;
  for (const path of sources(p)) await drag(page, 5, path);
  await page.waitForSelector('#message .title');
  assert.match(await page.textContent('#message'), /Sheet complete in .* no hints\./);
  assert.match(await page.textContent('#message .title'), / River$/);
  const s = await saved(page);
  assert.equal(s.flow, p.solution.join(''));
  assert.equal(s.atlas.length, 1);
  assert.equal(await page.locator('#plates button').count(), 1);
  assert.ok(await page.isDisabled('#undo'));
  assert.match(await page.getAttribute('#daily-easy', 'class'), /done/);

  // Coming back later: the finished sheet stays finished and the next one opens.
  await page.reload();
  await page.waitForSelector('#daily-medium[aria-pressed=true]');
  await page.click('#plates button');
  await page.waitForSelector('#message .title');
  await page.click('text=Play it again');
  await page.waitForSelector('text=Drag from cell to cell');
  assert.equal((await saved(page)).atlas.length, 1);
  assert.deepEqual(page.errors, []);
});

test('hints alone finish a sheet, and mistakes are caught first', options, async () => {
  const page = await open();
  const p = puzzles.easy;
  const c = p.solution.findIndex((d) => d === 1 || d === 2);
  const wrong = p.solution[c] === 1 ? c + 5 : c + 1;
  await drag(page, 5, [c, wrong]);
  await page.click('#hint');
  assert.match(await page.textContent('#message'), /One stream cannot be right/);
  await page.click('text=Erase it');
  assert.doesNotMatch((await saved(page)).flow, /[0-3]/);
  for (let i = 0; i < 25 && !await page.isDisabled('#hint'); i++) {
    await page.click('#hint');
    await page.click('text=Draw it for me');
  }
  await page.waitForSelector('#message .title');
  assert.match(await page.textContent('#message'), /with 2\d hints/);
  assert.deepEqual(page.errors, []);
});

test('touch: drag, dam, erase, undo, on a small phone', options, async () => {
  const page = await open({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(await wide() <= 360, 'nothing sticks out sideways');
  const client = await page.context().newCDPSession(page);
  const touch = (type, at) => client.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  const p = puzzles.easy;
  const path = [...sources(p)].find((q) => q.length > 2);
  await touch('touchStart', await middle(page, 5, path[0]));
  for (const c of path.slice(1)) await touch('touchMove', await middle(page, 5, c));
  await touch('touchEnd');
  const drawn = (await saved(page)).flow;
  assert.equal(drawn.replace(/[.4]/g, '').length, path.length - 1);
  assert.equal(await page.evaluate(() => scrollY), 0, 'drawing does not scroll the page');

  // A tap in the middle of a cell erases its stream.
  await page.touchscreen.tap(...await middle(page, 5, path[0]));
  assert.equal((await saved(page)).flow[path[0]], '.');
  // A tap on a border puts up a dam there, and takes it down again.
  const free = await spot(page, 5, 1, 0.5);
  await page.touchscreen.tap(...free);
  assert.deepEqual((await saved(page)).dams, [0]);
  await page.click('#undo');
  assert.deepEqual((await saved(page)).dams, []);
  await page.click('#undo');
  assert.equal((await saved(page)).flow, drawn);
  await page.click('#redo');
  assert.equal((await saved(page)).flow[path[0]], '.');
  assert.deepEqual(page.errors, []);
});

test('the whole game works from the keyboard', options, async () => {
  const page = await open();
  const p = puzzles.easy;
  await page.focus('#map');
  await page.keyboard.press('ArrowRight');
  assert.match(await page.textContent('#say'), /^A1/);
  const names = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
  let at = 0;
  const go = async (c) => {
    while (at % 5 !== c % 5) { const right = c % 5 > at % 5; await page.keyboard.press(right ? 'ArrowRight' : 'ArrowLeft'); at += right ? 1 : -1; }
    while (at !== c) { const down = c > at; await page.keyboard.press(down ? 'ArrowDown' : 'ArrowUp'); at += down ? 5 : -5; }
  };
  for (let c = 0; c < 25; c++) {
    if (p.solution[c] === SEA) continue;
    await go(c);
    await page.keyboard.press(`Shift+${names[p.solution[c]]}`);
    at += [-5, 1, 5, -1][p.solution[c]];
  }
  await page.waitForSelector('#message .title');
  assert.match(await page.textContent('#say'), /^Solved/);
  assert.deepEqual(page.errors, []);
});

test('a half-drawn sheet survives a reload', options, async () => {
  const page = await open();
  await page.click('#daily-medium');
  await page.waitForSelector('#daily-medium[aria-pressed=true]');
  const path = [...sources(puzzles.medium)][0];
  await drag(page, 6, path);
  const before = await saved(page);
  assert.match(before.flow, /[0-3]/);
  await page.reload();
  await page.waitForSelector('#daily-medium[aria-pressed=true]');
  assert.equal((await saved(page)).flow, before.flow);
  assert.ok(await page.isEnabled('#hint'));
  assert.deepEqual(page.errors, []);
});

test('an atlas entry whose puzzle has changed opens as a fresh sheet', options, async () => {
  const page = await open({}, {
    init: () => {
      const entry = { id: '2030-03-01/easy', date: '2030-03-01', name: 'Old River', w: 5, h: 5, grade: 'easy', seed: '2030-03-01', flow: `4${'3333'}${'03333'.repeat(4)}`, ms: 1000, hints: 0 };
      localStorage.setItem('tributary/1', JSON.stringify({ atlas: [entry] }));
    },
  });
  await page.click('#plates button');
  await page.waitForFunction(() => /March 1/.test(document.querySelector('#sheet-line').textContent));
  assert.match(await page.textContent('#message'), /Drag from cell to cell/);
  assert.deepEqual(page.errors, []);
});

test('sheets on demand, with and without a worker', options, async () => {
  await Promise.all([undefined, () => { delete window.Worker; }].map(async (init) => {
    const page = await open({}, { init });
    await page.selectOption('#size', '8');
    await page.selectOption('#grade', 'hard');
    await page.click('text=Draw it up');
    await page.waitForFunction(() => /Hard 8 × 8/.test(document.querySelector('#sheet-line').textContent));
    assert.equal((await saved(page)).flow.length, 64);
    assert.deepEqual(page.errors, []);
  }));
});

test('it plays on with storage blocked', options, async () => {
  const page = await open({}, { init: () => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }) });
  for (const path of sources(puzzles.easy)) await drag(page, 5, path);
  await page.waitForSelector('#message .title');
  assert.equal(await page.locator('#plates button').count(), 1);
  assert.deepEqual(page.errors, []);
});

test('themes change the map as well as the page', options, async () => {
  const page = await open();
  // The colour of open sea in the corner is transparent; look at the land.
  const land = async () => {
    await page.waitForTimeout(100);
    return page.evaluate(() => {
      const map = document.querySelector('#map');
      return [...map.getContext('2d').getImageData(map.width * 0.31, map.height * 0.3, 1, 1).data].slice(0, 3);
    });
  };
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  const light = await land();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const dark = await land();
  assert.ok(light[0] > 200 && dark[0] < 90, `${light} then ${dark}`);
  assert.deepEqual(page.errors, []);
});
