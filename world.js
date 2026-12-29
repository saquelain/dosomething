// The game itself, with no drawing and no browser in it: a frog, things to
// grab, flies, lily pads and a pond. Distances are in "units"; 40 make a metre.
(function () {
  'use strict';

  const WATER = 560; // height of the pond, measured down from the top
  const GRAVITY = 1350;
  const REACH = 255; // how far the tongue goes
  const FROG = 17; // radius
  const FULL = 8; // flies in a full belly
  const METRE = 40;
  const BUD_LIFE = 0.95; // seconds a bud holds before it snaps

  /** A steady pseudo-random number in [0, 1) from whole numbers. */
  function dice(seed, a, b) {
    let h = seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca77);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /** The swamp, made as far ahead as anyone has looked. The same seed is the same swamp. */
  class Swamp {
    constructor(seed) {
      this.seed = seed >>> 0;
      this.hooks = [{ id: 0, kind: 'flower', x: 0, y: 190, sway: 0, rate: 0, phase: 0 }];
      this.flies = [];
      // A long raft of a pad under the start, so that no first tap can drown him.
      this.pads = [{ id: 0, x: 30, w: 380 }];
    }

    reachTo(x) {
      while (this.hooks[this.hooks.length - 1].x < x) this.grow();
    }

    grow() {
      const i = this.hooks.length;
      const last = this.hooks[i - 1];
      const roll = (k) => dice(this.seed, i, k);
      const metres = last.x / METRE;
      const hard = clamp((metres - 12) / 210, 0, 1); // 0 at the start, 1 from about 220 m
      const late = clamp((metres - 222) / 600, 0, 1); // and still a little worse after that
      let gap = 205 + 45 * roll(0) + hard * (55 + 80 * roll(1)) + late * 35;
      if (last.kind === 'bud') gap *= 0.86; // a bud gives no time to build up a swing
      const x = last.x + gap;
      // Heights wander but are always drawn back to the middle.
      const y = clamp(190 + (last.y - 190) * 0.45 + (roll(2) - 0.5) * (110 + 60 * hard), 100, 285);
      let kind = 'flower';
      if (i > 6 && last.kind === 'flower') {
        const r = roll(3);
        if (r < 0.14 + 0.16 * hard) kind = 'dragonfly';
        else if (r < 0.2 + 0.32 * hard) kind = 'bud';
      }
      const fly = kind === 'dragonfly';
      this.hooks.push({
        id: i, kind, x, y, sway: fly ? 34 + 26 * roll(4) : 0, rate: 1.3 + 0.9 * roll(5), phase: roll(6) * 6.283,
      });

      // Flies hang along the line a good jump takes.
      if (i > 1 && roll(7) < 0.72) {
        const n = 3 + (roll(8) < 0.3 ? 1 : 0);
        const lift = 40 + 55 * roll(9);
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          this.flies.push({
            id: `${i}.${k}`, x: last.x + gap * (0.25 + 0.55 * t), y: (last.y + y) / 2 + 150 - lift * 4 * t * (1 - t), phase: roll(20 + k) * 6.283,
          });
        }
      }

      // Lily pads: everywhere at first, then a lucky find.
      if (i < 5 || roll(10) < 0.42 - 0.27 * hard) {
        this.pads.push({ id: i, x: last.x + gap * (0.35 + 0.3 * roll(11)), w: 120 - 34 * hard + 20 * roll(12) });
      }
    }
  }

  class World {
    constructor(seed) {
      this.swamp = new Swamp(seed);
      this.time = 0;
      this.state = 'ready'; // ready: dangling on the first flower; play; over
      this.x = -70;
      this.y = 300;
      this.vx = 120;
      this.vy = 0;
      this.hook = this.swamp.hooks[0];
      this.length = 130;
      this.held = 0; // seconds on this hook
      this.belly = 0;
      this.far = 0; // furthest x so far
      this.eaten = new Set();
      this.sunk = new Map(); // pad id -> when it was used
      this.snapped = new Set();
      this.total = 0; // flies eaten in all
      this.events = [];
      this.swamp.reachTo(2000);
    }

    /** A copy to try things out on. The swamp is shared, since play never changes it. */
    copy() {
      const w = Object.assign(Object.create(World.prototype), this);
      w.eaten = new Set(this.eaten);
      w.sunk = new Map(this.sunk);
      w.snapped = new Set(this.snapped);
      w.events = null;
      return w;
    }

    get metres() {
      return Math.max(0, Math.floor(this.far / METRE));
    }

    tell(name, detail) {
      if (this.events) this.events.push({ name, x: this.x, y: this.y, ...detail });
    }

    /** Where a hook is now: dragonflies hover to and fro. */
    place(hook) {
      const s = this.time * hook.rate + hook.phase;
      return hook.sway ? [hook.x + Math.sin(s) * hook.sway, hook.y + Math.sin(s * 2) * hook.sway * 0.22] : [hook.x, hook.y];
    }

    /** What the tongue would take hold of if it went out now. */
    target() {
      let best = null;
      let bestCost = Infinity;
      const { hooks } = this.swamp;
      for (let i = this.near(); i < hooks.length; i++) {
        const hook = hooks[i];
        if (hook.x > this.x + REACH + 80) break;
        if (this.snapped.has(hook.id)) continue;
        const [hx, hy] = this.place(hook);
        const dx = hx - this.x;
        const dy = hy - this.y;
        const d = Math.hypot(dx, dy);
        if (d > REACH || dy > 10 || dx < -130) continue;
        // Ahead beats behind by a long way.
        const cost = d - dx * 0.9 + (dx < -20 ? 300 : 0);
        if (cost < bestCost) { best = hook; bestCost = cost; }
      }
      return best;
    }

    /** Index of the first hook that could still matter. */
    near() {
      const { hooks } = this.swamp;
      let i = Math.min(hooks.length - 1, this.cursor || 0);
      while (i > 0 && hooks[i].x > this.x - 260) i--;
      while (i < hooks.length - 1 && hooks[i].x < this.x - 260) i++;
      this.cursor = i;
      return i;
    }

    /** Move the world on by dt seconds. `holding` is the one button. */
    step(dt, holding) {
      if (this.state === 'over') return;
      this.time += dt;
      if (this.state === 'ready') holding = true;
      this.swamp.reachTo(this.x + 2000);

      if (this.hook && !holding) this.letGo();
      else if (!this.hook && holding) this.grab();

      this.vy += GRAVITY * dt;
      if (this.hook) this.swing(dt);
      const speed = Math.hypot(this.vx, this.vy);
      if (speed > 980) { this.vx *= 980 / speed; this.vy *= 980 / speed; }
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.hook) this.tether(dt);

      this.eat();
      this.land();
      if (this.x > this.far) this.far = this.x;
    }

    /** The button went down for the first time: the frog is yours. */
    begin() {
      if (this.state === 'ready') this.state = 'play';
    }

    grab() {
      const hook = this.target();
      if (!hook) return;
      const [hx, hy] = this.place(hook);
      this.hook = hook;
      this.lastKind = hook.kind;
      this.held = 0;
      this.length = Math.max(60, Math.hypot(hx - this.x, hy - this.y));
      this.tell('grab', { kind: hook.kind });
    }

    letGo() {
      const hook = this.hook;
      this.hook = null;
      // A little kick, so that letting go on the way up feels like a leap.
      if (this.vx > 0 && this.vy < 0) { this.vx *= 1.05; this.vy = this.vy * 1.05 - 45; }
      this.tell('leap', { kind: hook.kind, speed: Math.hypot(this.vx, this.vy) });
    }

    swing(dt) {
      this.held += dt;
      if (this.hook.kind === 'bud' && this.held > BUD_LIFE) {
        this.snapped.add(this.hook.id);
        this.tell('snap', { at: this.place(this.hook) });
        this.hook = null;
        return;
      }
      // He kicks his legs: push along the swing, forwards only.
      const [hx, hy] = this.place(this.hook);
      const rx = this.x - hx;
      const ry = this.y - hy;
      const r = Math.hypot(rx, ry) || 1;
      if (ry > 0 && this.vx > -40 && this.state !== 'ready') {
        this.vx += (ry / r) * 420 * dt;
        this.vy += (-rx / r) * 420 * dt;
      }
    }

    /** Keep him at the end of his tongue, which pulls in as it holds. */
    tether(dt) {
      const [hx, hy] = this.place(this.hook);
      const reel = this.state === 'ready' ? 0 : 105;
      this.length = Math.max(88, this.length - reel * dt);
      const rx = this.x - hx;
      const ry = this.y - hy;
      const r = Math.hypot(rx, ry) || 1;
      if (r <= this.length) return;
      this.x = hx + (rx / r) * this.length;
      this.y = hy + (ry / r) * this.length;
      const out = (this.vx * rx + this.vy * ry) / r;
      if (out > 0) { this.vx -= (out * rx) / r; this.vy -= (out * ry) / r; }
    }

    eat() {
      if (!this.events && !this.hungry) return; // trial copies skip the flies
      const reach = FROG + 15 + this.belly;
      for (const fly of this.swamp.flies) {
        if (fly.x < this.x - 60) continue;
        if (fly.x > this.x + 60) break;
        if (this.eaten.has(fly.id) || Math.hypot(fly.x - this.x, fly.y - this.y) > reach) continue;
        this.eaten.add(fly.id);
        this.total += 1;
        this.belly = Math.min(FULL, this.belly + 1);
        this.tell('gulp', { fx: fly.x, fy: fly.y, belly: this.belly });
      }
    }

    land() {
      if (this.y < WATER - 12 || this.vy <= 0) return;
      for (const pad of this.swamp.pads) {
        if (pad.x > this.x + 200) break;
        if (this.sunk.has(pad.id) || Math.abs(pad.x - this.x) > pad.w / 2 + 12) continue;
        this.sunk.set(pad.id, this.time);
        this.bounce(690);
        this.tell('boing', { pad: pad.id });
        return;
      }
      if (this.y < WATER + 8) return;
      if (this.belly >= FULL) {
        this.belly = 0;
        this.bounce(850);
        this.tell('burp');
        return;
      }
      this.state = 'over';
      this.hook = null;
      this.tell('splash', { speed: this.vy });
    }

    bounce(speed) {
      this.hook = null;
      this.y = Math.min(this.y, WATER - 12);
      this.vy = -speed;
      this.vx = clamp(this.vx, 250, 520);
    }
  }

  const api = { World, Swamp, dice, clamp, WATER, REACH, FROG, FULL, METRE, BUD_LIFE };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.TongueTied = api;
})();
