// Every sound is made on the spot from tones and noise; there are no audio files.
(function () {
  'use strict';

  /** Play one named sound into an audio context, `out` being where it goes. */
  function play(ctx, out, name, { belly = 1, speed = 500 } = {}) {
    const now = ctx.currentTime + 0.005;
    const tone = (type, from, to, length, level, delay = 0) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + delay;
      o.type = type;
      o.frequency.setValueAtTime(from, t);
      o.frequency.exponentialRampToValueAtTime(to, t + length);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.012, length / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, t + length);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + length + 0.02);
      return o;
    };
    const noise = (kind, from, to, length, level, delay = 0) => {
      const n = Math.ceil(ctx.sampleRate * length);
      const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
      const s = ctx.createBufferSource();
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      const t = now + delay;
      s.buffer = buffer;
      f.type = kind;
      f.frequency.setValueAtTime(from, t);
      f.frequency.exponentialRampToValueAtTime(to, t + length);
      g.gain.setValueAtTime(level, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + length);
      s.connect(f).connect(g).connect(out);
      s.start(t);
    };
    switch (name) {
      case 'grab':
        tone('sine', 260, 980, 0.07, 0.3);
        tone('triangle', 520, 300, 0.09, 0.16, 0.06);
        break;
      case 'leap':
        noise('bandpass', 500 + speed * 0.6, 1800, 0.22, 0.6);
        break;
      case 'gulp': {
        // Up a five-note scale as he fills.
        const note = 330 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][Math.min(7, belly - 1)] / 12);
        tone('sine', note * 1.5, note * 0.7, 0.1, 0.34);
        tone('triangle', note * 2, note * 2, 0.16, 0.13, 0.07);
        break;
      }
      case 'boing': {
        const o = tone('triangle', 170, 430, 0.34, 0.4);
        const wob = ctx.createOscillator();
        const depth = ctx.createGain();
        wob.frequency.value = 24;
        depth.gain.value = 38;
        wob.connect(depth).connect(o.frequency);
        wob.start(now);
        wob.stop(now + 0.36);
        break;
      }
      case 'snap':
        noise('highpass', 1800, 900, 0.08, 0.4);
        tone('square', 700, 160, 0.09, 0.1);
        break;
      case 'burp': {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 7;
        filter.frequency.setValueAtTime(320, now);
        filter.frequency.linearRampToValueAtTime(850, now + 0.22);
        filter.frequency.linearRampToValueAtTime(300, now + 0.6);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.4, now + 0.04);
        g.gain.setValueAtTime(0.4, now + 0.42);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
        filter.connect(g).connect(out);
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(118, now);
        o.frequency.linearRampToValueAtTime(74, now + 0.6);
        const rasp = ctx.createOscillator();
        const depth = ctx.createGain();
        rasp.type = 'square';
        rasp.frequency.value = 31;
        depth.gain.value = 26;
        rasp.connect(depth).connect(o.frequency);
        o.connect(filter);
        for (const x of [o, rasp]) { x.start(now); x.stop(now + 0.64); }
        noise('lowpass', 900, 300, 0.5, 0.2);
        break;
      }
      case 'splash':
        noise('lowpass', 2600, 260, 0.6, 0.5);
        tone('sine', 210, 60, 0.25, 0.3);
        break;
      case 'best':
        [0, 4, 7, 12].forEach((n, i) => tone('triangle', 440 * 2 ** (n / 12), 440 * 2 ** (n / 12), 0.22, 0.2, i * 0.09));
        break;
      default:
        throw new Error(`no such sound: ${name}`);
    }
  }

  class Sound {
    constructor() {
      this.on = true;
      this.ctx = null;
    }

    /** Browsers allow sound only once someone has touched the page. */
    wake() {
      if (!this.on) return;
      try {
        if (!this.ctx) {
          this.ctx = new AudioContext();
          this.out = this.ctx.createGain();
          this.out.gain.value = 0.55;
          const press = this.ctx.createDynamicsCompressor();
          this.out.connect(press).connect(this.ctx.destination);
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      } catch {
        this.on = false;
      }
    }

    play(name, detail) {
      if (this.on && this.ctx?.state === 'running') play(this.ctx, this.out, name, detail);
    }
  }

  Object.assign(globalThis.TongueTied, { Sound, playSound: play });
})();
