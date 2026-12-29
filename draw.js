// Painting. Everything is drawn with canvas shapes; there are no image files.
(function () {
  'use strict';

  const { WATER, FROG, FULL, METRE, BUD_LIFE, dice, clamp } = globalThis.TongueTied;
  const TAU = Math.PI * 2;

  // The day goes round as he travels: one entry about every 130 metres.
  const DAY = [
    { top: '#7fd3e6', low: '#fff1c2', orb: '#fff7d6', far: '#a9d8b8', mid: '#5fae86', near: '#2c7a5c', leaf: '#1c5a45', pond: '#2f8f8c', deep: '#125257', shine: '#c9f5e2', night: 0 },
    { top: '#ff9d5c', low: '#ffe39a', orb: '#fff3b8', far: '#e8b070', mid: '#b06a4a', near: '#6e3b3d', leaf: '#47282f', pond: '#c46a52', deep: '#5b2a3a', shine: '#ffe0a0', night: 0.15 },
    { top: '#4a2f86', low: '#ff7f8e', orb: '#ffd0a8', far: '#a65a90', mid: '#6b3a7c', near: '#3e2360', leaf: '#281745', pond: '#7a3f86', deep: '#2a1650', shine: '#ffb3b0', night: 0.55 },
    { top: '#0c1a48', low: '#2f5f92', orb: '#f4f6ff', far: '#2b5686', mid: '#1c3d68', near: '#12294c', leaf: '#0a1935', pond: '#1c4a72', deep: '#08142e', shine: '#9cc8f2', night: 1 },
  ];
  const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const DAYS = DAY.map((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? parse(v) : v])));

  function lightAt(metres) {
    const t = metres / 130;
    const i = Math.floor(t);
    // Hold each time of day for a while, then change over the last third.
    const f = clamp((t - i - 0.62) / 0.38, 0, 1);
    const s = f * f * (3 - 2 * f);
    const a = DAYS[i % 4];
    const b = DAYS[(i + 1) % 4];
    const out = {};
    for (const k of Object.keys(a)) {
      out[k] = k === 'night' ? a[k] + (b[k] - a[k]) * s
        : `rgb(${a[k].map((v, n) => Math.round(v + (b[k][n] - v) * s)).join(',')})`;
    }
    return out;
  }

  class Painter {
    constructor(canvas, calm) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.calm = calm;
      this.reset();
    }

    reset() {
      this.camera = null;
      this.lift = 0;
      this.bits = [];
      this.words = [];
      this.rings = [];
      this.angle = 0;
      this.squash = 0;
      this.shake = 0;
      this.tongue = null; // the tongue on its way back in
      this.blink = 0;
    }

    resize(w, h, ratio) {
      this.ratio = ratio;
      this.canvas.width = Math.round(w * ratio);
      this.canvas.height = Math.round(h * ratio);
      // Always show enough of what is coming, on tall screens too.
      this.high = Math.max(640, (490 * h) / w);
      this.scale = h / this.high;
      this.wide = w / this.scale;
      this.top = -(this.high - 640) * 0.42;
    }

    /** Turn what happened in the world into splashes and words. */
    react(events) {
      for (const e of events) {
        if (e.name === 'gulp') {
          this.squash = -0.25;
          this.burst(e.fx, e.fy, 5, 90, '#ffe66b', 3);
          this.words.push({ text: e.belly === FULL ? 'Full!' : `+${e.belly}`, x: e.fx, y: e.fy - 14, age: 0, big: e.belly === FULL });
        } else if (e.name === 'boing') {
          this.squash = 0.5;
          this.burst(e.x, WATER, 8, 160, 'water', 4);
          this.rings.push({ x: e.x, age: 0, size: 70 });
        } else if (e.name === 'burp') {
          this.squash = 0.6;
          this.shake = 9;
          this.words.push({ text: 'BUUURP', x: e.x, y: e.y - 50, age: 0, big: true });
          this.burst(e.x, WATER, 26, 380, 'water', 6);
          this.burst(e.x, WATER - 10, 12, 220, '#c8f06a', 7);
          this.rings.push({ x: e.x, age: 0, size: 140 });
        } else if (e.name === 'splash') {
          this.shake = 7;
          this.burst(e.x, WATER, 30, 340, 'water', 6);
          for (let i = 0; i < 3; i++) this.rings.push({ x: e.x, age: -i * 0.16, size: 120 });
        } else if (e.name === 'snap') {
          this.burst(e.at[0], e.at[1], 12, 170, '#ff86b3', 5);
        } else if (e.name === 'leap') {
          this.tongue = { x: this.tip[0], y: this.tip[1], age: 0 };
        } else if (e.name === 'grab') {
          this.squash = -0.35;
          this.tongue = null;
        }
      }
    }

    burst(x, y, n, speed, colour, size) {
      for (let i = 0; i < n; i++) {
        const a = -Math.PI * (0.1 + 0.8 * Math.random());
        const v = speed * (0.4 + 0.8 * Math.random());
        this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.45 + 0.4 * Math.random(), colour, size: size * (0.6 + 0.7 * Math.random()) });
      }
    }

    tick(dt, world) {
      const want = world.x + clamp(world.vx, -200, 600) * 0.1 - this.wide * 0.3;
      this.camera = this.camera === null ? want : this.camera + (want - this.camera) * (1 - Math.exp(-7 * dt));
      const up = Math.min(0, world.y - 70 - this.top);
      this.lift += (up - this.lift) * (1 - Math.exp(-6 * dt));
      this.squash *= Math.exp(-9 * dt);
      this.shake = this.calm ? 0 : this.shake * Math.exp(-7 * dt);
      this.blink = (this.blink + dt) % 3.1;
      for (const b of this.bits) { b.age += dt; b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; }
      this.bits = this.bits.filter((b) => b.age < b.life && b.y < WATER + 30);
      for (const w of this.words) { w.age += dt; w.y -= 46 * dt; }
      this.words = this.words.filter((w) => w.age < (w.big ? 1.3 : 0.7));
      for (const r of this.rings) r.age += dt;
      this.rings = this.rings.filter((r) => r.age < 1.1);
      if (this.tongue && (this.tongue.age += dt) > 0.12) this.tongue = null;

      let lean;
      if (world.hook) {
        const [hx, hy] = world.place(world.hook);
        lean = Math.atan2(hx - world.x, world.y - hy);
        this.tip = [hx, hy];
      } else {
        lean = clamp(world.vx / 900, -0.6, 0.9) * (world.vy < 0 ? 0.9 : 1.5);
      }
      this.angle += (lean - this.angle) * (1 - Math.exp(-14 * dt));
    }

    draw(world, extra) {
      const { ctx, ratio, scale } = this;
      const light = lightAt(Math.max(0, world.far / METRE));
      this.light = light;
      const jolt = this.shake > 0.3 ? [Math.sin(world.time * 91) * this.shake, Math.cos(world.time * 77) * this.shake * 0.6] : [0, 0];
      const k = scale * ratio;
      const paint = (parallax) => ctx.setTransform(k, 0, 0, k, (-this.camera * parallax + jolt[0]) * k, (-this.top - this.lift + jolt[1]) * k);

      ctx.setTransform(k, 0, 0, k, 0, 0);
      this.sky(light, world);
      paint(0);
      this.trees(0.12, light.far, WATER - 150, 210, 5, light);
      this.trees(0.3, light.mid, WATER - 60, 170, 6, light);
      this.reeds(0.55, light.near, 95, 7);
      this.pond(light, world);
      paint(1);
      this.pads(world, light);
      this.signs(world, extra);
      this.hooks(world, light);
      this.flies(world, light);
      this.splashes(light);
      if (world.state === 'over') this.sulk(world, light);
      else this.frog(world);
      this.speech(extra, world);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      this.canopy(light);
    }

    sky(light, world) {
      const { ctx, wide, high } = this;
      const g = ctx.createLinearGradient(0, 0, 0, high * 0.72);
      g.addColorStop(0, light.top);
      g.addColorStop(1, light.low);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, wide, high);
      if (light.night > 0.4) {
        ctx.fillStyle = '#fff';
        for (let i = 0; i < 60; i++) {
          ctx.globalAlpha = (light.night - 0.4) * (0.5 + 0.5 * Math.sin(world.time * 2 + i));
          const r = 0.8 + dice(3, i, 3) * 1.2;
          ctx.fillRect(dice(3, i, 1) * wide, dice(3, i, 2) * high * 0.5, r, r);
        }
        ctx.globalAlpha = 1;
      }
      // Sun or moon, sitting low so that it lights the pond.
      const x = wide * 0.72;
      const y = high * 0.33;
      ctx.fillStyle = light.orb;
      ctx.globalAlpha = 0.25;
      ctx.beginPath(); ctx.arc(x, y, 92, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(x, y, 62, 0, TAU); ctx.fill();
      if (light.night > 0.5) {
        ctx.globalAlpha = (light.night - 0.5) * 0.35;
        ctx.fillStyle = light.low;
        for (const [a, b, r] of [[-18, -14, 12], [20, 8, 16], [-6, 26, 8]]) { ctx.beginPath(); ctx.arc(x + a, y + b, r, 0, TAU); ctx.fill(); }
        ctx.globalAlpha = 1;
      }
    }

    /** Add a separate oval to the current path, not joined to the last one. */
    blob(x, y, rx, ry, turn = 0) {
      this.ctx.moveTo(x + Math.cos(turn) * rx, y + Math.sin(turn) * rx);
      this.ctx.ellipse(x, y, rx, ry, turn, 0, TAU);
    }

    /** Round-headed swamp trees standing in the water, repeated for ever. */
    trees(depth, colour, base, step, seed) {
      const { ctx, wide } = this;
      const from = this.camera * depth;
      ctx.fillStyle = colour;
      ctx.fillRect(-20, base + 40, wide + 40, WATER - base);
      for (let i = Math.floor(from / step) - 1; i * step < from + wide + step; i++) {
        const x = i * step + dice(seed, i, 1) * step * 0.5 - from;
        const size = step * (0.42 + 0.26 * dice(seed, i, 2));
        const y = base - size * (0.5 + 0.9 * dice(seed, i, 3));
        ctx.beginPath();
        ctx.moveTo(x - size * 0.1, y);
        ctx.quadraticCurveTo(x - size * 0.1, WATER - 40, x - size * 0.34, WATER + 6);
        ctx.lineTo(x + size * 0.34, WATER + 6);
        ctx.quadraticCurveTo(x + size * 0.1, WATER - 40, x + size * 0.1, y);
        ctx.fill();
        ctx.beginPath();
        this.blob(x, y, size, size * 0.62);
        this.blob(x - size * 0.6, y + size * 0.26, size * 0.6, size * 0.4);
        this.blob(x + size * 0.62, y + size * 0.22, size * 0.62, size * 0.42);
        ctx.fill();
      }
    }

    reeds(depth, colour, step, seed) {
      const { ctx, wide } = this;
      const from = this.camera * depth;
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      ctx.lineCap = 'round';
      for (let i = Math.floor(from / step) - 1; i * step < from + wide + step; i++) {
        const x = i * step + dice(seed, i, 1) * 50 - from;
        const n = 3 + Math.floor(dice(seed, i, 2) * 3);
        for (let j = 0; j < n; j++) {
          const tall = 50 + 95 * dice(seed, i, 10 + j);
          const lean = (dice(seed, i, 20 + j) - 0.5) * 46;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(x + j * 11, WATER + 8);
          ctx.quadraticCurveTo(x + j * 11, WATER - tall * 0.6, x + j * 11 + lean, WATER - tall);
          ctx.stroke();
          if (j % 2) {
            ctx.lineWidth = 11;
            ctx.beginPath();
            ctx.moveTo(x + j * 11 + lean * 0.86, WATER - tall * 0.9);
            ctx.lineTo(x + j * 11 + lean * 1.08, WATER - tall - 14);
            ctx.stroke();
          }
        }
      }
    }

    pond(light, world) {
      const { ctx, wide } = this;
      const deep = this.top + this.high + 40 - Math.min(0, this.lift);
      const g = ctx.createLinearGradient(0, WATER, 0, Math.max(WATER + 80, deep));
      g.addColorStop(0, light.pond);
      g.addColorStop(1, light.deep);
      ctx.fillStyle = g;
      ctx.fillRect(-20, WATER, wide + 40, Math.max(80, deep - WATER));
      ctx.fillStyle = light.shine;
      ctx.fillRect(-20, WATER, wide + 40, 3);
      ctx.globalAlpha = 0.32;
      for (let i = 0; i < 16; i++) {
        const y = WATER + 14 + i * i * 1.5;
        const speed = 0.8 + i * 0.05;
        const span = wide + 240;
        const x = ((((dice(9, i, 1) * span - this.camera * speed + Math.sin(world.time + i) * 9) % span) + span) % span) - 120;
        ctx.fillRect(x, y, 40 + 80 * dice(9, i, 2), 2 + i * 0.2);
      }
      // Fish going about their business.
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = light.deep;
      for (let i = 0; i < 4; i++) {
        const span = wide + 300;
        const way = i % 2 ? 1 : -1;
        const x = ((((dice(11, i, 1) * span + way * world.time * (18 + 9 * i) - this.camera * 0.9) % span) + span) % span) - 150;
        const y = WATER + 70 + i * 52;
        const wag = Math.sin(world.time * 6 + i) * 5;
        ctx.beginPath();
        ctx.ellipse(x, y, 24 + i * 5, 9 + i * 2, 0, 0, TAU);
        ctx.moveTo(x - way * (20 + i * 5), y);
        ctx.lineTo(x - way * (38 + i * 5), y - 10 + wag);
        ctx.lineTo(x - way * (38 + i * 5), y + 10 + wag);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    seen(x, room = 120) {
      return x > this.camera - room && x < this.camera + this.wide + room;
    }

    pads(world, light) {
      const { ctx } = this;
      for (const pad of world.swamp.pads) {
        if (!this.seen(pad.x, 260)) continue;
        const used = world.sunk.get(pad.id);
        const age = used === undefined ? 0 : world.time - used;
        const drop = used === undefined ? Math.sin(world.time * 1.6 + pad.id) * 1.5 : Math.sin(Math.min(age * 9, Math.PI)) * 12 + age * age * 60;
        if (drop > 70) continue;
        ctx.save();
        ctx.translate(pad.x, WATER + 2 + drop);
        ctx.globalAlpha = clamp(1 - drop / 60, 0, 1);
        const r = pad.w / 2;
        ctx.fillStyle = 'rgba(0,20,20,.22)';
        ctx.beginPath(); ctx.ellipse(3, 9, r, 11, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#3f9a4c';
        ctx.beginPath(); ctx.ellipse(0, 4, r, 11, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#79cf5c';
        ctx.beginPath(); ctx.ellipse(0, 0, r, 10, 0, 0.12, TAU - 0.12); ctx.lineTo(0, 0); ctx.fill();
        ctx.strokeStyle = '#a9e681';
        ctx.lineWidth = 1.6;
        for (const a of [0.7, 1.6, 2.5, 3.6, 4.7, 5.6]) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.82, Math.sin(a) * 8); ctx.stroke(); }
        if (pad.id % 2 === 0) this.bloom(-r * 0.55, -9, 11, '#ffd0e4', '#ff8fbd');
        if (light.night > 0.3) { ctx.globalAlpha *= light.night * 0.45; ctx.fillStyle = light.deep; ctx.beginPath(); ctx.ellipse(0, 2, r, 12, 0, 0, TAU); ctx.fill(); }
        ctx.restore();
      }
    }

    bloom(x, y, r, pale, deep) {
      const { ctx } = this;
      for (const [a, c] of [[-1.1, deep], [1.1, deep], [-0.55, pale], [0.55, pale], [0, '#fff4f8']]) {
        ctx.save();
        ctx.translate(x, y + r * 0.5);
        ctx.rotate(a);
        ctx.fillStyle = c;
        ctx.beginPath(); ctx.ellipse(0, -r * 0.8, r * 0.36, r * 0.9, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    /** A post at the best distance and small ones every hundred metres. */
    signs(world, { best }) {
      const from = Math.max(1, Math.floor(this.camera / METRE / 100));
      for (let m = from * 100; m * METRE < this.camera + this.wide + 100; m += 100) if (Math.abs(m - best) > 6) this.sign(m * METRE, `${m}`, '#8a5a3a', '#fff3dc');
      if (best > 3) this.sign(best * METRE, `Best ${best}`, '#e8452c', '#fff');
    }

    sign(x, text, wood, ink) {
      if (!this.seen(x)) return;
      const { ctx } = this;
      ctx.font = "20px 'Lilita One', 'Arial Black', sans-serif";
      const w = ctx.measureText(text).width + 22;
      ctx.fillStyle = '#5c3a28';
      ctx.fillRect(x - 4, WATER - 62, 8, 76);
      ctx.save();
      ctx.translate(x, WATER - 68);
      ctx.rotate(-0.05);
      ctx.fillStyle = wood;
      ctx.beginPath(); ctx.roundRect(-w / 2, -16, w, 32, 6); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.18)';
      ctx.fillRect(-w / 2 + 4, 10, w - 8, 3);
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.fillText(text, 0, 7);
      ctx.restore();
    }

    hooks(world, light) {
      const { ctx } = this;
      const sky = this.top + this.lift - 20;
      const target = world.hook ? null : world.target();
      for (const hook of world.swamp.hooks) {
        if (!this.seen(hook.x, 160)) continue;
        if (world.snapped.has(hook.id)) {
          this.vine(hook.x, sky, hook.y - 26, light, hook.id);
          continue;
        }
        const [x, y] = world.place(hook);
        const held = world.hook === hook;
        const tug = held ? 1 : 0;
        if (hook.kind !== 'dragonfly') this.vine(x, sky, y, light, hook.id);
        if (target === hook) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 3;
          ctx.globalAlpha = 0.55 + 0.35 * Math.sin(world.time * 10);
          ctx.beginPath(); ctx.arc(x, y, 27 + 2 * Math.sin(world.time * 10), 0, TAU); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        if (hook.kind === 'flower') this.flower(x, y, 17 + tug * 2, hook.id);
        else if (hook.kind === 'bud') this.bud(x, y, held ? world.held / BUD_LIFE : 0, world.time);
        else this.dragonfly(x, y, world.time, hook);
      }
    }

    vine(x, y0, y1, light, id) {
      const { ctx } = this;
      ctx.strokeStyle = light.leaf;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x + 14, y0);
      ctx.quadraticCurveTo(x - 16, (y0 + y1) / 2, x, y1);
      ctx.stroke();
      ctx.fillStyle = light.leaf;
      for (let t = 0.25; t < 0.95; t += 0.22) {
        const y = y0 + (y1 - y0) * t;
        const cx = (1 - t) * (1 - t) * (x + 14) + 2 * t * (1 - t) * (x - 16) + t * t * x;
        const side = Math.round(t * 100 + id) % 2 ? 1 : -1;
        ctx.beginPath(); ctx.ellipse(cx + side * 9, y, 10, 5, side * 0.6, 0, TAU); ctx.fill();
      }
    }

    flower(x, y, r, id) {
      const { ctx } = this;
      const [petal, shade] = [['#ffffff', '#dfe6f5'], ['#ffd23f', '#f2a61d'], ['#ff9ecb', '#ef6aa8']][id % 3];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(id * 0.7);
      for (const [colour, turn, size] of [[shade, 0.52, 1.04], [petal, 0, 1]]) {
        ctx.fillStyle = colour;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + turn;
          ctx.moveTo(0, 0);
          ctx.ellipse(Math.cos(a) * r * 0.62 * size, Math.sin(a) * r * 0.62 * size, r * 0.55 * size, r * 0.36 * size, a, 0, TAU);
        }
        ctx.fill();
      }
      ctx.fillStyle = id % 3 === 1 ? '#8a4b1f' : '#ffb01f';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.34, 0, TAU); ctx.fill();
      ctx.restore();
    }

    bud(x, y, strain, time) {
      const { ctx } = this;
      const wobble = strain ? Math.sin(time * 60) * strain * 4 : 0;
      ctx.save();
      ctx.translate(x + wobble, y);
      ctx.fillStyle = '#4f9f55';
      ctx.beginPath(); ctx.ellipse(0, -13, 11, 8, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e0437f';
      ctx.beginPath(); ctx.moveTo(0, 24); ctx.bezierCurveTo(-24, 8, -14, -16, 0, -16); ctx.bezierCurveTo(14, -16, 24, 8, 0, 24); ctx.fill();
      ctx.fillStyle = '#ff86b3';
      ctx.beginPath(); ctx.moveTo(0, 22); ctx.bezierCurveTo(-15, 6, -8, -14, 1, -14); ctx.bezierCurveTo(2, 0, 2, 10, 0, 22); ctx.fill();
      if (strain > 0.15) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-11, -4);
        for (let i = 1; i <= 5; i++) if (i / 5 <= strain + 0.2) ctx.lineTo(-11 + i * 4.4, i % 2 ? 3 : -5);
        ctx.stroke();
      }
      ctx.restore();
    }

    dragonfly(x, y, time, hook) {
      const { ctx } = this;
      const way = Math.cos(time * hook.rate + hook.phase) > 0 ? 1 : -1;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(way, 1);
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#e9fbff';
      const beat = Math.sin(time * 70) * 0.35;
      for (const [a, len] of [[-0.95 + beat, 31], [-1.9 - beat, 31], [-0.55 - beat, 25], [-2.35 + beat, 25]]) {
        ctx.save(); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(len / 2 + 3, 0, len / 2, 5.5, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#2456c8';
      ctx.lineCap = 'round';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(-34, 4); ctx.quadraticCurveTo(-12, -3, 6, 0); ctx.stroke();
      ctx.strokeStyle = '#5fd0ff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-30, 2); ctx.quadraticCurveTo(-12, -4, 4, -2); ctx.stroke();
      ctx.fillStyle = '#2456c8';
      ctx.beginPath(); ctx.arc(9, 0, 9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff5a4f';
      ctx.beginPath(); ctx.arc(13, -3, 5, 0, TAU); ctx.fill();
      ctx.restore();
    }

    flies(world, light) {
      const { ctx } = this;
      for (const fly of world.swamp.flies) {
        if (!this.seen(fly.x, 30) || world.eaten.has(fly.id)) continue;
        const x = fly.x + Math.sin(world.time * 5 + fly.phase) * 4;
        const y = fly.y + Math.cos(world.time * 7 + fly.phase) * 4;
        const glow = 0.25 + 0.55 * light.night;
        ctx.fillStyle = '#fff27a';
        ctx.globalAlpha = glow * (0.6 + 0.3 * Math.sin(world.time * 4 + fly.phase));
        ctx.beginPath(); ctx.arc(x, y + 2, 13, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#fff';
        const flap = Math.abs(Math.sin(world.time * 40 + fly.phase)) * 4 + 2;
        ctx.beginPath(); this.blob(x - 5, y - 5, 5, flap, -0.6); this.blob(x + 5, y - 5, 5, flap, 0.6); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#2a2233';
        ctx.beginPath(); ctx.ellipse(x, y - 1, 4.6, 5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffe14d';
        ctx.beginPath(); ctx.ellipse(x, y + 5, 4.4, 4.6, 0, 0, TAU); ctx.fill();
      }
    }

    splashes(light) {
      const { ctx } = this;
      for (const r of this.rings) {
        if (r.age < 0) continue;
        ctx.strokeStyle = light.shine;
        ctx.globalAlpha = 0.8 * (1 - r.age / 1.1);
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(r.x, WATER + 5, 14 + r.age * r.size, 3 + r.age * 9, 0, 0, TAU); ctx.stroke();
      }
      for (const b of this.bits) {
        ctx.fillStyle = b.colour === 'water' ? light.shine : b.colour;
        ctx.globalAlpha = 1 - b.age / b.life;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.size, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    frog(world) {
      const { ctx } = this;
      const fat = world.belly / FULL;
      const r = FROG * 1.22 + fat * 15;
      const { x, y } = world;
      const speed = Math.hypot(world.vx, world.vy);
      const stretch = world.hook ? 0.1 + clamp(speed / 3600, 0, 0.14) : clamp(speed / 3200, 0, 0.2);
      const sy = (1 + stretch - this.squash * 0.5) * (1 - fat * 0.05);
      const sx = (1 - stretch * 0.7 + this.squash * 0.5) * (1 + fat * 0.24);
      const up = [Math.sin(this.angle), -Math.cos(this.angle)];
      const mouth = [x + up[0] * r * 0.62 * sy, y + up[1] * r * 0.62 * sy];

      // Tongue: out to the hook, or snapping back in.
      let end = null;
      if (world.hook) {
        const t = world.state === 'ready' ? 1 : clamp(world.held / 0.055, 0, 1);
        end = [mouth[0] + (this.tip[0] - mouth[0]) * t, mouth[1] + (this.tip[1] - mouth[1]) * t];
      } else if (this.tongue) {
        const t = 1 - this.tongue.age / 0.12;
        end = [mouth[0] + (this.tongue.x - mouth[0]) * t, mouth[1] + (this.tongue.y - mouth[1]) * t];
      }

      // Back legs trail behind the way he is going.
      const drag = world.hook ? clamp(-world.vx / 700, -0.7, 0.7) : clamp(-world.vy / 900, -0.5, 0.7);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.angle);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const side of [-1, 1]) {
        const kick = Math.sin(world.time * 9 + side) * 0.12;
        const hip = [side * r * 0.62 * sx, r * 0.5];
        const knee = [side * r * (1.12 + kick) * sx + drag * 8, r * (0.95 - drag * 0.25)];
        const foot = [side * r * 0.62 + drag * 26, r * (1.75 + kick + Math.abs(drag) * 0.2)];
        ctx.strokeStyle = '#c93a1b';
        ctx.lineWidth = r * 0.42;
        ctx.beginPath(); ctx.moveTo(...hip); ctx.lineTo(...knee); ctx.stroke();
        ctx.lineWidth = r * 0.3;
        ctx.beginPath(); ctx.moveTo(...knee); ctx.lineTo(...foot); ctx.stroke();
        ctx.strokeStyle = '#ffb03a';
        ctx.lineWidth = r * 0.17;
        for (const a of [-0.55, 0, 0.55]) {
          ctx.beginPath(); ctx.moveTo(...foot); ctx.lineTo(foot[0] + Math.sin(a + side * 0.4) * r * 0.42, foot[1] + Math.cos(a) * r * 0.34); ctx.stroke();
        }
      }
      ctx.save();
      ctx.scale(sx, sy);
      // Body, belly and the shaded side.
      ctx.fillStyle = '#f4552f';
      ctx.beginPath(); ctx.ellipse(0, r * 0.08, r, r * 0.95, 0, 0, TAU); ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#d83f1d';
      ctx.beginPath(); ctx.ellipse(-r * 0.9, r * 0.45, r * 0.7, r * 1.1, 0.3, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe4b5';
      ctx.beginPath(); ctx.ellipse(r * 0.04, r * 0.72, r * (0.62 + fat * 0.14), r * (0.6 + fat * 0.14), 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff8b5e';
      ctx.beginPath(); ctx.ellipse(r * 0.42, -r * 0.42, r * 0.3, r * 0.14, 0.5, 0, TAU); ctx.fill();
      ctx.restore();
      if (world.belly >= FULL) {
        ctx.strokeStyle = '#ffe66b';
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(world.time * 12);
        ctx.beginPath(); ctx.ellipse(0, r * 0.08, r + 5, r * 0.95 + 5, 0, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // Arms.
      ctx.strokeStyle = '#d83f1d';
      ctx.lineWidth = r * 0.24;
      for (const side of [-1, 1]) {
        const wave = world.hook ? 0.25 : Math.sin(world.time * 22 + side) * 0.5;
        ctx.beginPath(); ctx.moveTo(side * r * 0.86, r * 0.1); ctx.lineTo(side * r * 1.28, r * (0.12 - wave)); ctx.stroke();
      }
      // Mouth: a wide smile, or wide open.
      if (end) {
        ctx.fillStyle = '#5c1626';
        ctx.beginPath(); ctx.ellipse(0, -r * 0.42, r * 0.42, r * 0.36, 0, 0, TAU); ctx.fill();
      } else {
        const worry = world.vy > 380 && world.y > 400;
        ctx.strokeStyle = '#5c1626';
        ctx.lineWidth = r * 0.12;
        ctx.beginPath();
        if (worry) ctx.ellipse(0, -r * 0.08, r * 0.2, r * 0.16, 0, 0, TAU);
        else ctx.arc(0, -r * 0.42, r * 0.5, 0.35, Math.PI - 0.35);
        ctx.stroke();
      }
      // Eyes look where he is going next.
      const look = this.gaze(world);
      const shut = this.blink > 2.98;
      for (const side of [-1, 1]) {
        const ex = side * r * 0.56;
        const ey = -r * 0.72;
        ctx.fillStyle = '#f4552f';
        ctx.beginPath(); ctx.arc(ex, ey, r * 0.42, 0, TAU); ctx.fill();
        if (shut) {
          ctx.strokeStyle = '#8c2410';
          ctx.lineWidth = r * 0.09;
          ctx.beginPath(); ctx.arc(ex, ey - r * 0.05, r * 0.24, 0.3, Math.PI - 0.3); ctx.stroke();
          continue;
        }
        ctx.fillStyle = '#fffbe8';
        ctx.beginPath(); ctx.arc(ex, ey, r * 0.32, 0, TAU); ctx.fill();
        ctx.fillStyle = '#1d1420';
        ctx.beginPath(); ctx.arc(ex + look[0] * r * 0.13, ey + look[1] * r * 0.13, r * 0.18, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(ex + look[0] * r * 0.13 - r * 0.06, ey + look[1] * r * 0.13 - r * 0.07, r * 0.06, 0, TAU); ctx.fill();
      }
      ctx.restore();
      ctx.restore();

      if (end) {
        ctx.lineCap = 'round';
        for (const [colour, w] of [['#d92c6a', 10], ['#ff6fa3', 6]]) {
          ctx.strokeStyle = colour;
          ctx.lineWidth = w;
          ctx.beginPath(); ctx.moveTo(...mouth); ctx.lineTo(...end); ctx.stroke();
        }
        ctx.fillStyle = '#d92c6a';
        ctx.beginPath(); ctx.arc(end[0], end[1], 9, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ff6fa3';
        ctx.beginPath(); ctx.arc(end[0] - 1, end[1] - 1, 6, 0, TAU); ctx.fill();
      }
    }

    /** Which way the eyes point, in the frog's own frame. */
    gaze(world) {
      const next = world.hook || world.target();
      let dx = 1;
      let dy = 0.1;
      if (next) { const [hx, hy] = world.place(next); dx = hx - world.x; dy = hy - world.y; }
      const d = Math.hypot(dx, dy) || 1;
      const c = Math.cos(-this.angle);
      const s = Math.sin(-this.angle);
      return [(dx * c - dy * s) / d, (dx * s + dy * c) / d];
    }

    /** After a fall: two cross eyes above the water. */
    sulk(world, light) {
      const { ctx } = this;
      const bob = Math.sin(performance.now() / 420) * 2;
      ctx.save();
      ctx.beginPath(); ctx.rect(world.x - 80, WATER - 90, 160, 92); ctx.clip();
      ctx.translate(world.x, WATER + 10 + bob);
      ctx.fillStyle = '#f4552f';
      ctx.beginPath(); ctx.ellipse(0, 6, 34, 22, 0, 0, TAU); ctx.fill();
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#f4552f';
        ctx.beginPath(); ctx.arc(side * 15, -14, 13, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fffbe8';
        ctx.beginPath(); ctx.arc(side * 15, -14, 9.5, 0, TAU); ctx.fill();
        ctx.fillStyle = '#1d1420';
        ctx.beginPath(); ctx.arc(side * 15 - side * 2, -12, 5, 0, TAU); ctx.fill();
        ctx.fillStyle = '#c93a1b';
        ctx.beginPath(); ctx.moveTo(side * 27, -24); ctx.lineTo(side * 4, -15); ctx.lineTo(side * 6, -29); ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = light.shine;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(world.x, WATER + 3, 44 + bob, 5, 0, 0, TAU); ctx.stroke();
    }

    speech({ coach }, world) {
      const { ctx } = this;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      for (const w of this.words) {
        const life = w.big ? 1.3 : 0.7;
        ctx.globalAlpha = clamp((life - w.age) * 4, 0, 1);
        this.words3d(w.text, w.x, w.y, w.big ? 44 : 22, '#fff27a');
      }
      ctx.globalAlpha = 1;
      if (coach) this.words3d(coach, world.x, world.y - 62, 34, '#fff');
    }

    words3d(text, x, y, size, colour) {
      const { ctx } = this;
      ctx.font = `${size}px 'Lilita One', 'Arial Black', sans-serif`;
      ctx.strokeStyle = '#2a1830';
      ctx.lineWidth = size * 0.22;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = colour;
      ctx.fillText(text, x, y);
    }

    /** Leaves along the top, close to us. The score sits on them. */
    canopy(light) {
      const { ctx, wide } = this;
      const deep = 58;
      ctx.fillStyle = light.leaf;
      ctx.fillRect(0, 0, wide, deep * 0.62);
      const from = this.camera * 1.12;
      const step = 58;
      for (let i = Math.floor(from / step) - 1; i * step < from + wide + step; i++) {
        const x = i * step - from + dice(4, i, 1) * 20;
        const r = 34 + 20 * dice(4, i, 2);
        ctx.beginPath(); ctx.ellipse(x, deep * 0.55, r, r * 0.62, 0, 0, TAU); ctx.fill();
      }
    }
  }

  globalThis.TongueTied.Painter = Painter;
  globalThis.TongueTied.lightAt = lightAt;
})();
