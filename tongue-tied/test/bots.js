// Two players for testing. The planner looks ahead and shows what is possible.
// The fumbler follows a simple rule with bad timing, as people do.
const { World, dice, METRE } = require('../world.js');

const DT = 1 / 60;

/** Run a copy on for a while with the button up or down. */
function run(w, seconds, holding) {
  for (let t = 0; t < seconds; t += DT) w.step(DT, holding);
}

/** How good a place is this to be in the air? */
function worth(w) {
  if (w.state === 'over') return -1e6 + w.x;
  const next = w.target();
  return w.x + (next && next.x > w.x - 20 ? 260 : 0) - Math.max(0, w.y - 430) * 3 + Math.min(0, w.vx) * 0.5;
}

/** Try a wait and then a hold on a copy of the world; say how well it can end. */
function outcome(world, wait, hold, deep) {
  const w = world.copy();
  run(w, wait, false);
  run(w, hold, true);
  if (!deep) { run(w, 0.45, false); return worth(w); }
  // Look one swing further: is there any good way on from here?
  let best = -Infinity;
  for (const rest of [0.05, 0.25, 0.45]) {
    const mid = w.copy();
    run(mid, rest, false);
    if (mid.state === 'over') break;
    for (const next of [0.35, 0.6, 0.85]) {
      const end = mid.copy();
      run(end, next, true);
      run(end, 0.4, false);
      best = Math.max(best, worth(end));
    }
  }
  return best;
}

function planner(world, metres, maxSeconds = 240) {
  world.begin();
  let wait = 0;
  let hold = 0.3;
  let since = 1;
  while (world.state !== 'over' && world.metres < metres && world.time < maxSeconds) {
    if (since >= 0.1) {
      since = 0;
      const plans = [];
      for (const a of world.hook ? [0] : [0, 0.1, 0.2, 0.35, 0.5]) {
        for (let b = 0; b <= 1.3; b += 0.1) plans.push({ a, b, v: outcome(world, a, b) });
      }
      // Think harder about the few that look best.
      plans.sort((p, q) => q.v - p.v);
      let best = -Infinity;
      for (const p of plans.slice(0, 6)) {
        const v = outcome(world, p.a, p.b, true);
        if (v > best) { best = v; wait = p.a; hold = p.b; }
      }
    }
    const holding = wait <= 0 && hold > 0;
    world.step(DT, holding);
    if (wait > 0) wait -= DT; else hold -= DT;
    since += DT;
  }
  return world;
}

/** `slop` is the spread of the timing error, in seconds. */
function fumbler(world, slop, seed, maxSeconds = 240) {
  world.begin();
  let holding = true;
  let due = null; // when the change of mind reaches the finger
  let n = 0;
  while (world.state !== 'over' && world.time < maxSeconds) {
    let want = holding;
    if (world.hook) {
      const [hx] = world.place(world.hook);
      if (world.x > hx + 45 && world.vy < -60) want = false;
    } else if (world.target() && world.vy > -120) want = true;
    if (!world.hook && holding && !world.target()) want = holding;
    if (want !== holding && due === null) due = world.time + (dice(seed, n++, 1) + dice(seed, n, 2)) * slop;
    if (due !== null && world.time >= due) { holding = !holding; due = null; }
    world.step(DT, holding);
  }
  return world;
}

module.exports = { planner, fumbler, World, METRE, DT };
