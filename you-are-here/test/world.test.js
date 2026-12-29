const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../you.js');
const { You, Glide, K, CENTRE, LATE, REST, BIG, LIFT, FALL, THUDS, shrink, grow, pathAt, levelOf, inside, marbleAt, pick, suggest } = W;

const close = (a, b, by = 1e-9, why = '') => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${why} ${a} is not ${b}`));
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const run = (you, seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) you.step(1 / 60); return you; };
const still = (depth) => run(new You(depth), 8);
/** The eyes in the room `s` steps in from yours: [place, gaze, is it you]. */
const eyes = (m, s) => [0, 1].map((n) => (s + 4) * 8 + n * 4).filter((i) => m.eyes[i + 3] > 0)
  .map((i) => ({ at: [...m.eyes.slice(i, i + 3)], gaze: [...m.gazes.slice(i, i + 3)], you: m.gazes[i + 3] < 0 }));
const facing = (eye, target) => {
  const to = target.map((v, i) => v - eye.at[i]);
  return to.reduce((sum, v, i) => sum + v * eye.gaze[i], 0) / Math.hypot(...to);
};

test('going into the model and out again leads back to the same spot', () => {
  for (const p of [[0, 0, 0], [1.3, 2.1, -0.7], [-2, 0.4, 1.5]]) close(grow(shrink(p)), p, 1e-12);
  close(shrink(CENTRE), CENTRE, 1e-12, 'the centre stays put');
});

test('the way in looks the same from every step', () => {
  for (let depth = -1.5; depth < 1.5; depth += 0.1) {
    close(shrink(pathAt(depth).at), pathAt(depth + 1).at, 1e-9);
    assert.ok(Math.abs(pathAt(depth + 1).size - pathAt(depth).size * K) < 1e-9);
  }
});

test('you are always in a room and never inside the model on its table', () => {
  for (let depth = -4; depth < 4; depth += 0.013) {
    const at = pathAt(depth - levelOf(depth)).at;
    assert.ok(inside(at), `outside at ${depth}`);
    assert.ok(!inside(grow(at)), `still in the model at ${depth}`);
  }
});

test('three rooms further in, nothing at all is different', () => {
  const here = still(0).moment(800, 600);
  const deep = still(3).moment(800, 600);
  for (const key of ['lamps', 'eyes', 'gazes', 'balls']) close([...here[key]], [...deep[key]], 1e-5, key);
  close(here.camera.at, deep.camera.at, 1e-9);
  close([...here.camera.look], [...deep.camera.look], 1e-6);
});

test('going in and then out brings you back, however often you press', () => {
  const you = still(-0.1);
  you.go(1);
  run(you, 0.3);
  you.go(1);
  run(you, 9);
  assert.ok(Math.abs(you.depth.value - 1.9) < 1e-3);
  you.go(-1);
  you.go(-1);
  run(you, 9);
  assert.ok(Math.abs(you.depth.value + 0.1) < 1e-3);
});

test('things glide to where they should be whatever the frame rate', () => {
  for (const dt of [1 / 240, 1 / 30, 0.1, 2]) {
    const g = new Glide(0, 8);
    g.target = 1;
    for (let t = 0; t < 6; t += dt) { g.step(dt); assert.ok(g.value >= 0 && g.value <= 1.0001); }
    assert.equal(g.value, 1);
  }
});

test('the lamp goes out here first, then further and further away', () => {
  const you = still(0);
  you.flick();
  run(you, LATE.lamp * 2.5);
  const { lamps } = you.moment(800, 600);
  assert.ok(lamps[5] < 0.05 && lamps[4] < 0.2 && lamps[6] < 0.2, 'here and next door');
  assert.ok(lamps[2] > 0.99 && lamps[8] > 0.99, 'not yet three rooms off');
  run(you, 3);
  assert.ok(you.moment(800, 600).lamps.every((v) => v < 0.01));
});

test('exactly one of the eyes is you', () => {
  const m = still(0).moment(800, 600);
  for (let s = -3; s <= 3; s++) {
    const all = eyes(m, s);
    assert.equal(all.length, 1);
    assert.equal(all[0].you, s === 0);
  }
});

test('turn round quickly and the big one is still looking; then it turns too', () => {
  const you = still(0);
  you.lookBehind();
  run(you, 0.8);
  let m = you.moment(800, 600);
  const you_ = shrink(m.camera.at); // where you are, in its room
  assert.ok(facing({ at: m.camera.at, gaze: m.camera.forward }, grow(m.camera.at)) > 0.97, 'you are facing it');
  assert.ok(facing(eyes(m, -1)[0], you_) > 0.95, 'it is facing you');
  run(you, 3);
  m = you.moment(800, 600);
  assert.ok(facing(eyes(m, -1)[0], you_) < -0.5, 'it has turned its back');
});

test('the third time, it does not turn', () => {
  const you = still(0);
  for (let i = 0; i < 3; i++) { if (i) { you.turnBack(); run(you, 4); } you.lookBehind(); run(you, 4); }
  const m = you.moment(800, 600);
  assert.ok(facing(eyes(m, -1)[0], shrink(m.camera.at)) > 0.999, 'it is staring straight at you');
  run(you, 8);
  assert.ok(facing(eyes(you.moment(800, 600), -1)[0], shrink(m.camera.at)) < -0.5, 'in the end it gives up');
});

test('a dropped marble is one marble all the way down', () => {
  let was = marbleAt(0);
  close(was, REST);
  for (let t = 0; t < LIFT + 6; t += 1 / 120) {
    const now = marbleAt(t);
    assert.ok(apart(now, was) < 0.05, `it jumps at ${t}`);
    was = now;
  }
  const end = FALL.track.at(-1);
  assert.ok(Math.abs(end[1] - BIG) < 1e-6, 'it rests on the floor');
  assert.ok(inside(end) && end[2] - BIG > -1.265 && end[0] + BIG < -0.8, 'clear of the cabinet and the table');
});

test('your marble lands in the model before a boulder lands beside you', () => {
  const you = still(0);
  const ball = (s, n) => [...you.moment(800, 600).balls.slice((s + 4) * 12 + n * 4, (s + 4) * 12 + n * 4 + 4)];
  assert.ok(you.drop());
  assert.ok(!you.drop(), 'one at a time');
  const [hit] = THUDS.small[0];
  run(you, hit + 0.1);
  assert.ok(ball(1, 1)[3] > 0 && ball(1, 1)[1] < 1.5, 'it is down in the model');
  assert.equal(ball(0, 1)[3], 0, 'and nothing has come through your ceiling');
  run(you, LATE.marble);
  assert.ok(ball(0, 1)[3] > 0.2 && ball(0, 1)[1] < 1.5, 'now it has');
  run(you, 5);
  close(ball(0, 0), [...REST, W.SMALL], 1e-6, 'and there is a new marble on the table');
  assert.ok(you.drop());
});

test('you can touch the marble, the lamp and the model', () => {
  const { camera } = still(0).moment(1000, 600);
  const spot = (p) => {
    const to = p.map((v, i) => v - camera.at[i]);
    const by = (axis) => to.reduce((s, v, i) => s + v * axis[i], 0);
    return [by(camera.right) / by(camera.forward) / camera.zoom / (1000 / 600), by(camera.up) / by(camera.forward) / camera.zoom];
  };
  const at = (p) => pick(camera, ...spot(p), 1000 / 600);
  assert.equal(at(REST), 'marble');
  assert.equal(at([0.62, 0.77, -0.4]), 'lamp');
  assert.equal(at(shrink([0, 1, 0])), 'model');
  assert.equal(at([-1.36, 0.33, -1.27]), null);
});

test('the picture settles at what the machine can manage, and recovers from a hitch', () => {
  const settle = (perPixel, hitch = false) => {
    let work = { pixels: 260e3, least: 45e3, ceiling: Infinity, poor: false };
    for (let i = 0; i < 400; i++) {
      const time = hitch && i < 2 ? 0.2 : Math.max(1 / 60, work.pixels * perPixel);
      work = { ...work, ...suggest(work, time, true).work };
    }
    return work;
  };
  assert.ok(settle(1e-9).pixels > 1e6, 'a fast one goes all the way up');
  assert.ok(settle(1e-9, true).pixels > 1e6, 'even after a bad start');
  const middling = settle(1e-7);
  assert.ok(middling.pixels * 1e-7 < 0.031 && middling.pixels > 120e3 && !middling.poor);
  const slow = settle(4e-6);
  assert.ok(slow.pixels === 45e3 && slow.poor);
  assert.equal(suggest({ pixels: 2e5, least: 45e3, ceiling: 1e6, poor: false }, 0.05, false).changed, false, 'and a still picture is left alone');
});
