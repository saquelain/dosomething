// Opens the page in a real browser. Needs Playwright; skipped without it.
// There is no graphics chip on most test machines, so the window is tiny.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');

let chromium = null;
for (const from of [__filename, '/']) {
  try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* try the next place */ }
}
const options = { skip: chromium ? false : 'Playwright is not installed' };
const url = pathToFileURL(join(__dirname, '../index.html')).href;
let browser;
test.before(async () => {
  if (chromium) browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
});
test.after(async () => { await browser?.close(); });

async function open({ init, ...settings } = {}) {
  const context = await browser.newContext({ viewport: { width: 120, height: 240 }, ...settings });
  await context.route(/^https?:/, (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  if (init) await page.addInitScript(init);
  await page.goto(url);
  return page;
}
const press = (page, id) => page.evaluate((name) => document.getElementById(name).click(), id);
const until = (page, what) => page.waitForFunction(what, null, { polling: 100 });

test('every button does what it says', options, async () => {
  const page = await open();
  await page.waitForSelector('#does:not([hidden])');
  const you = (what) => page.evaluate((w) => new Function('you', `return ${w}`)(YouAreHere.page.you), what);
  await until(page, () => YouAreHere.page.room().gathered > 3);
  await press(page, 'in');
  await until(page, () => YouAreHere.page.you.depth.value > 0.7);
  assert.match(await page.textContent('#says'), /in the model/);
  await press(page, 'out');
  await until(page, () => YouAreHere.page.you.depth.value < 0.1);
  await press(page, 'lamp');
  assert.equal(await you('you.on.target'), 0);
  await press(page, 'behind');
  await until(page, () => Math.abs(YouAreHere.page.you.yaw.value) > 1.5);
  assert.equal(await page.textContent('#behind'), 'Look back');
  await press(page, 'marble');
  assert.equal(await you('you.behind'), false, 'dropping it turns you back to watch');
  await until(page, () => document.getElementById('marble').disabled);
  await until(page, () => /You did that/.test(document.getElementById('says').textContent));
  await press(page, 'mute');
  assert.equal(await page.textContent('#mute'), 'Sound off');
  // Dragging looks around, the wheel goes in.
  const before = await you('[you.yaw.target, you.depth.target]');
  await page.mouse.move(40, 80);
  await page.mouse.down();
  await page.mouse.move(80, 80, { steps: 3 });
  await page.mouse.up();
  await page.mouse.wheel(0, -100);
  await until(page, () => YouAreHere.page.you.depth.target > 0.05);
  const after = await you('[you.yaw.target, you.depth.target]');
  assert.ok(after[0] > before[0] + 0.05);
  await page.keyboard.press('ArrowRight');
  assert.ok((await you('you.yaw.target')) < after[0]);
  assert.deepEqual(page.errors, []);
});

test('it fits a phone, and every button is big enough to press', options, async () => {
  const page = await open({ viewport: { width: 360, height: 640 } });
  await page.waitForSelector('#does:not([hidden])');
  const boxes = await page.$$eval('button', (all) => all.map((b) => { const r = b.getBoundingClientRect(); return [b.textContent, r.left, r.right, r.bottom, r.height, b.scrollWidth - b.clientWidth]; }));
  assert.equal(boxes.length, 6);
  for (const [name, left, right, bottom, height, spill] of boxes) {
    assert.ok(left >= 0 && right <= 360 && bottom <= 640, `${name} is off the screen`);
    assert.ok(height >= 44, `${name} is only ${height} high`);
    assert.ok(spill <= 0, `${name} does not fit its button`);
  }
  assert.deepEqual(page.errors, []);
});

test('without WebGL there is a picture instead', options, async () => {
  const page = await open({ init: () => { HTMLCanvasElement.prototype.getContext = () => null; } });
  await page.waitForSelector('#sorry:not([hidden])');
  await until(page, () => document.querySelector('#sorry img').naturalWidth > 600);
  assert.ok(await page.isHidden('#wait'));
  assert.ok(await page.isHidden('#does'));
  assert.deepEqual(page.errors, []);
});

test('stepping from one room into the next cannot be seen', options, async () => {
  const page = await open({ init: () => { window.requestAnimationFrame = () => 0; } });
  await page.waitForSelector('#does:not([hidden])');
  const { apart, elsewhere } = await page.evaluate(() => {
    const Y = YouAreHere;
    const room = Y.page.room();
    const { gl } = room;
    const w = 220;
    const h = 150;
    room.canvas.width = w;
    room.canvas.height = h;
    room.size('test', w, h);
    const shot = (depth, level) => {
      const you = new Y.You(depth);
      for (let i = 0; i < 400; i++) you.step(1 / 60);
      Object.defineProperty(you, 'level', { value: level });
      const m = you.moment(w, h);
      if (!room.gathered) for (let i = 0; i < 40; i++) room.gather(m);
      room.look('test', m, 0);
      room.print('test', 1, 0, 0);
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    };
    // The very depth at which the numbers change over: 'a' is a hair before it.
    let [a, b] = [0, 1];
    while (b - a > 1e-6) { const mid = (a + b) / 2; if (Y.levelOf(mid)) b = mid; else a = mid; }
    const differ = (p, q) => p.reduce((s, v, i) => s + Math.abs(v - q[i]), 0) / p.length;
    const outside = shot(a, 0);
    return { apart: differ(outside, shot(b, 1)), elsewhere: differ(outside, shot(b + 0.03, 1)) };
  });
  assert.ok(elsewhere > 1.5, `the comparison notices a small step (${elsewhere.toFixed(2)})`);
  assert.ok(apart < elsewhere / 3, `but not the change of rooms (${apart.toFixed(2)} of 255)`);
  assert.deepEqual(page.errors, []);
});

test('every sound can be heard and none is distorted', options, async () => {
  const page = await open({ init: () => { HTMLCanvasElement.prototype.getContext = () => null; } });
  const levels = await page.evaluate(async () => {
    const out = {};
    const sound = new YouAreHere.Sound();
    for (const [name, make] of Object.entries({
      click: (c) => sound.click(c, c.destination, 0),
      tick: (c) => sound.thud(false, 13, c, c.destination, 0),
      boom: (c) => sound.thud(true, 13, c, c.destination, 0),
    })) {
      const c = new OfflineAudioContext(1, 44100 * 1.5, 44100);
      make(c);
      const data = (await c.startRendering()).getChannelData(0);
      out[name] = { peak: data.reduce((m, v) => Math.max(m, Math.abs(v)), 0), end: Math.abs(data.at(-1)) };
    }
    return out;
  });
  for (const [name, { peak, end }] of Object.entries(levels)) assert.ok(peak > 0.08 && peak < 1.6 && end < 0.001, `${name}: ${peak.toFixed(2)}, ends at ${end}`);
  assert.deepEqual(page.errors, []);
});
