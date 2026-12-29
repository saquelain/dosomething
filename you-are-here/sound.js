// Every sound is made on the spot; there are no audio files.
(function () {
  'use strict';

  const VOICES = 7;

  class Sound {
    constructor() { this.on = true; this.ctx = null; }

    /** Browsers allow sound only once someone has touched the page. */
    wake() {
      if (!this.on) return;
      try {
        if (!this.ctx) {
          this.ctx = new AudioContext();
          this.build(this.ctx, this.ctx.destination);
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      } catch { this.on = false; }
    }

    build(ctx, end) {
      const press = ctx.createDynamicsCompressor();
      this.out = ctx.createGain();
      this.out.gain.value = 0.8;
      this.out.connect(press).connect(end);
      // The way in: tones an octave apart that rise together, each fading in at
      // the bottom and out at the top, so that it climbs for ever and never
      // gets any higher.
      this.way = ctx.createGain();
      this.way.gain.value = 0;
      const soften = ctx.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = 900;
      this.way.connect(soften).connect(this.out);
      this.voices = Array.from({ length: VOICES }, () => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        g.gain.value = 0;
        o.connect(g).connect(this.way);
        o.start();
        return { o, g };
      });
    }

    get live() { return this.on && this.ctx?.state === 'running'; }

    travel(depth, speed) {
      if (!this.live) return;
      const t = this.ctx.currentTime;
      const turn = ((depth * 1.5) % 1 + 1) % 1;
      this.voices.forEach(({ o, g }, i) => {
        const place = (i + turn) / VOICES;
        o.frequency.setTargetAtTime(32 * 2 ** (place * VOICES), t, 0.015);
        g.gain.setTargetAtTime(Math.sin(Math.PI * place) ** 2 * 0.22, t, 0.03);
      });
      this.way.gain.setTargetAtTime(Math.min(1, Math.abs(speed) * 1.1) * 0.5, t, 0.08);
    }

    click(ctx = this.ctx, out = this.out, at = ctx?.currentTime) {
      if (ctx === this.ctx && !this.live) return;
      for (const [f, d] of [[2300, 0], [1500, 0.045]]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'square';
        o.frequency.setValueAtTime(f, at + d);
        o.frequency.exponentialRampToValueAtTime(f * 0.4, at + d + 0.012);
        g.gain.setValueAtTime(0.12, at + d);
        g.gain.exponentialRampToValueAtTime(0.0001, at + d + 0.03);
        o.connect(g).connect(out);
        o.start(at + d);
        o.stop(at + d + 0.04);
      }
    }

    /** The marble landing: a tick in the model, and a boulder's boom out here. */
    thud(big, force, ctx = this.ctx, out = this.out, at = ctx?.currentTime) {
      if (ctx === this.ctx && !this.live) return;
      const level = Math.min(1, force / 13);
      const tone = (type, from, to, length, gain) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(from, at);
        o.frequency.exponentialRampToValueAtTime(to, at + length * 0.6);
        g.gain.setValueAtTime(gain * level, at);
        g.gain.exponentialRampToValueAtTime(0.0001, at + length);
        o.connect(g).connect(out);
        o.start(at);
        o.stop(at + length + 0.02);
      };
      if (!big) { tone('sine', 2900, 2500, 0.07, 0.35); tone('triangle', 5200, 4700, 0.04, 0.14); return; }
      tone('sine', 120, 34, 0.9, 0.95);
      tone('triangle', 230, 70, 0.22, 0.4);
      const n = Math.ceil(ctx.sampleRate * 0.5);
      const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
      const s = ctx.createBufferSource();
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      s.buffer = buffer;
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1400, at);
      f.frequency.exponentialRampToValueAtTime(90, at + 0.4);
      g.gain.value = 0.7 * level;
      s.connect(f).connect(g).connect(out);
      s.start(at);
    }
  }

  globalThis.YouAreHere.Sound = Sound;
})();
