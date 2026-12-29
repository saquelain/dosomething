// The page: input, messages, the day's sheets and the atlas.

import { grid, cellName, loopCells, isSolved, DIR_NAMES, SEA } from '../core/grid.js';
import { GRADES } from '../core/generate.js';
import { findHint } from '../core/hint.js';
import { riverNames } from '../core/names.js';
import { sheetKey } from '../core/terrain.js';
import { Game, encodeFlow, decodeFlow } from './game.js';
import { Board, MARGIN } from './board.js';
import { Store } from './store.js';
import { makePuzzle } from './factory.js';

const $ = (id) => document.getElementById(id);
const DAILY = [['easy', 5], ['medium', 6], ['hard', 7], ['expert', 7]];
const PLATES = 24;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const map = $('map');
const board = new Board(map);
let store;
let game = null;
let sheet = null; // {id, date?}
let view = {};
let loading = 0;
let allPlates = false;

// --- Small helpers ------------------------------------------------------------

function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function dayKey(date = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function dayName(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' });
}

function clock(ms) {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  const two = (n) => String(n).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${two(m % 60)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** Colours come from the stylesheet, resolved for whichever theme is showing. */
function readColors() {
  const probe = make('span');
  document.body.append(probe);
  const read = (name) => { probe.style.color = `var(--${name})`; return getComputedStyle(probe).color; };
  const numbers = (text) => text.match(/[\d.]+/g).slice(0, 3).map(Number);
  const colors = {};
  for (const name of ['sea', 'ring', 'land', 'ink', 'water', 'number', 'grid', 'shore', 'ref', 'contour', 'hint', 'wrong']) colors[name] = read(name);
  colors.onWater = read('on-water');
  colors.rgb = { wood: numbers(read('wood')), shade: numbers(read('shade')) };
  colors.woodAlpha = 0.85;
  colors.key = colors.land;
  probe.remove();
  return colors;
}

// --- Drawing the board ---------------------------------------------------------

let colors = null;
let frame = 0;

function paint() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    if (!game) return;
    board.draw({
      flow: game.flow, dams: game.dams, colors, reveal: view.reveal || 0, names: view.names, hint: view.hint,
      wrong: view.wrong, cursor: document.activeElement === map && view.keys ? view.cursor : -1,
      showTotals: store.data.totals,
    });
    window.dispatchEvent(new Event('tributary:painted'));
  });
}

function fit() {
  if (!game) return;
  const box = $('sea').getBoundingClientRect();
  const style = getComputedStyle($('sea'));
  const { w, h } = game.puzzle;
  let width = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  // Beside the panel the map fills the height there is; above it, it leaves
  // room for the buttons.
  const height = matchMedia('(min-width: 860px)').matches
    ? box.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    : Math.max(300, innerHeight * 0.64);
  width = Math.min(width, (height * (w + 2 * MARGIN)) / (h + 2 * MARGIN));
  board.resize(Math.max(200, Math.floor(Math.min(width, 900))));
  paint();
}

function reveal() {
  if (calm.matches) { view.reveal = 1; paint(); return; }
  const start = performance.now();
  const mine = game;
  const tick = (now) => {
    if (game !== mine || !game.done) return;
    const t = Math.min(1, Math.max(0, now - start) / 2600);
    view.reveal = t * t * (3 - 2 * t);
    paint();
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// --- Messages ------------------------------------------------------------------

function sheetNames(puzzle, flow) {
  const sum = new Game(puzzle, { flow: encodeFlow(flow) }).totals();
  const order = puzzle.mouths.map((m, i) => [sum[m], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const names = riverNames(sheetKey(puzzle), order.map((o) => o[0]), puzzle.w * puzzle.h);
  const byMouth = [];
  order.forEach(([size, i], k) => { byMouth[i] = names[k]; order[k].push(names[k]); });
  return { byMouth, list: order.map(([size, , name]) => ({ size, name })) };
}

function say(text) {
  $('say').textContent = text;
}

function showMessage() {
  const box = $('message');
  $('undo').disabled = !game || game.done || !game.past.length;
  $('redo').disabled = !game || game.done || !game.future.length;
  $('hint').disabled = !game || game.done;
  $('clear').disabled = !game || game.done || encodeFlow(game.flow) === encodeFlow(game.blank()) && !game.dams.size;
  if (!game) return;
  const { puzzle } = game;
  const cells = puzzle.w * puzzle.h;
  if (game.done) { showSolved(box); return; }
  if (view.hint) { showHint(box); return; }
  const loops = loopCells(puzzle.w, puzzle.h, game.flow);
  const drained = game.drained();
  const sum = game.totals();
  const off = puzzle.clues.filter((v, c) => v && v !== sum[c]).length;
  let lead;
  let note = `${drained} of ${cells} cells drain to the sea.`;
  if (loops.size) {
    lead = 'The red stream runs in a loop and never reaches the sea.';
  } else if (drained === cells) {
    lead = `Every cell drains, but ${plural(off, 'number does', 'numbers do')} not match yet.`;
    note = 'Look for numbers that are not filled in blue.';
  } else if (drained === puzzle.mouths.length && !game.past.length) {
    lead = 'Drag from cell to cell to draw a stream.';
    note = `This island has ${plural(puzzle.mouths.length, 'river mouth')}. Drain all ${cells} cells through ${puzzle.mouths.length === 1 ? 'it' : 'them'}.`;
  } else {
    lead = `${plural(cells - drained, 'cell')} still to drain.`;
    note = off ? `${plural(off, 'number does', 'numbers do')} not match yet.` : 'Every number matches so far.';
  }
  box.replaceChildren(make('p', { className: 'lead', textContent: lead }), make('p', { textContent: note }));
}

function showHint(box) {
  const h = view.found;
  const body = make('div', { className: 'hint' });
  if (h.type === 'mistake') {
    body.append(
      make('p', { className: 'lead', textContent: h.cells.length === 1 ? 'One stream cannot be right.' : `${h.cells.length} streams cannot be right.` }),
      make('p', { textContent: 'They are marked in red.' }),
      make('div', { className: 'row' }, make('button', { type: 'button', textContent: h.cells.length === 1 ? 'Erase it' : 'Erase them', onclick: eraseWrong })),
    );
    if (h.cells.length === 1) body.children[1].textContent = 'It is marked in red.';
  } else {
    const last = h.steps[h.steps.length - 1];
    const before = h.steps.slice(0, -1);
    body.append(make('p', { className: 'lead', textContent: last.text }));
    if (before.length) {
      const list = make('ol');
      for (const s of before) {
        const item = make('li', { textContent: s.text });
        item.onpointerenter = () => { view.hint = { cells: s.cells, region: s.region }; paint(); };
        item.onpointerleave = () => { view.hint = { cells: last.cells, region: last.region }; paint(); };
        list.append(item);
      }
      body.append(make('details', {}, make('summary', { textContent: `Why: ${plural(before.length, 'earlier step')}` }), list));
    }
    body.append(make('div', { className: 'row' }, make('button', { type: 'button', textContent: 'Draw it for me', onclick: drawHint })));
  }
  box.replaceChildren(body);
}

function showSolved(box) {
  const { puzzle } = game;
  const { list } = sheetNames(puzzle, game.flow);
  const facts = list.map(({ name, size }) => `${name} drains ${plural(size, 'cell')}`).join(', ');
  const copy = make('button', { type: 'button', className: 'main', textContent: 'Copy result', onclick: () => copyResult(copy) });
  const again = make('button', { type: 'button', textContent: 'Play it again', onclick: replay });
  box.replaceChildren(
    make('p', { className: 'title', textContent: list[0].name }),
    make('p', { className: 'lead', textContent: `Sheet complete in ${clock(game.ms)}, ${game.hints ? `with ${plural(game.hints, 'hint')}` : 'no hints'}.` }),
    make('p', { textContent: `${facts}.` }),
    make('div', { className: 'row' }, copy, again),
  );
}

async function copyResult(button) {
  const { puzzle } = game;
  const when = sheet.date ? `, ${dayName(sheet.date)}` : '';
  const text = `Tributary${when}\n${GRADES[puzzle.grade].label} ${puzzle.w}×${puzzle.h} in ${clock(game.ms)}, ${game.hints ? plural(game.hints, 'hint') : 'no hints'}`;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    // No clipboard here: show the text so that it can be copied by hand.
    button.closest('.row').after(make('p', { textContent: text }));
    button.disabled = true;
  }
}

// --- Playing -------------------------------------------------------------------

let lastInput = 0;
let lastTick = 0;

/** Count time only while someone is there: shown, and touched in the last minute. */
function tick() {
  const now = Date.now();
  if (game && !game.done && !document.hidden && now - lastInput < 60000) game.ms += Math.min(2000, now - lastTick);
  lastTick = now;
}

function touch() {
  lastInput = Date.now();
}

/** After any change to the board. */
function changed() {
  view.hint = null;
  view.found = null;
  view.wrong = null;
  if (game.done) finish();
  store.keepGame(sheet.id, game.puzzle, game.save());
  showMessage();
  paint();
}

function finish() {
  tick();
  const { puzzle } = game;
  const { byMouth, list } = sheetNames(puzzle, game.flow);
  view.names = byMouth;
  store.finish({
    id: sheet.id, date: sheet.date || null, name: list[0].name, w: puzzle.w, h: puzzle.h, grade: puzzle.grade, seed: puzzle.seed,
    flow: encodeFlow(game.flow), ms: Math.round(game.ms), hints: game.hints,
  });
  showDaily();
  showAtlas();
  reveal();
  say(`Solved. ${list[0].name} sheet complete.`);
}

function act(did) {
  touch();
  if (did) changed();
  else paint();
  return did;
}

function askHint() {
  if (!game || game.done) return;
  touch();
  const h = findHint(game.puzzle, game.flow);
  if (h.type === 'done' || h.type === 'stuck') return;
  game.hints += 1;
  view.found = h;
  if (h.type === 'mistake') {
    view.wrong = new Set(h.cells);
    view.hint = { cells: h.cells, region: [] };
  } else {
    const last = h.steps[h.steps.length - 1];
    view.wrong = null;
    view.hint = { cells: last.cells, region: last.region };
  }
  store.keepGame(sheet.id, game.puzzle, game.save());
  showMessage();
  paint();
}

function drawHint() {
  const { cell, dir } = view.found;
  act(game.drawStream(cell, dir));
}

function eraseWrong() {
  const { cells } = view.found;
  act(game.move(() => { for (const c of cells) game.flow[c] = -1; }));
}

function replay() {
  game.restart();
  view = { cursor: view.cursor, keys: view.keys };
  act(true);
}

// --- Pointer -------------------------------------------------------------------

let press = null;

function pointAt(event) {
  const box = map.getBoundingClientRect();
  return board.toBoard(event.clientX - box.left, event.clientY - box.top);
}

function cellAt([x, y]) {
  const { w, h } = game.puzzle;
  return x >= 0 && y >= 0 && x < w && y < h ? Math.floor(y) * w + Math.floor(x) : -1;
}

/** Take the drag through every cell between two points. */
function dragAlong(from, to) {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.12));
  for (let i = 1; i <= steps; i++) {
    const p = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps];
    const c = cellAt(p);
    if (c < 0 || c === press.cell) continue;
    // Wait until the pointer is properly inside, so that grazing a corner draws nothing.
    const fx = p[0] - Math.floor(p[0]);
    const fy = p[1] - Math.floor(p[1]);
    if (Math.min(fx, fy, 1 - fx, 1 - fy) < 0.14) continue;
    if (game.strokeTo(c)) press.drawn = true;
    press.cell = c;
  }
}

map.addEventListener('pointerdown', (event) => {
  if (!game || game.done || press || event.button > 0) return;
  touch();
  const at = pointAt(event);
  const c = cellAt(at);
  if (c < 0) return;
  event.preventDefault();
  map.focus({ preventScroll: true });
  view.keys = false;
  view.cursor = c;
  press = { id: event.pointerId, cell: c, start: at, at, drawn: false };
  try { map.setPointerCapture(event.pointerId); } catch { /* the pointer may already be gone */ }
  game.strokeStart(c);
});

map.addEventListener('pointermove', (event) => {
  if (!press || event.pointerId !== press.id) return;
  const at = pointAt(event);
  dragAlong(press.at, at);
  press.at = at;
  if (press.drawn) { view.hint = null; view.wrong = null; paint(); }
});

map.addEventListener('pointerup', (event) => {
  if (!press || event.pointerId !== press.id) return;
  const { drawn, start } = press;
  const end = pointAt(event);
  dragAlong(press.at, end);
  const { cell } = press;
  const moved = drawn || press.drawn;
  press = null;
  const did = game.strokeEnd();
  view.cursor = cell;
  if (moved) { act(did); if (!did) showMessage(); return; }
  if (Math.hypot(end[0] - start[0], end[1] - start[1]) > 0.35) return;
  tap(cell, start);
});

map.addEventListener('pointercancel', () => {
  if (!press) return;
  press = null;
  game.strokeCancel();
  paint();
});

// A long press must not open a menu in the middle of a stream.
map.addEventListener('contextmenu', (event) => event.preventDefault());

function tap(c, [x, y]) {
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const near = [fy, 1 - fx, 1 - fy, fx];
  const d = near.indexOf(Math.min(...near));
  const along = d % 2 ? fy : fx;
  if (near[d] < 0.2 && along > 0.22 && along < 0.78 && game.toggleDam(c, d)) { act(true); return; }
  if (game.flow[c] >= 0 && game.flow[c] !== SEA) act(game.erase(c));
}

// --- Keyboard -------------------------------------------------------------------

const ARROWS = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };

function describe(c) {
  const { w, clues } = game.puzzle;
  const parts = [cellName(w, c)];
  if (game.isMouth.has(c)) parts.push('river mouth');
  if (clues[c]) parts.push(`number ${clues[c]}`);
  const t = game.totals()[c];
  parts.push(t === Infinity ? 'in a loop' : `carries ${t}`);
  if (!game.isMouth.has(c)) parts.push(game.flow[c] < 0 ? 'no stream' : `flows ${DIR_NAMES[game.flow[c]]}`);
  return parts.join(', ');
}

map.addEventListener('keydown', (event) => {
  if (!game) return;
  const { key } = event;
  const { w, h } = game.puzzle;
  touch();
  if (key in ARROWS) {
    event.preventDefault();
    const d = ARROWS[key];
    if (!view.keys || !(view.cursor >= 0)) {
      view.keys = true;
      if (!(view.cursor >= 0)) { view.cursor = 0; paint(); say(describe(0)); return; }
    }
    const to = grid(w, h).nb[view.cursor * 4 + d];
    if (to < 0) { paint(); return; }
    if (event.altKey) act(game.toggleDam(view.cursor, d));
    else {
      if (event.shiftKey) {
        // Drawing out of a mouth means drawing upstream, as with a drag.
        if (game.isMouth.has(view.cursor)) act(game.drawStream(to, (d + 2) & 3));
        else act(game.drawStream(view.cursor, d));
      }
      view.cursor = to;
      paint();
    }
    if (!game.done) say(describe(view.cursor));
    return;
  }
  const low = key.toLowerCase();
  if (key === 'Delete' || key === 'Backspace') { event.preventDefault(); if (view.cursor >= 0) act(game.erase(view.cursor)); }
  else if (low === 'z' && event.shiftKey || low === 'y') { event.preventDefault(); act(game.redo()); }
  else if (low === 'z') { event.preventDefault(); act(game.undo()); }
  else if (low === 'h' && !event.ctrlKey && !event.metaKey) askHint();
});
map.addEventListener('focus', () => { if (!press && map.matches(':focus-visible')) view.keys = true; paint(); });
map.addEventListener('blur', paint);

// --- Sheets -----------------------------------------------------------------------

function dailyId(date, grade) {
  return `${date}/${grade}`;
}

function showSheet(id, puzzle, state, date) {
  sheet = { id, date };
  game = new Game(puzzle, state);
  view = { cursor: -1, keys: false };
  press = null;
  if (game.done) {
    view.reveal = 1;
    view.names = sheetNames(puzzle, game.flow).byMouth;
  }
  board.setPuzzle(puzzle);
  $('sheet-line').textContent = `${date ? `${dayName(date)}, ` : ''}${date ? puzzle.grade : GRADES[puzzle.grade].label} ${puzzle.w} × ${puzzle.h}`;
  store.keepGame(id, puzzle, game.save());
  showMessage();
  showDaily();
  fit();
}

async function openSheet(id, options, date = null) {
  const saved = store.data.games[id];
  if (saved) { loading += 1; $('wait').hidden = true; showSheet(id, saved.puzzle, saved.state, date); return; }
  loading += 1;
  const mine = loading;
  const slow = setTimeout(() => { if (mine === loading) $('wait').hidden = false; }, 250);
  try {
    const puzzle = await makePuzzle(options);
    if (mine !== loading) return;
    // An atlas entry from an older version may belong to a puzzle that its seed
    // no longer makes; then the sheet starts afresh.
    const entry = store.finished(id);
    const old = entry && isSolved(puzzle, decodeFlow(entry.flow)) ? entry : null;
    showSheet(id, puzzle, old ? { flow: old.flow, ms: old.ms, hints: old.hints, done: true } : {}, date);
  } catch (error) {
    if (mine !== loading) return;
    $('message').replaceChildren(make('p', { className: 'lead', textContent: 'That sheet could not be drawn up. Try another size or difficulty.' }));
    throw error;
  } finally {
    clearTimeout(slow);
    if (mine === loading) $('wait').hidden = true;
  }
}

function openDaily(date, grade) {
  const w = DAILY.find(([g]) => g === grade)[1];
  return openSheet(dailyId(date, grade), { seed: date, w, grade }, date);
}

function showDaily() {
  const date = dayKey();
  $('today-title').textContent = dayName(date);
  $('daily').replaceChildren(...DAILY.map(([grade, w]) => {
    const id = dailyId(date, grade);
    const done = store.finished(id);
    const begun = store.data.games[id] && /[0-3]/.test(store.data.games[id].state.flow);
    const button = make('button', { type: 'button', id: `daily-${grade}`, className: done ? 'done' : '' },
      GRADES[grade].label, make('small', { textContent: done ? clock(done.ms) : begun ? 'Begun' : `${w} × ${w}` }));
    button.setAttribute('aria-pressed', String(sheet?.id === id));
    button.setAttribute('aria-label', `${GRADES[grade].label}, ${w} by ${w}${done ? `, solved in ${clock(done.ms)}` : begun ? ', begun' : ''}`);
    button.onclick = () => openDaily(date, grade);
    return button;
  }));
}

function showAtlas() {
  const { atlas } = store.data;
  $('atlas-empty').hidden = atlas.length > 0;
  $('atlas-title').textContent = atlas.length ? `Atlas, ${plural(atlas.length, 'sheet')}` : 'Atlas';
  const shown = allPlates ? atlas : atlas.slice(0, PLATES);
  const plates = shown.map((entry) => {
    const canvas = make('canvas');
    const button = make('button', { type: 'button' }, canvas, make('b', { textContent: entry.name }),
      make('span', { textContent: `${GRADES[entry.grade].label}, ${clock(entry.ms)}` }));
    button.onclick = () => {
      if (entry.date) openDaily(entry.date, entry.grade);
      else openSheet(entry.id, { seed: entry.seed, w: entry.w, h: entry.h, grade: entry.grade });
      scrollTo({ top: 0 });
    };
    plateWatch.observe(canvas);
    canvas.entry = entry;
    return button;
  });
  if (atlas.length > shown.length) plates.push(make('button', { type: 'button', textContent: `Show all ${atlas.length}`, onclick: () => { allPlates = true; showAtlas(); } }));
  $('plates').replaceChildren(...plates);
}

/** Plates are little finished maps, painted when they come into sight. */
const plateWatch = new IntersectionObserver((seen) => {
  for (const { target, isIntersecting } of seen) {
    if (!isIntersecting) continue;
    plateWatch.unobserve(target);
    paintPlate(target);
  }
}, { rootMargin: '300px' });

function paintPlate(canvas) {
  const { entry } = canvas;
  const flow = decodeFlow(entry.flow);
  const mouths = [...flow.keys()].filter((c) => flow[c] === SEA);
  const puzzle = { w: entry.w, h: entry.h, mouths, clues: new Array(flow.length).fill(0), grade: entry.grade, seed: entry.seed };
  const small = new Board(canvas);
  small.setPuzzle(puzzle);
  small.resize(132, 2);
  canvas.style.width = '';
  canvas.style.height = '';
  small.draw({ flow, colors, reveal: 1, plate: true });
}

// --- Starting up -------------------------------------------------------------------

$('undo').onclick = () => act(game.undo());
$('redo').onclick = () => act(game.redo());
$('clear').onclick = () => act(game.clear());
$('hint').onclick = askHint;
$('totals').onchange = () => { store.data.totals = $('totals').checked; store.write(); paint(); };
$('new').onsubmit = (event) => {
  event.preventDefault();
  const w = Number($('size').value);
  const grade = $('grade').value;
  const seed = Math.floor(Math.random() * 2 ** 31).toString(36);
  openSheet(`${w}/${grade}/${seed}`, { seed, w, grade });
  scrollTo({ top: 0 });
};

function recolor() {
  colors = readColors();
  paint();
  if (store.data.atlas.length) showAtlas();
}

function start(data) {
  store = new Store(data);
  $('totals').checked = store.data.totals;
  colors = readColors();
  lastTick = Date.now();
  setInterval(tick, 1000);
  showAtlas();
  showDaily();
  const today = dayKey();
  const { open, games } = store.data;
  const last = open && games[open];
  const lastDate = open && /^\d{4}-\d\d-\d\d\//.test(open) ? open.slice(0, 10) : null;
  if (last && !last.state.done && (!lastDate || lastDate === today)) {
    showSheet(open, last.puzzle, last.state, lastDate);
  } else {
    const next = DAILY.find(([grade]) => !store.finished(dailyId(today, grade))) || DAILY[0];
    openDaily(today, next[0]);
  }
  new ResizeObserver(fit).observe($('sea'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor);
  new MutationObserver(recolor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  document.fonts?.ready.then(paint);
  let day = today;
  document.addEventListener('visibilitychange', () => {
    tick();
    if (document.hidden) { if (game) store.keepGame(sheet.id, game.puzzle, game.save()); return; }
    if (dayKey() !== day) { day = dayKey(); showDaily(); }
  });
}

const hot = window.claude?.hot;
hot?.snapshot(() => {
  if (game) store.keepGame(sheet.id, game.puzzle, game.save());
  return store.data;
});
if (hot?.ready) hot.ready(start);
else start(hot?.data);
