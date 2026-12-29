// The page: what you touch, what it says, and how hard to work the machine.
(function () {
  'use strict';

  const { Room, You, Sound, THUDS, K, pick, suggest } = globalThis.YouAreHere;
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const touch = matchMedia('(pointer: coarse)').matches;
  const sound = new Sound();
  const STEP = 1 / 120;

  let room;
  let you;
  let ready = false;
  let last = 0;
  let spare = 0;
  let fade = 0;
  let fadeTo = 1;
  let shake = 0;
  let seen = null; // the last moment drawn, to notice when nothing changes
  let looks = 0; // at the quick picture from here
  let fine = { done: 0, from: 0 }; // passes over the fine picture, and how far into the next

  // ---- How much to draw --------------------------------------------------------

  // Pixels painted per frame. It goes up or down until frames come smoothly.
  const work = { pixels: touch ? 150e3 : 260e3, least: 45e3, ceiling: Infinity, poor: false, times: [], windows: 0 };

  function shape(pixels) {
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    const ratio = Math.min(2, devicePixelRatio || 1);
    const scale = Math.min(ratio, Math.sqrt(pixels / (w * h)));
    return [Math.max(8, Math.round(w * scale)), Math.max(8, Math.round(h * scale))];
  }

  function fit() {
    const ratio = Math.min(2, devicePixelRatio || 1);
    stage.width = Math.max(1, Math.round(innerWidth * ratio));
    stage.height = Math.max(1, Math.round(innerHeight * ratio));
    room.size('quick', ...shape(work.pixels));
    room.size('fine', ...shape(Math.min(1.5e6, work.pixels * 8)));
    seen = null;
  }

  function pace(seconds, busy) {
    work.times.push(seconds);
    if (work.times.length < 15) return;
    // The middle one, so that a single hiccup decides nothing.
    const each = work.times.sort((a, b) => a - b)[7];
    work.times = [];
    if (work.windows++ === 0) return; // starting up is always slow
    const next = suggest(work, each, busy);
    Object.assign(work, next.work);
    if (next.changed) fit();
  }

  // ---- What it says ---------------------------------------------------------------

  const said = new Set();
  let quiet = 0;
  function say(id, text, seconds = 5.5) {
    if (said.has(id)) return;
    said.add(id);
    $('says').textContent = text;
    $('says').classList.add('on');
    clearTimeout(quiet);
    quiet = setTimeout(() => $('says').classList.remove('on'), seconds * 1000);
  }

  // ---- What you do ------------------------------------------------------------------

  /** Without big movements: fade out, be there, fade in. */
  function move(change) {
    if (!calm.matches) { change(); return; }
    fadeTo = 0;
    setTimeout(() => {
      change();
      for (const g of [you.depth, you.yaw, you.pitch]) g.jump(g.target);
      fadeTo = 1;
    }, 260);
  }

  const act = {
    in() {
      move(() => you.go(1));
      if (said.has('in')) say('in2', 'Still the same room.');
      else say('in', 'Now you are in the model. Look what is on the table.');
    },
    out() {
      move(() => you.go(-1));
      say('out', 'That was the model. This is the room it was in.');
    },
    behind() {
      if (you.behind) { move(() => you.turnBack()); return; }
      move(() => you.lookBehind());
      if (you.looks <= 1) setTimeout(() => say('behind', 'That is you, looking at the model.'), 700);
    },
    marble() {
      if (!you.drop()) return;
      // Look where it will come down, which a tall screen would otherwise miss.
      move(() => { you.turnBack(); if (innerWidth < innerHeight * 1.2) you.glance(0.2, -0.04); });
    },
    lamp() {
      you.flick();
      sound.click();
    },
  };

  for (const name of Object.keys(act)) $(name).onclick = () => { if (ready) { sound.wake(); act[name](); } };
  $('mute').onclick = () => {
    sound.on = !sound.on;
    if (sound.on) sound.wake(); else sound.ctx?.suspend().catch(() => {});
    $('mute').textContent = sound.on ? 'Sound on' : 'Sound off';
    $('mute').setAttribute('aria-pressed', String(!sound.on));
  };

  const under = (e) => pick(you.moment(stage.width, stage.height).camera, (e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2, innerWidth / innerHeight);
  const fingers = new Map();
  let press = null;
  let spread = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (!ready || e.button > 0) return;
    e.preventDefault();
    window.focus();
    sound.wake();
    try { stage.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ }
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    press = fingers.size === 1 ? { x: e.clientX, y: e.clientY, at: performance.now(), moved: false } : null;
    spread = 0;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!ready) return;
    const old = fingers.get(e.pointerId);
    if (!old) {
      if (!touch) stage.style.cursor = under(e) ? 'pointer' : 'grab';
      return;
    }
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const now = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (spread) you.depth.target += Math.log(now / spread) / -Math.log(K);
      spread = now;
      return;
    }
    if (press && !press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 7) return;
    if (press) press.moved = true;
    const turn = (2 * you.moment(stage.width, stage.height).camera.zoom) / innerHeight;
    you.turnBy((e.clientX - old[0]) * turn, (e.clientY - old[1]) * turn);
  });
  const lift = (e) => {
    fingers.delete(e.pointerId);
    spread = 0;
    if (e.type === 'pointerup' && press && !press.moved && performance.now() - press.at < 500) {
      const what = under(e);
      if (what) act[what === 'model' ? 'in' : what]();
    }
    press = null;
  };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);
  addEventListener('wheel', (e) => {
    if (e.cancelable) e.preventDefault();
    if (ready) you.depth.target -= Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.0016;
  }, { passive: false });
  addEventListener('keydown', (e) => {
    if (!ready || e.ctrlKey || e.metaKey || e.altKey) return;
    const turn = { ArrowLeft: [0.16, 0], ArrowRight: [-0.16, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[e.code];
    const does = { KeyW: 'in', Equal: 'in', NumpadAdd: 'in', KeyS: 'out', Minus: 'out', NumpadSubtract: 'out', KeyB: 'behind', KeyM: 'marble', KeyL: 'lamp' }[e.code];
    if (!turn && !does) return;
    e.preventDefault();
    if (turn) you.turnBy(...turn);
    else if (!e.repeat) { sound.wake(); act[does](); }
  });

  // ---- Time -----------------------------------------------------------------------------

  function thuds(before) {
    const drop = you.drops.at(-1);
    if (drop === undefined) return;
    for (const [big, list] of [[false, THUDS.small], [true, THUDS.big]]) {
      for (const [t, force] of list) {
        if (before >= drop + t || you.time < drop + t) continue;
        sound.thud(big, force);
        if (!big) continue;
        if (!calm.matches) shake = Math.max(shake, force / 13);
        say('thud', 'You did that.', 4);
      }
    }
  }

  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-5);
  function changed(m) {
    const now = [m.lamps, m.eyes, m.gazes, m.balls, m.camera.at, m.camera.look];
    const old = seen;
    seen = now.map((a) => Array.from(a));
    return !old || !now.every((a, i) => same(a, old[i]));
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const passed = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!ready || document.hidden) return;
    spare += passed;
    while (spare >= STEP) {
      spare -= STEP;
      const before = you.time;
      you.step(STEP);
      thuds(before);
      shake *= Math.exp(-7 * STEP);
    }
    if (shake < 0.002) shake = 0;
    const wasFade = fade;
    fade += Math.sign(fadeTo - fade) * Math.min(Math.abs(fadeTo - fade), passed * (room.gathered < 200 ? 1.1 : 4.5));
    // Not before the room can be seen, however long it took to appear.
    if (fade === 1 && !said.size) say('first', 'The model on the table is this room.', 8);
    sound.travel(you.depth.value, you.depth.rate);
    $('behind').textContent = you.behind ? 'Look back' : 'Look behind you';
    $('marble').disabled = !you.canDrop;

    const m = you.moment(stage.width, stage.height);
    if (shake) m.camera.at = m.camera.at.map((v, i) => v + [0.3, 1, 0][i] * shake * 0.022 * Math.sin(you.time * 70 + i));
    const moving = changed(m);
    if (moving) { looks = 0; fine = { done: 0, from: 0 }; }
    const how = work.poor ? { bounces: 2, steps: 90 } : {};

    // Light first, a lot of it to begin with and then only to keep up.
    const early = room.gathered < 160;
    if (early || moving || fine.done < 40) for (let i = 0; i < (early ? 3 : 1); i++) room.gather(m, you.settled ? 0.012 : 0.05);

    let drew = true;
    if (moving || looks < 8 || early) {
      room.look('quick', m, looks, how);
      looks += 1;
    } else if (fine.done < 120) {
      // Nothing is moving: work on the fine picture, a strip at a time.
      const [w, h] = shape(Math.min(1.5e6, work.pixels * 8));
      const to = Math.min(1, fine.from + Math.max(0.05, work.pixels / (w * h)));
      room.look('fine', m, fine.done, { ...how, strip: [fine.from, to > 0.98 ? 1 : to] });
      fine = to > 0.98 ? { done: fine.done + 1, from: 0 } : { done: fine.done, from: to };
    } else drew = false;
    if (drew) pace(passed, moving || looks < 8);
    if (drew || fade !== wasFade) room.print(fine.done >= 3 ? 'fine' : 'quick', fade * fade * (3 - 2 * fade), looks < 4 ? 1 : 0, you.time);
  }

  // ---- Beginning ----------------------------------------------------------------------------

  function fail(why) {
    $('wait').hidden = true;
    $('sorry').hidden = false;
    console.error(why);
  }

  function open(kept) {
    const tall = innerHeight > innerWidth;
    you = new You(Number.isFinite(kept?.depth) ? kept.depth : tall ? -0.1 : 0);
    globalThis.YouAreHere.page = { you, room: () => room, act, work, get fine() { return fine; } };
    window.claude?.hot?.snapshot?.(() => ({ depth: Math.round(you.depth.target - you.home) + you.home }));
    try { room = new Room(stage); } catch (e) { fail(e); return; }
    const wait = () => {
      try {
        if (!room.ready()) { setTimeout(wait, 60); return; }
        fit();
      } catch (e) { fail(e); return; }
      ready = true;
      last = performance.now();
      addEventListener('resize', fit);
      $('wait').hidden = true;
      $('does').hidden = false;
    };
    wait();
    requestAnimationFrame(frame);
  }

  stage.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ready = false; });
  stage.addEventListener('webglcontextrestored', () => {
    try { room = new Room(stage); fade = 0; const again = () => { if (!room.ready()) { setTimeout(again, 60); return; } fit(); ready = true; }; again(); } catch (e) { fail(e); }
  });

  const hot = window.claude?.hot;
  if (hot?.ready) hot.ready(open); else open(hot?.data ?? {});
})();
