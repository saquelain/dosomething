// The page: one button, a clock, the score and the best score.
(function () {
  'use strict';

  const { World, Painter, Sound } = globalThis.TongueTied;
  const $ = (id) => document.getElementById(id);
  const KEY = 'tongue-tied/1';
  const STEP = 1 / 120;

  const stage = $('stage');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const painter = new Painter(stage, calm.matches);
  const sound = new Sound();
  const saved = { best: 0, runs: 0, mute: false };
  try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY))); } catch { /* play on without it */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* likewise */ } };

  let world;
  let holding = false;
  let paused = false;
  let over = 0; // when this run ended
  let last = 0;
  let spare = 0;
  let grabs = 0;
  let bestAtStart = saved.best;

  const newSeed = () => Math.floor(Math.random() * 2 ** 31);

  function fresh() {
    world = new World(newSeed());
    painter.reset();
    holding = false;
    spare = 0;
    grabs = 0;
    bestAtStart = saved.best;
    $('title').hidden = false;
    $('result').hidden = true;
    $('score').hidden = true;
    $('best').textContent = saved.best ? `Best ${saved.best} m` : '';
  }

  function press() {
    sound.wake();
    if (paused) { resume(); return; }
    if (world.state === 'over') {
      // Long enough that a finger still tapping does not skip the score.
      if (performance.now() - over < 450) return;
      fresh();
    }
    if (world.state === 'ready') {
      world.begin();
      $('title').hidden = true;
      $('score').hidden = false;
    }
    holding = true;
  }

  function release() {
    holding = false;
  }

  function finish() {
    over = performance.now();
    holding = false;
    const m = world.metres;
    const record = m > saved.best;
    saved.runs += 1;
    if (record) saved.best = m;
    save();
    $('how-far').textContent = `${m} m`;
    $('verdict').textContent = record && saved.runs > 1 ? `New best! It was ${bestAtStart} m.`
      : record ? 'That is the one to beat.' : `Best ${saved.best} m`;
    $('ate').textContent = world.total === 0 ? 'No flies eaten. He is still hungry.'
      : `${world.total} ${world.total === 1 ? 'fly' : 'flies'} eaten`;
    $('result').classList.toggle('record', record && saved.runs > 1);
    setTimeout(() => {
      if (world.state !== 'over') return;
      $('result').hidden = false;
      $('score').hidden = true;
      if (record && saved.runs > 1) sound.play('best');
    }, 420);
  }

  /** A word of help over his head, for the first few swings of a new player. */
  function coach() {
    if (saved.runs > 1 || world.state !== 'play' || grabs > 4) return '';
    if (world.hook) {
      const [hx] = world.place(world.hook);
      return world.x > hx + 30 && world.vy < -40 ? 'Let go!' : '';
    }
    return !holding && world.vy > -140 && world.target() ? 'Hold!' : '';
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const passed = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (paused) return;
    spare += passed;
    while (spare >= STEP) {
      spare -= STEP;
      world.step(STEP, holding);
      painter.tick(STEP, world);
      if (world.events.length) {
        const events = world.events.splice(0);
        for (const e of events) {
          sound.play(e.name, e);
          if (e.name === 'grab') grabs += 1;
          if (e.name === 'splash') finish();
        }
        painter.react(events);
      }
    }
    $('metres').textContent = world.metres;
    painter.draw(world, { best: bestAtStart, coach: coach() });
  }

  function pause() {
    if (paused || world.state !== 'play') return;
    paused = true;
    holding = false;
    $('paused').hidden = false;
  }

  function resume() {
    paused = false;
    holding = true;
    last = performance.now();
    $('paused').hidden = true;
  }

  function fit() {
    const w = innerWidth;
    const h = innerHeight;
    if (!w || !h) return;
    painter.resize(w, h, Math.min(2, devicePixelRatio || 1));
    painter.camera = null;
    painter.tick(0, world);
    painter.draw(world, { best: bestAtStart, coach: '' });
  }

  function showMute() {
    $('mute').setAttribute('aria-pressed', String(saved.mute));
    $('mute').textContent = saved.mute ? 'Sound off' : 'Sound on';
    sound.on = !saved.mute;
  }

  // One button: anywhere on the page, or a key.
  const fingers = new Set();
  addEventListener('pointerdown', (e) => {
    if (e.target.closest('#mute') || e.button > 0) return;
    e.preventDefault();
    window.focus(); // inside a frame, a prevented press does not bring the keyboard with it
    fingers.add(e.pointerId);
    press();
  });
  const lift = (e) => { fingers.delete(e.pointerId); if (!fingers.size) release(); };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  addEventListener('contextmenu', (e) => e.preventDefault());
  const KEYS = new Set(['Space', 'Enter', 'ArrowUp', 'KeyW']);
  addEventListener('keydown', (e) => {
    if (!KEYS.has(e.code) || e.target.id === 'mute' || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (!e.repeat) press();
  });
  addEventListener('keyup', (e) => { if (KEYS.has(e.code) && e.target.id !== 'mute') release(); });
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  $('mute').onclick = () => { saved.mute = !saved.mute; save(); showMute(); if (!saved.mute) sound.wake(); $('mute').blur(); };
  addEventListener('resize', fit);

  // For the browser tests, which need to see and steer the run.
  globalThis.TongueTied.game = { get world() { return world; }, get holding() { return holding; }, start(seed) { fresh(); world = new World(seed); painter.reset(); painter.tick(0, world); } };

  showMute();
  fresh();
  painter.resize(innerWidth || 800, innerHeight || 600, Math.min(2, devicePixelRatio || 1));
  painter.tick(0, world);
  last = performance.now();
  requestAnimationFrame(frame);
})();
