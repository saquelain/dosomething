// Plays the page in a real browser. Needs Playwright; skipped without it.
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
test.before(async () => { if (chromium) browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); });
test.after(async () => { await browser?.close(); });

async function open(settings = {}, init) {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 }, ...settings });
  await context.route(/^https?:/, (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  if (init) await page.addInitScript(init);
  await page.goto(url);
  return page;
}
const look = (page) => page.evaluate(() => {
  const { world, holding } = TongueTied.game;
  return { state: world.state, metres: world.metres, hooked: Boolean(world.hook), holding, x: world.x };
});
const drown = async (page) => {
  await page.evaluate(() => Object.assign(TongueTied.game.world, { hook: null, x: 99999, y: 540, vy: 400, far: 12.4 * 40 }));
  await page.waitForSelector('#result:not([hidden])');
};

test('mouse: press, swing, let go, fall, go again', options, async () => {
  const page = await open();
  assert.equal((await look(page)).state, 'ready');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  assert.deepEqual([(await look(page)).state, (await look(page)).hooked], ['play', true]);
  assert.ok(await page.isHidden('#title'));
  await page.mouse.up();
  await page.waitForFunction(() => !TongueTied.game.world.hook);
  await page.evaluate(() => { TongueTied.game.world.swamp.pads.length = 0; Object.assign(TongueTied.game.world, { y: 545, vy: 400, vx: 0, hook: null, far: 500 }); });
  await page.waitForSelector('#result:not([hidden])');
  assert.equal(await page.textContent('#how-far'), '12 m');
  assert.match(await page.textContent('#verdict'), /one to beat/);
  await page.mouse.down();
  assert.equal((await look(page)).state, 'play', 'one press starts the next run');
  assert.ok(await page.isHidden('#result'));
  await page.mouse.up();
  await page.reload();
  assert.equal(await page.textContent('#best'), 'Best 12 m');
  assert.deepEqual(page.errors, []);
});

test('keyboard and touch are the same one button', options, async () => {
  const page = await open();
  await page.keyboard.down('Space');
  assert.deepEqual([(await look(page)).state, (await look(page)).holding], ['play', true]);
  await page.keyboard.up('Space');
  assert.equal((await look(page)).holding, false);
  const phone = await open({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
  const cdp = await phone.context().newCDPSession(phone);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
  await touch('touchStart', [100, 500, 0]);
  await touch('touchMove', [140, 300, 0]);
  assert.deepEqual([(await look(phone)).state, (await look(phone)).holding], ['play', true]);
  await touch('touchEnd');
  assert.equal((await look(phone)).holding, false);
  assert.deepEqual(await phone.evaluate(() => [scrollX, scrollY, document.documentElement.scrollWidth]), [0, 0, 360]);
  assert.deepEqual([...page.errors, ...phone.errors], []);
});

test('inside a sandboxed frame, a click brings the keyboard too', options, async () => {
  const page = await open();
  // Sandboxed frames may not load file: scripts, so answer for a made-up site instead.
  await page.route('http://swamp.test/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    return name === 'outer'
      ? route.fulfill({ contentType: 'text/html', body: '<iframe sandbox="allow-scripts" src="/index.html" style="width:800px;height:500px"></iframe>' })
      : route.fulfill({ path: join(__dirname, '..', name) });
  });
  await page.goto('http://swamp.test/outer');
  const frame = await (await page.waitForSelector('iframe')).contentFrame();
  await frame.waitForFunction(() => globalThis.TongueTied?.game);
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.up();
  assert.equal((await look(frame)).holding, false);
  await page.keyboard.down('Space');
  assert.equal((await look(frame)).holding, true);
  assert.deepEqual(page.errors, []);
});

test('it pauses when you look away and carries on when you tap', options, async () => {
  const page = await open();
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.evaluate(() => dispatchEvent(new Event('blur')));
  assert.ok(await page.isVisible('#paused'));
  const { x } = await look(page);
  await page.waitForTimeout(150);
  assert.equal((await look(page)).x, x);
  await page.mouse.up();
  await page.mouse.down();
  assert.ok(await page.isHidden('#paused'));
  await page.waitForFunction((was) => TongueTied.game.world.x !== was, x);
  assert.deepEqual(page.errors, []);
});

test('the sound button is not the game button, and is remembered', options, async () => {
  const page = await open();
  await page.click('#mute');
  assert.equal((await look(page)).state, 'ready');
  assert.equal(await page.textContent('#mute'), 'Sound off');
  await page.reload();
  assert.equal(await page.textContent('#mute'), 'Sound off');
  assert.deepEqual(page.errors, []);
});

test('it plays with storage and sound both blocked', options, async () => {
  const page = await open({}, () => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
    window.AudioContext = class { constructor() { throw new Error('blocked'); } };
  });
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.up();
  await drown(page);
  assert.deepEqual(page.errors, []);
});

test('every sound can be heard and none is distorted', options, async () => {
  const page = await open();
  const levels = await page.evaluate(async () => {
    const out = {};
    for (const [name, detail] of [['grab'], ['leap', { speed: 700 }], ['gulp', { belly: 1 }], ['gulp', { belly: 8 }], ['boing'], ['snap'], ['burp'], ['splash'], ['best']]) {
      const ctx = new OfflineAudioContext(1, 44100, 44100);
      TongueTied.playSound(ctx, ctx.destination, name, detail);
      const data = (await ctx.startRendering()).getChannelData(0);
      let peak = 0;
      let sum = 0;
      let heard = 0;
      for (const v of data) { peak = Math.max(peak, Math.abs(v)); sum += v * v; if (Math.abs(v) > 0.01) heard++; }
      out[name + (detail?.belly || '')] = { peak, heard: heard / 44100, end: Math.abs(data[data.length - 1]), power: Math.sqrt(sum / data.length) };
    }
    return out;
  });
  for (const [name, l] of Object.entries(levels)) {
    assert.ok(l.peak > 0.08 && l.peak < 1, `${name} peaks at ${l.peak.toFixed(2)}`);
    assert.ok(l.heard > 0.02, `${name} lasts ${l.heard.toFixed(3)} s`);
    assert.ok(l.end < 0.001, `${name} stops`);
  }
});

test('it draws fast enough at every time of day', options, async () => {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  const ms = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const p = new TongueTied.Painter(canvas, false);
    p.resize(1280, 720, 1);
    const w = new TongueTied.World(9);
    const times = [];
    for (const m of [0, 100, 200, 350, 480]) {
      w.x = w.far = m * 40;
      w.hook = null;
      w.swamp.reachTo(w.x + 3000);
      p.reset();
      p.tick(0.01, w);
      // The fastest of a few batches: other work on the machine only ever adds time.
      let quickest = Infinity;
      for (let batch = 0; batch < 8; batch++) {
        const t = performance.now();
        for (let i = 0; i < 5; i++) { p.draw(w, { best: 90, coach: 'Hold!' }); p.ctx.getImageData(0, 0, 1, 1); }
        quickest = Math.min(quickest, (performance.now() - t) / 5);
      }
      times.push(quickest);
    }
    return Math.max(...times);
  });
  assert.ok(ms < 12, `${ms.toFixed(1)} ms a frame`);
});
