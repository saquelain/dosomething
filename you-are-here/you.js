// You, and all the other yous: where everything is at one moment, in every copy
// of the room. What you do reaches the other copies a little late, and later
// still the further off they are, which is why you can catch the big one looking.
(function () {
  'use strict';

  const W = globalThis.YouAreHere || require('./world.js');
  const { K, LOW, HIGH, LAMP, REST, SMALL, BIG, LIFT, FALL, pathAt, levelOf, facing, grow, unspin, marbleAt, Memory } = W;

  const LATE = { eye: 1.05, lamp: 0.28, marble: 0.9 };
  const NEXT_MARBLE = 3.4; // seconds before there is another to drop
  const ease = (f) => { const x = Math.min(1, Math.max(0, f)); return x * x * (3 - 2 * x); };

  /** A value that follows its target the way a hand would move it. */
  class Glide {
    constructor(value, speed) { this.value = this.target = value; this.rate = 0; this.speed = speed; }
    step(dt) {
      // Critically damped, solved exactly, so any dt is safe.
      const { speed: w } = this;
      const x = this.value - this.target;
      const b = this.rate + w * x;
      const e = Math.exp(-w * dt);
      this.value = this.target + (x + b * dt) * e;
      this.rate = (this.rate - w * b * dt) * e;
      if (Math.abs(this.value - this.target) < 1e-5 && Math.abs(this.rate) < 1e-4) { this.value = this.target; this.rate = 0; }
    }
    jump(value) { this.value = this.target = value; this.rate = 0; }
  }

  class You {
    constructor(depth = 0) {
      this.time = 0;
      this.home = depth; // where between two whole steps you come to rest
      this.depth = new Glide(depth, 2.7);
      this.yaw = new Glide(0, 8);
      this.pitch = new Glide(0, 8);
      this.on = new Glide(1, 16);
      this.behind = false;
      this.looks = 0; // times you have looked behind you
      this.stare = [0, 0]; // from and until when the big one will not look away
      this.drops = [];
      this.was = new Memory([depth, 0, 0]);
      this.lit = new Memory([1]);
    }

    get level() { return levelOf(this.depth.value); }

    go(steps) {
      this.depth.target = Math.round(this.depth.target - this.home) + steps + this.home;
      if (this.behind) this.turnBack();
    }

    /** Turn round to face the big one, wherever it is standing. */
    lookBehind() {
      this.behind = true;
      this.looks += 1;
      this.yaw.speed = this.pitch.speed = 8;
      if (this.looks === 3) this.stare = [this.time, this.time + 7];
      this.aimBehind();
    }

    aimBehind() {
      const here = pathAt(this.depth.value - this.level);
      const there = grow(here.at);
      const [x, y, z] = there.map((v, i) => v - here.at[i]);
      const yaw = Math.atan2(x, z) - here.yaw;
      this.yaw.target = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      this.pitch.target = Math.atan2(y, Math.hypot(x, z)) - here.pitch - 0.12;
    }

    turnBack() {
      this.behind = false;
      this.yaw.speed = this.pitch.speed = 5;
      this.yaw.target = this.pitch.target = 0;
    }

    glance(yaw, pitch) { this.yaw.target = yaw; this.pitch.target = pitch; }

    turnBy(yaw, pitch) {
      this.behind = false;
      const here = pathAt(this.depth.value - this.level);
      const up = Math.min(1.45, Math.max(-1.45, here.pitch + this.pitch.target + pitch)) - here.pitch;
      this.yaw.speed = this.pitch.speed = 22;
      this.yaw.target += yaw;
      this.pitch.target = up;
    }

    flick() { this.on.target = this.on.target ? 0 : 1; }

    get canDrop() { return !this.drops.length || this.time - this.drops.at(-1) > NEXT_MARBLE + 0.6; }
    drop() {
      if (!this.canDrop) return false;
      this.drops.push(this.time);
      if (this.drops.length > 6) this.drops.shift();
      return true;
    }

    step(dt) {
      this.time += dt;
      this.depth.step(dt);
      this.on.step(dt);
      if (this.behind) this.aimBehind();
      this.yaw.step(dt);
      this.pitch.step(dt);
      this.was.put(this.time, [this.depth.value, this.yaw.value, this.pitch.value]);
      this.lit.put(this.time, [this.on.value]);
    }

    /** Anything still on its way to some other copy of the room? */
    get settled() {
      const last = this.drops.at(-1);
      return last === undefined || this.time - last > 11;
    }

    /** Everything the painter needs to know. */
    moment(width, height) {
      const { time } = this;
      const [depth] = [this.depth.value];
      const level = this.level;
      const lamps = new Float32Array(11);
      for (let s = -5; s <= 5; s++) lamps[s + 5] = this.lit.at(time - LATE.lamp * Math.abs(s))[0];

      const eyes = new Float32Array(72);
      const gazes = new Float32Array(72);
      const staring = ease((time - this.stare[0]) / 0.1) * (1 - ease((time - this.stare[1]) / 0.8));
      for (let s = -4; s <= 4; s++) {
        let slot = 0;
        for (const c of [s, s - 1, s + 1, s - 2, s + 2]) {
          if (slot === 2) break;
          const [d, y, p] = this.was.at(time - LATE.eye * Math.abs(c));
          const place = pathAt(d + c - level - s);
          const near = place.at.every((v, i) => v > LOW[i] - place.size && v < HIGH[i] + place.size);
          const deep = grow(place.at);
          const gone = deep.every((v, i) => v > LOW[i] + place.size / K && v < HIGH[i] - place.size / K);
          if (!near || gone) continue;
          let gaze = facing(place.yaw + y, place.pitch + p);
          if (c === -1 && staring > 0) {
            // It keeps its eye on you.
            const me = pathAt(depth - level - s).at;
            const to = me.map((v, i) => v - place.at[i]);
            const n = Math.hypot(...to) || 1;
            gaze = gaze.map((v, i) => v + (to[i] / n - v) * staring);
          }
          const n = Math.hypot(...gaze) || 1;
          const pupil = 0.50 - 0.20 * lamps[Math.max(-5, s - 1) + 5] - (c === -1 ? 0.10 * staring : 0);
          const at = (s + 4) * 8 + slot * 4;
          eyes.set([...place.at, place.size], at);
          gazes.set([...gaze.map((v) => v / n), c === 0 ? -pupil : pupil], at);
          slot += 1;
        }
      }

      const balls = new Float32Array(108);
      const dropped = (c) => {
        const t = time - LATE.marble * Math.abs(c);
        const past = this.drops.filter((d) => d <= t);
        return { since: past.length ? t - past.at(-1) : null, before: past.length > 1 };
      };
      for (let s = -4; s <= 4; s++) {
        const at = (s + 4) * 12;
        const mine = dropped(s);
        if (mine.since === null) balls.set([...REST, SMALL], at);
        else if (mine.since < LIFT + 0.9) balls.set([...marbleAt(mine.since), SMALL], at);
        else if (mine.since > NEXT_MARBLE) balls.set([...REST, SMALL * ease((mine.since - NEXT_MARBLE) / 0.4)], at);
        const above = dropped(s - 1);
        if (above.since !== null) {
          if (above.since >= LIFT) balls.set([...grow(marbleAt(above.since)), BIG], at + 4);
          if (above.before && above.since < 0.4) balls.set([...FALL.track.at(-1), BIG * (1 - ease(above.since / 0.4))], at + 8);
        }
      }

      const here = pathAt(depth - level);
      const forward = facing(here.yaw + this.yaw.value, here.pitch + this.pitch.value);
      const flat = Math.hypot(forward[0], forward[2]);
      const right = [-forward[2] / flat, 0, forward[0] / flat];
      const up = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
      const tall = height > width;
      const away = Math.min(1, Math.hypot(this.yaw.value, this.pitch.value) / 1.2);
      const giant = grow(here.at);
      const camera = {
        at: here.at,
        look: new Float32Array([...right, ...up, ...forward]),
        forward, right, up,
        zoom: Math.tan(((tall ? 70 : 47) / 2) * (Math.PI / 180)),
        lens: here.d * 0.0045,
        focus: here.d * (1 - away) + away * Math.hypot(...giant.map((v, i) => v - here.at[i])),
      };
      return { lamps, eyes, gazes, balls, camera, level };
    }
  }

  /** What is under a spot on the screen (-1..1 each way, up being positive). */
  function pick(camera, across, up, aspect) {
    const d = camera.forward.map((v, i) => v + camera.right[i] * across * camera.zoom * aspect + camera.up[i] * up * camera.zoom);
    const n = Math.hypot(...d);
    const ray = d.map((v) => v / n);
    const miss = (p) => {
      const to = p.map((v, i) => v - camera.at[i]);
      const along = to.reduce((s, v, i) => s + v * ray[i], 0);
      return along < 0 ? Infinity : Math.hypot(...to.map((v, i) => v - ray[i] * along));
    };
    if (miss(REST) < 0.075) return 'marble';
    const lamp = (f, g) => [LAMP, [0.6, 1.43, -0.17], [0.76, 1.24, -0.38], [0.69, 1, -0.39], [0.62, 0.77, -0.4]].some((p, i) => miss(f(p)) < (i ? 0.06 : 0.14) * g);
    if (lamp((p) => p, 1) || lamp(grow, 1 / K)) return 'lamp';
    const o = grow(camera.at);
    const r = unspin(ray);
    let near = 0;
    let far = Infinity;
    for (let i = 0; i < 3; i++) {
      const a = (LOW[i] - o[i]) / r[i];
      const b = (HIGH[i] - o[i]) / r[i];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    return near > 0 && near < far ? 'model' : null;
  }

  /**
   * How much to paint, given how long a frame has been taking. While nothing
   * moves (`busy` false) the size is left alone unless it is far too slow,
   * because a change would throw away the picture being polished.
   */
  function suggest({ pixels, least, ceiling, poor }, each, busy) {
    const was = pixels;
    if (each > (busy ? 0.030 : 0.080)) {
      if (was === least && each > 0.05) poor = true;
      pixels = Math.max(least, was * (each > 0.06 ? 0.5 : 0.75));
      ceiling = was;
    } else if (busy && each < 0.0185) {
      // Try a little more, but come back only slowly to what was once too much.
      if (was * 1.3 < ceiling) pixels = Math.min(1.2e6, was * 1.3);
      else ceiling *= 1.08;
      if (pixels > least * 2) poor = false;
    }
    return { work: { pixels, ceiling, poor }, changed: pixels !== was };
  }

  /** When, after a drop, the thuds come: in the model, and then around you. */
  const THUDS = {
    small: FALL.hits.map(([t, v]) => [LIFT + t, v]),
    big: FALL.hits.map(([t, v]) => [LATE.marble + LIFT + t, v]),
  };

  Object.assign(W, { You, Glide, LATE, THUDS, pick, suggest });
  if (typeof module !== 'undefined') module.exports = W;
})();
