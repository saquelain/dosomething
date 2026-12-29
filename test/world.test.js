const test = require('node:test');
const assert = require('node:assert/strict');
const { World, Swamp, WATER, REACH, FULL, BUD_LIFE, METRE } = require('../world.js');
const DT = 1 / 120;
const run = (w, seconds, holding) => { for (let t = 0; t < seconds && w.state !== 'over'; t += DT) w.step(DT, holding); return w; };
const names = (w) => w.events.map((e) => e.name);
/** A frog in the air at a chosen place, in play, with an empty swamp round him. */
function airborne(x, y, vx, vy, hooks = [], pads = []) {
  const w = new World(1);
  w.begin();
  Object.assign(w, { x, y, vx, vy, hook: null, far: x });
  w.swamp.hooks = [...hooks, { id: 999, kind: 'flower', x: 1e7, y: 200, sway: 0, rate: 0, phase: 0 }];
  w.swamp.pads = pads;
  w.swamp.flies = [];
  return w;
}
const hook = (id, kind, x, y, sway = 0) => ({ id, kind, x, y, sway, rate: 1.5, phase: 0 });

test('the same seed makes the same swamp, however it is reached', () => {
  const a = new Swamp(42);
  const b = new Swamp(42);
  a.reachTo(20000);
  for (let x = 0; x <= 20000; x += 777) b.reachTo(x);
  b.reachTo(20000);
  assert.deepEqual(a.hooks, b.hooks);
  assert.deepEqual(a.flies, b.flies);
  assert.notDeepEqual(new Swamp(43).hooks, a.hooks.slice(0, 1).concat(a.hooks[1]));
});

test('levels keep to their limits', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const s = new Swamp(seed);
    s.reachTo(1000 * METRE);
    s.hooks.forEach((h, i) => {
      assert.ok(h.y >= 100 && h.y <= 285, `height ${h.y}`);
      if (!i) return;
      const gap = h.x - s.hooks[i - 1].x;
      assert.ok(gap > 170 && gap < 425, `gap ${gap}`);
      if (i <= 6) assert.equal(h.kind, 'flower', 'nothing tricky at the start');
      if (h.kind !== 'flower') assert.equal(s.hooks[i - 1].kind, 'flower', 'never two tricky ones in a row');
    });
    for (let i = 1; i < s.flies.length; i++) assert.ok(s.flies[i].x > s.flies[i - 1].x - 60);
  }
});

test('he dangles for ever until someone plays', () => {
  const w = run(new World(5), 60, false);
  assert.equal(w.state, 'ready');
  assert.ok(Math.abs(w.x) < 140 && w.y < 400);
});

test('a first tap at any moment never drowns him outright', () => {
  for (let at = 0; at < 4; at += 0.05) {
    const w = run(new World(5), at, false);
    w.begin();
    run(w, 0.06, true);
    run(w, 1.6, false);
    const first = names(w).find((n) => n === 'boing' || n === 'splash');
    assert.equal(first, 'boing', `tapped after ${at.toFixed(2)} s`);
  }
});

test('he holds on while the button is down and flies when it comes up', () => {
  const w = airborne(0, 300, 100, 0, [hook(1, 'flower', 60, 180)]);
  run(w, 0.3, true);
  assert.equal(w.hook.id, 1);
  for (let i = 0; i < 200; i++) {
    w.step(DT, true);
    assert.ok(Math.hypot(w.x - 60, w.y - 180) <= w.length + 0.01, 'the tongue does not stretch');
  }
  w.step(DT, false);
  assert.equal(w.hook, null);
  assert.deepEqual(names(w), ['grab', 'leap']);
});

test('the tongue takes only what it can reach, and prefers what is ahead', () => {
  assert.equal(airborne(0, 300, 0, 0, [hook(1, 'flower', REACH + 5, 300)]).target(), null);
  assert.equal(airborne(0, 300, 0, 0, [hook(1, 'flower', 0, 330)]).target(), null, 'not things below him');
  assert.equal(airborne(0, 300, 0, 0, [hook(1, 'flower', -60, 250), hook(2, 'flower', 120, 200)]).target().id, 2);
  assert.equal(airborne(0, 300, 0, 0, [hook(1, 'flower', -60, 250)]).target().id, 1, 'but behind will do');
});

test('holding early takes hold as soon as something comes in reach', () => {
  const w = airborne(0, 260, 500, -350, [hook(1, 'flower', 420, 180)]);
  w.step(DT, true);
  assert.equal(w.hook, null);
  run(w, 0.6, true);
  assert.equal(w.hook?.id, 1);
});

test('a bud snaps and stays snapped', () => {
  const w = airborne(0, 260, 100, 0, [hook(1, 'bud', 50, 180)]);
  run(w, BUD_LIFE - 0.05, true);
  assert.equal(w.hook.id, 1);
  run(w, 0.1, true);
  assert.equal(w.hook, null);
  assert.ok(names(w).includes('snap'));
  assert.equal(w.target(), null);
});

test('a dragonfly carries him along', () => {
  const w = airborne(0, 260, 0, 0, [hook(1, 'dragonfly', 30, 180, 50)]);
  run(w, 0.2, true);
  assert.equal(w.hook.id, 1);
  const [a] = w.place(w.hook);
  run(w, 0.5, true);
  assert.notEqual(w.place(w.hook)[0], a);
});

test('a lily pad bounces him once and then sinks', () => {
  const w = airborne(0, 500, 100, 300, [], [{ id: 7, x: 30, w: 100 }]);
  run(w, 0.4, false);
  assert.deepEqual(names(w), ['boing']);
  assert.ok(w.vy < 0 && w.vx >= 250);
  Object.assign(w, { x: 30, y: 500, vx: 0, vy: 300 });
  run(w, 1, false);
  assert.equal(w.state, 'over');
});

test('a full belly saves him from the pond, once', () => {
  const w = airborne(0, 500, 100, 300);
  w.belly = FULL;
  run(w, 0.4, false);
  assert.deepEqual(names(w), ['burp']);
  assert.equal(w.belly, 0);
  run(w, 3, false);
  assert.equal(w.state, 'over');
  const x = w.x;
  run(w, 1, true);
  assert.equal(w.x, x, 'nothing moves after the end');
});

test('flies fill him up, each only once', () => {
  const w = airborne(0, 200, 300, 0);
  w.swamp.flies = Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, x: 20 + i * 5, y: 205, phase: 0 }));
  run(w, 0.4, false);
  assert.equal(w.total, 10);
  assert.equal(w.belly, FULL);
});

test('trying things on a copy leaves the game alone', () => {
  const w = airborne(0, 260, 200, 0, [hook(1, 'bud', 50, 180)], [{ id: 1, x: 300, w: 300 }]);
  const before = JSON.stringify([w.x, w.y, w.vx, w.vy, w.time, [...w.snapped], [...w.sunk], w.events]);
  run(w.copy(), 4, true);
  assert.equal(JSON.stringify([w.x, w.y, w.vx, w.vy, w.time, [...w.snapped], [...w.sunk], w.events]), before);
});
