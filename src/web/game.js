// One puzzle in play: what has been drawn, and how it may change. No DOM here.

import { grid, dirBetween, opposite, isSolved, totals, SEA, OPEN } from '../core/grid.js';

/** A border between two cells, named by the cell above or left of it. */
export function borderKey(w, c, d) {
  if (d === 0) return (c - w) * 2 + 1;
  if (d === 3) return (c - 1) * 2;
  return c * 2 + (d === 2 ? 1 : 0);
}

export class Game {
  constructor(puzzle, saved = {}) {
    this.puzzle = puzzle;
    this.isMouth = new Set(puzzle.mouths);
    this.flow = saved.flow ? decodeFlow(saved.flow) : this.blank();
    this.dams = new Set(saved.dams || []);
    this.ms = saved.ms || 0;
    this.hints = saved.hints || 0;
    this.done = Boolean(saved.done);
    this.past = [];
    this.future = [];
    this.stroke = null;
  }

  blank() {
    const flow = new Array(this.puzzle.w * this.puzzle.h).fill(OPEN);
    for (const m of this.puzzle.mouths) flow[m] = SEA;
    return flow;
  }

  save() {
    return { flow: encodeFlow(this.flow), dams: [...this.dams], ms: Math.round(this.ms), hints: this.hints, done: this.done };
  }

  // --- History ---------------------------------------------------------------

  snapshot() {
    return { flow: this.flow.slice(), dams: new Set(this.dams) };
  }

  /** Run a change as one undoable move. Returns true if it changed anything. */
  move(change) {
    if (this.done) return false;
    const before = this.snapshot();
    change();
    return this.commit(before);
  }

  commit(before) {
    const same = before.flow.every((d, c) => d === this.flow[c])
      && before.dams.size === this.dams.size && [...before.dams].every((k) => this.dams.has(k));
    if (same) return false;
    this.past.push(before);
    this.future.length = 0;
    this.done = isSolved(this.puzzle, this.flow);
    return true;
  }

  undo() {
    return this.travel(this.past, this.future);
  }

  redo() {
    return this.travel(this.future, this.past);
  }

  travel(from, to) {
    if (this.done || !from.length) return false;
    to.push(this.snapshot());
    ({ flow: this.flow, dams: this.dams } = from.pop());
    this.done = isSolved(this.puzzle, this.flow);
    return true;
  }

  clear() {
    return this.move(() => { this.flow = this.blank(); this.dams = new Set(); });
  }

  /** Start a finished sheet over. */
  restart() {
    Object.assign(this, { flow: this.blank(), dams: new Set(), past: [], future: [], ms: 0, hints: 0, done: false });
  }

  // --- Single changes ------------------------------------------------------------

  /** Point cell c's stream in direction d, clearing whatever is in the way. */
  put(c, d) {
    const { w, h } = this.puzzle;
    const to = grid(w, h).nb[c * 4 + d];
    if (to < 0 || this.isMouth.has(c)) return;
    this.flow[c] = d;
    if (this.flow[to] === opposite(d)) this.flow[to] = OPEN;
    this.dams.delete(borderKey(w, c, d));
  }

  drawStream(c, d) {
    return this.move(() => this.put(c, d));
  }

  erase(c) {
    return this.move(() => { if (!this.isMouth.has(c)) this.flow[c] = OPEN; });
  }

  /** Mark or unmark a border as one no stream crosses. */
  toggleDam(c, d) {
    const { w, h } = this.puzzle;
    const to = grid(w, h).nb[c * 4 + d];
    if (to < 0) return false;
    return this.move(() => {
      const key = borderKey(w, c, d);
      if (this.dams.delete(key)) return;
      this.dams.add(key);
      if (this.flow[c] === d) this.flow[c] = OPEN;
      if (this.flow[to] === opposite(d)) this.flow[to] = OPEN;
    });
  }

  // --- Dragging --------------------------------------------------------------------
  // A drag runs downstream from where it starts. Started on a mouth it runs
  // upstream instead, since nothing flows out of a mouth but into the sea.

  strokeStart(c) {
    if (this.done) return;
    this.stroke = { before: this.snapshot(), path: [c], undo: [], up: this.isMouth.has(c) };
  }

  /** Extend the drag to cell k. Returns true if the board changed. */
  strokeTo(k) {
    const s = this.stroke;
    if (!s) return false;
    const { w } = this.puzzle;
    let changed = false;
    // Walk there cell by cell if the pointer skipped some.
    for (let guard = 0; guard < 64; guard++) {
      const last = s.path[s.path.length - 1];
      if (last === k) break;
      const dx = (k % w) - (last % w);
      const dy = Math.floor(k / w) - Math.floor(last / w);
      const next = Math.abs(dx) >= Math.abs(dy) ? last + Math.sign(dx) : last + Math.sign(dy) * w;
      if (!this.strokeStep(next)) break;
      changed = true;
    }
    return changed;
  }

  strokeStep(k) {
    const s = this.stroke;
    const last = s.path[s.path.length - 1];
    if (s.path.length > 1 && s.path[s.path.length - 2] === k) {
      // Going back over the last step takes it back.
      const old = s.undo.pop();
      this.flow = old.flow;
      this.dams = old.dams;
      s.path.pop();
      return true;
    }
    const from = s.up ? k : last;
    const to = s.up ? last : k;
    if (this.isMouth.has(from)) return false;
    s.undo.push(this.snapshot());
    s.path.push(k);
    this.put(from, dirBetween(this.puzzle.w, from, to));
    return true;
  }

  /** Finish the drag. Returns true if it amounted to a move. */
  strokeEnd() {
    const s = this.stroke;
    this.stroke = null;
    return s ? this.commit(s.before) : false;
  }

  strokeCancel() {
    const s = this.stroke;
    this.stroke = null;
    if (s) ({ flow: this.flow, dams: this.dams } = s.before);
  }

  // --- Reading the board ----------------------------------------------------------

  totals() {
    return totals(this.puzzle.w, this.puzzle.h, this.flow);
  }

  /** How many cells already drain all the way to the sea. */
  drained() {
    const sum = this.totals();
    return this.puzzle.mouths.reduce((n, m) => n + (sum[m] === Infinity ? 0 : sum[m]), 0);
  }
}

export const encodeFlow = (flow) => Array.from(flow, (d) => (d === OPEN ? '.' : d)).join('');
export const decodeFlow = (text) => Array.from(text, (ch) => (ch === '.' ? OPEN : Number(ch)));
