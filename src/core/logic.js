// A solver that reasons the way a careful person would, and can say why.
//
// Each conclusion is stored as a fact together with the facts it rests on.
// That gives two things for free: a puzzle's difficulty is read off the rules
// it needed, and a hint is the short chain of facts behind one new stream.
//
// Facts come in four kinds:
//   out u d    the water in cell u leaves by direction d
//   not u d    it does not
//   lo  u v    cell u carries at least v
//   hi  u v    cell u carries at most v

import { grid, OPEN, SEA, opposite } from './grid.js';

/** The rules, with the level of play each belongs to and its cost in a hint. */
export const RULES = {
  clue: { level: 0, cost: 0 },
  drawn: { level: 0, cost: 0 },
  back: { level: 0, cost: 0 },
  only: { level: 1, cost: 1 },
  upstream: { level: 1, cost: 1 },
  full: { level: 1, cost: 1 },
  exit: { level: 1, cost: 1 },
  need: { level: 1, cost: 2 },
  loop: { level: 1, cost: 2 },
  supply: { level: 2, cost: 3 },
  share: { level: 2, cost: 3 },
  rest: { level: 2, cost: 3 },
  reach: { level: 3, cost: 5 },
  escape: { level: 3, cost: 5 },
  pocket: { level: 3, cost: 5 },
  balance: { level: 3, cost: 5 },
  trunk: { level: 3, cost: 6 },
  combine: { level: 4, cost: 8 },
};

export class Reasoner {
  /**
   * @param puzzle the board
   * @param drawn  streams to take as given (they must be right)
   */
  constructor(puzzle, drawn = null) {
    const { w, h, mouths, clues } = puzzle;
    const { n, nb } = grid(w, h);
    this.puzzle = puzzle;
    this.n = n;
    this.nb = nb;
    this.facts = [];
    this.bad = false;
    this.isMouth = new Uint8Array(n);
    for (const m of mouths) this.isMouth[m] = 1;

    this.out = new Int8Array(n).fill(OPEN);
    this.outFact = new Int32Array(n).fill(-1);
    this.can = new Uint8Array(n);
    this.notFact = new Int32Array(n * 4).fill(-1);
    this.lo = new Int16Array(n);
    this.hi = new Int16Array(n);
    this.loFact = new Int32Array(n).fill(-1);
    this.hiFact = new Int32Array(n).fill(-1);
    this.open = 0;

    for (let c = 0; c < n; c++) {
      this.lo[c] = 1;
      // Every other mouth keeps at least its own cell's water.
      this.hi[c] = n - mouths.length + (this.isMouth[c] ? 1 : 0);
      if (this.isMouth[c]) {
        this.out[c] = SEA;
      } else {
        this.open++;
        for (let d = 0; d < 4; d++) if (nb[c * 4 + d] >= 0) this.can[c] |= 1 << d;
      }
    }
    for (let c = 0; c < n; c++) {
      if (!clues[c]) continue;
      const f = this.add('clue', { kind: 'is', u: c, v: clues[c] }, []);
      this.lo[c] = this.hi[c] = clues[c];
      this.loFact[c] = this.hiFact[c] = f;
    }
    if (drawn) {
      for (let c = 0; c < n; c++) if (drawn[c] >= 0 && drawn[c] < 4) this.setOut(c, drawn[c], 'drawn', []);
    }
  }

  // --- Recording facts -----------------------------------------------------

  add(rule, what, because, extra) {
    this.facts.push({ rule, ...what, because: [...new Set(because.filter((f) => f >= 0))], ...extra });
    return this.facts.length - 1;
  }

  setOut(u, d, rule, because, extra) {
    if (this.out[u] === d) return false;
    if (!(this.can[u] & (1 << d))) { this.bad = true; return false; }
    const f = this.add(rule, { kind: 'out', u, d }, because, extra);
    this.out[u] = d;
    this.outFact[u] = f;
    this.open--;
    for (let k = 0; k < 4; k++) {
      if (k !== d && this.can[u] & (1 << k)) this.notFact[u * 4 + k] = f;
    }
    this.can[u] = 1 << d;
    // Water cannot come straight back.
    const v = this.nb[u * 4 + d];
    this.setNot(v, opposite(d), 'back', [f]);
    return true;
  }

  setNot(u, d, rule, because, extra) {
    if (this.isMouth[u] || !(this.can[u] & (1 << d))) return false;
    if (this.out[u] === d) { this.bad = true; return false; }
    this.notFact[u * 4 + d] = this.add(rule, { kind: 'not', u, d }, because, extra);
    this.can[u] &= ~(1 << d);
    if (!this.can[u]) this.bad = true;
    return true;
  }

  setLo(u, v, rule, because, extra) {
    if (v <= this.lo[u]) return false;
    this.loFact[u] = this.add(rule, { kind: 'lo', u, v }, because, extra);
    this.lo[u] = v;
    if (v > this.hi[u]) this.bad = true;
    return true;
  }

  setHi(u, v, rule, because, extra) {
    if (v >= this.hi[u]) return false;
    this.hiFact[u] = this.add(rule, { kind: 'hi', u, v }, because, extra);
    this.hi[u] = v;
    if (v < this.lo[u]) this.bad = true;
    return true;
  }

  // --- Looking around ------------------------------------------------------

  /** Neighbours of v that may still flow into it. */
  inflows(v) {
    const list = [];
    for (let d = 0; d < 4; d++) {
      const u = this.nb[v * 4 + d];
      if (u >= 0 && this.can[u] & (1 << opposite(d))) {
        list.push({ u, d: opposite(d), sure: this.out[u] === opposite(d) });
      }
    }
    return list;
  }

  /** Why the neighbours that cannot flow into v cannot. */
  whyClosed(v) {
    const why = [];
    for (let d = 0; d < 4; d++) {
      const u = this.nb[v * 4 + d];
      if (u >= 0 && !(this.can[u] & (1 << opposite(d)))) why.push(this.notFact[u * 4 + opposite(d)]);
    }
    return why;
  }

  // --- Level 1: one cell and its neighbours ----------------------------------

  /** With one mouth, all the water leaves by it. */
  ruleOnly() {
    const { mouths } = this.puzzle;
    return mouths.length === 1 && this.setLo(mouths[0], this.n, 'only', []);
  }

  /** Add up what is already drawn into each cell. */
  ruleUpstream() {
    let any = false;
    for (let v = 0; v < this.n; v++) {
      const sure = this.inflows(v).filter((x) => x.sure);
      if (!sure.length) continue;
      let sum = 1;
      for (const x of sure) sum += this.lo[x.u];
      if (sum <= this.lo[v]) continue;
      const why = [];
      for (const x of sure) why.push(this.outFact[x.u], this.loFact[x.u]);
      any = this.setLo(v, sum, 'upstream', why, { from: sure.map((x) => x.u) }) || any;
    }
    return any;
  }

  /** No room: the extra water would take the cell past what it can carry. */
  ruleFull() {
    let any = false;
    for (let v = 0; v < this.n; v++) {
      const list = this.inflows(v);
      const sure = list.filter((x) => x.sure);
      let sum = 0;
      for (const x of sure) sum += this.lo[x.u];
      for (const x of list) {
        if (x.sure || 1 + sum + this.lo[x.u] <= this.hi[v]) continue;
        const why = [this.hiFact[v], this.loFact[x.u]];
        for (const y of sure) why.push(this.outFact[y.u], this.loFact[y.u]);
        any = this.setNot(x.u, x.d, 'full', why, {
          into: v, room: this.hi[v] - 1 - sum, held: sum, brings: this.lo[x.u], cap: this.hi[v],
        }) || any;
      }
    }
    return any;
  }

  /** One way out. */
  ruleExit() {
    let any = false;
    for (let u = 0; u < this.n; u++) {
      const m = this.can[u];
      if (this.out[u] !== OPEN || (m & (m - 1))) continue;
      const d = 31 - Math.clz32(m);
      const why = [];
      for (let k = 0; k < 4; k++) if (k !== d) why.push(this.notFact[u * 4 + k]);
      any = this.setOut(u, d, 'exit', why) || any;
    }
    return any;
  }

  /** The cell cannot reach its number without this neighbour. */
  ruleNeed() {
    let any = false;
    for (let v = 0; v < this.n; v++) {
      if (this.lo[v] < 2) continue;
      const list = this.inflows(v);
      let sum = 0;
      for (const x of list) sum += this.hi[x.u];
      for (const x of list) {
        if (x.sure || 1 + sum - this.hi[x.u] >= this.lo[v]) continue;
        const why = [this.loFact[v], ...this.whyClosed(v)];
        const others = list.filter((y) => y !== x);
        // With no other neighbour left, how much the others carry is beside the point.
        for (const y of others) why.push(this.hiFact[y.u]);
        any = this.setOut(x.u, x.d, 'need', why, {
          into: v, floor: this.lo[v], others: others.map((y) => y.u), most: 1 + sum - this.hi[x.u],
        }) || any;
      }
    }
    return any;
  }

  /** Following the drawn stream from the neighbour comes back here. */
  ruleLoop() {
    let any = false;
    for (let u = 0; u < this.n; u++) {
      if (this.out[u] !== OPEN) continue;
      for (let d = 0; d < 4; d++) {
        if (!(this.can[u] & (1 << d))) continue;
        const path = [];
        const why = [];
        let k = this.nb[u * 4 + d];
        while (k !== u && this.out[k] >= 0 && this.out[k] < 4 && path.length <= this.n) {
          path.push(k);
          why.push(this.outFact[k]);
          k = this.nb[k * 4 + this.out[k]];
        }
        if (k === u) any = this.setNot(u, d, 'loop', why, { path }) || any;
      }
    }
    return any;
  }

  // --- Level 2: how much, not only which way -------------------------------

  /** At most the sum of everything that could still flow in. */
  ruleSupply() {
    let any = false;
    for (let v = 0; v < this.n; v++) {
      const list = this.inflows(v);
      let sum = 1;
      for (const x of list) sum += this.hi[x.u];
      if (sum >= this.hi[v]) continue;
      const why = this.whyClosed(v);
      for (const x of list) why.push(this.hiFact[x.u]);
      any = this.setHi(v, sum, 'supply', why, { from: list.map((x) => x.u) }) || any;
    }
    return any;
  }

  /** A stream that joins v must leave room for v's own cell and its others. */
  ruleShare() {
    let any = false;
    for (let v = 0; v < this.n; v++) {
      const sure = this.inflows(v).filter((x) => x.sure);
      let sum = 0;
      for (const x of sure) sum += this.lo[x.u];
      for (const x of sure) {
        const most = this.hi[v] - 1 - (sum - this.lo[x.u]);
        if (most >= this.hi[x.u]) continue;
        const why = [this.hiFact[v], this.outFact[x.u]];
        for (const y of sure) if (y !== x) why.push(this.outFact[y.u], this.loFact[y.u]);
        any = this.setHi(x.u, most, 'share', why, {
          into: v, cap: this.hi[v], others: sure.filter((y) => y !== x).map((y) => y.u),
        }) || any;
      }
    }
    return any;
  }

  /** What the other neighbours cannot supply must come down this one. */
  ruleRest() {
    let any = false;
    for (let v = 0; v < this.n; v++) {
      if (this.lo[v] < 2) continue;
      const list = this.inflows(v);
      let sum = 0;
      for (const x of list) sum += this.hi[x.u];
      for (const x of list) {
        if (!x.sure) continue;
        const least = this.lo[v] - 1 - (sum - this.hi[x.u]);
        if (least <= this.lo[x.u]) continue;
        const why = [this.loFact[v], this.outFact[x.u], ...this.whyClosed(v)];
        const others = list.filter((y) => y !== x);
        for (const y of others) why.push(this.hiFact[y.u]);
        any = this.setLo(x.u, least, 'rest', why, {
          into: v, floor: this.lo[v], others: others.map((y) => y.u),
        }) || any;
      }
    }
    return any;
  }

  // --- Level 3: regions -------------------------------------------------------

  /** Cells with some way to `targets` that avoids cell `without`. */
  upstreamOf(targets, without) {
    const seen = new Uint8Array(this.n);
    const queue = [];
    for (const t of targets) if (t !== without) { seen[t] = 1; queue.push(t); }
    for (let i = 0; i < queue.length; i++) {
      const v = queue[i];
      for (let d = 0; d < 4; d++) {
        const u = this.nb[v * 4 + d];
        if (u >= 0 && u !== without && !seen[u] && this.can[u] & (1 << opposite(d))) {
          seen[u] = 1;
          queue.push(u);
        }
      }
    }
    return seen;
  }

  /** Why no cell of `inside` flows straight into a cell outside it, bar `gate`. */
  whySealed(inside, gate) {
    const why = [];
    for (let u = 0; u < this.n; u++) {
      if (!inside[u] || this.isMouth[u]) continue;
      for (let d = 0; d < 4; d++) {
        const x = this.nb[u * 4 + d];
        if (x >= 0 && !inside[x] && x !== gate) why.push(this.notFact[u * 4 + d]);
      }
    }
    return why;
  }

  /**
   * Take one cell away and see which cells are cut off from the sea. All of
   * them must drain through it, which puts a floor under its flow (pocket),
   * and it must not flow into any of them (escape).
   */
  rulePocketEscape() {
    let any = false;
    const { mouths } = this.puzzle;
    for (let u = 0; u < this.n; u++) {
      const free = this.upstreamOf(mouths, u);
      const cut = new Uint8Array(this.n);
      let size = 0;
      for (let c = 0; c < this.n; c++) if (!free[c] && c !== u) { cut[c] = 1; size++; }
      if (!size) continue;
      const region = [];
      for (let c = 0; c < this.n; c++) if (cut[c]) region.push(c);
      if (size + 1 > this.lo[u]) {
        any = this.setLo(u, size + 1, 'pocket', this.whySealed(cut, u), { region }) || any;
      }
      if (this.out[u] !== OPEN) continue;
      for (let d = 0; d < 4; d++) {
        const v = this.nb[u * 4 + d];
        if (v < 0 || !cut[v] || !(this.can[u] & (1 << d))) continue;
        // Only the part of the pocket that v can get to matters here.
        const part = new Uint8Array(this.n);
        const queue = [v];
        part[v] = 1;
        for (let i = 0; i < queue.length; i++) {
          for (let k = 0; k < 4; k++) {
            const x = this.nb[queue[i] * 4 + k];
            if (x >= 0 && x !== u && !part[x] && this.can[queue[i]] & (1 << k)) { part[x] = 1; queue.push(x); }
          }
        }
        any = this.setNot(u, d, 'escape', this.whySealed(part, u), { region: queue }) || any;
      }
    }
    return any;
  }

  /** Steps between two cells if nothing were in the way. */
  apart(a, b) {
    const { w } = this.puzzle;
    return Math.abs((a % w) - (b % w)) + Math.abs(Math.floor(a / w) - Math.floor(b / w));
  }

  /**
   * No more water than there are cells able to send it. A cell is out of the
   * running when its own flow, growing by one a step, would be too big on
   * arrival.
   */
  ruleReach() {
    let any = false;
    const { nb, n } = this;
    for (let v = 0; v < n; v++) {
      if (this.hi[v] === 1) continue;
      const seen = new Uint8Array(n);
      const region = [v];
      const why = [];
      seen[v] = 1;
      for (let i = 0; i < region.length; i++) {
        for (let d = 0; d < 4; d++) {
          const u = nb[region[i] * 4 + d];
          if (u < 0 || seen[u] || !(this.can[u] & (1 << opposite(d)))) continue;
          if (this.lo[u] + this.apart(u, v) > this.hi[v]) continue;
          seen[u] = 1;
          region.push(u);
        }
      }
      if (region.length >= this.hi[v]) continue;
      for (const x of region) {
        for (let d = 0; d < 4; d++) {
          const u = nb[x * 4 + d];
          if (u < 0 || seen[u] || this.isMouth[u]) continue;
          if (this.can[u] & (1 << opposite(d))) why.push(this.loFact[u], this.hiFact[v]);
          else why.push(this.notFact[u * 4 + opposite(d)]);
        }
      }
      any = this.setHi(v, region.length, 'reach', why, { region: region.sort((a, b) => a - b) }) || any;
    }
    return any;
  }

  /**
   * Two flows too big to sit side by side on this board must be on one river,
   * the smaller upstream. So the smaller has to leave by a side from which it
   * can still get to the larger, gaining at least one cell a step.
   */
  ruleTrunk() {
    let any = false;
    const { nb, n, isMouth } = this;
    const { mouths } = this.puzzle;
    for (let b = 0; b < n; b++) {
      if (this.out[b] !== OPEN || this.lo[b] < 2) continue;
      for (let a = 0; a < n; a++) {
        if (a === b || this.lo[a] < this.hi[b]) continue;
        const rest = n - mouths.length + isMouth[a];
        if (this.lo[a] + this.lo[b] <= rest) continue;
        const spare = this.hi[a] - this.lo[b];
        for (let d = 0; d < 4; d++) {
          if (!(this.can[b] & (1 << d))) continue;
          const start = nb[b * 4 + d];
          if (start === a) continue;
          const fits = (x, steps) => steps + this.apart(x, a) <= spare
            && this.lo[b] + steps <= this.hi[x]
            && this.lo[x] + this.apart(x, a) <= this.hi[a];
          const steps = new Int16Array(n).fill(-1);
          const region = [];
          const barred = [];
          let found = false;
          if (fits(start, 1)) { steps[start] = 1; region.push(start); } else barred.push(start);
          for (let i = 0; i < region.length && !found; i++) {
            const x = region[i];
            for (let k = 0; k < 4; k++) {
              const y = nb[x * 4 + k];
              if (y < 0 || y === b || steps[y] >= 0 || !(this.can[x] & (1 << k))) continue;
              if (y === a) { found = true; break; }
              if (!fits(y, steps[x] + 1)) { barred.push(y); continue; }
              steps[y] = steps[x] + 1;
              region.push(y);
            }
          }
          if (found) continue;
          const why = [this.loFact[a], this.hiFact[a], this.loFact[b], this.hiFact[b]];
          for (const x of region) for (let k = 0; k < 4; k++) if (nb[x * 4 + k] !== b) why.push(this.notFact[x * 4 + k]);
          for (const x of barred) why.push(this.loFact[x], this.hiFact[x]);
          any = this.setNot(b, d, 'trunk', why, {
            big: a, region: [...new Set([...region, ...barred])], sum: this.lo[a] + this.lo[b], rest,
          }) || any;
        }
        if (this.bad) return false;
      }
    }
    return any;
  }

  /** The mouths together carry every cell on the board. */
  ruleBalance() {
    const { mouths } = this.puzzle;
    if (mouths.length === 1) return false; // ruleOnly has said it
    let any = false;
    for (const m of mouths) {
      const others = mouths.filter((x) => x !== m);
      let least = this.n;
      let most = this.n;
      for (const x of others) { least -= this.hi[x]; most -= this.lo[x]; }
      any = this.setLo(m, least, 'balance', others.map((x) => this.hiFact[x]), { others }) || any;
      any = this.setHi(m, most, 'balance', others.map((x) => this.loFact[x]), { others }) || any;
    }
    return any;
  }

  // --- Level 4: combinations ---------------------------------------------------

  /** Try every set of inflows and keep what the workable ones agree on. */
  ruleCombine() {
    let any = false;
    for (let v = 0; v < this.n; v++) {
      const list = this.inflows(v);
      const k = list.length;
      if (!k) continue;
      let must = 0;
      list.forEach((x, i) => { if (x.sure) must |= 1 << i; });
      const low = this.lo[v] - 1;
      const high = this.hi[v] - 1;
      let every = (1 << k) - 1;
      let some = 0;
      const least = new Array(k).fill(Infinity);
      const most = new Array(k).fill(0);
      let sets = 0;
      let floor = Infinity;
      let ceil = 0;
      for (let s = 0; s < 1 << k; s++) {
        if ((s & must) !== must) continue;
        let a = 0;
        let b = 0;
        for (let i = 0; i < k; i++) if (s & (1 << i)) { a += this.lo[list[i].u]; b += this.hi[list[i].u]; }
        if (a > high || b < low) continue;
        sets++;
        every &= s;
        some |= s;
        floor = Math.min(floor, Math.max(a, low));
        ceil = Math.max(ceil, Math.min(b, high));
        for (let i = 0; i < k; i++) {
          if (!(s & (1 << i))) continue;
          const { u } = list[i];
          least[i] = Math.min(least[i], Math.max(this.lo[u], low - (b - this.hi[u])));
          most[i] = Math.max(most[i], Math.min(this.hi[u], high - (a - this.lo[u])));
        }
      }
      if (!sets) { this.bad = true; return false; }
      const why = () => {
        const f = [this.loFact[v], this.hiFact[v], ...this.whyClosed(v)];
        for (const x of list) f.push(this.loFact[x.u], this.hiFact[x.u], x.sure ? this.outFact[x.u] : -1);
        return f;
      };
      const before = this.facts.length;
      const extra = { into: v, from: list.map((x) => x.u), low: low + 1, high: high + 1 };
      const reasons = why();
      for (let i = 0; i < k; i++) {
        const { u, d, sure } = list[i];
        if (!sure && every & (1 << i)) this.setOut(u, d, 'combine', reasons, extra);
        else if (!sure && !(some & (1 << i))) this.setNot(u, d, 'combine', reasons, extra);
        if (sure || every & (1 << i)) {
          this.setLo(u, least[i], 'combine', reasons, extra);
          this.setHi(u, most[i], 'combine', reasons, extra);
        }
      }
      this.setLo(v, floor + 1, 'combine', reasons, extra);
      this.setHi(v, ceil + 1, 'combine', reasons, extra);
      if (this.facts.length > before) any = true;
      if (this.bad) return false;
    }
    return any;
  }

  // --- Driving -------------------------------------------------------------------

  /** Apply the easiest rules that still say something. Returns their level, or 0. */
  step(maxLevel = 4) {
    const levels = [
      [this.ruleOnly, this.ruleUpstream, this.ruleFull, this.ruleExit, this.ruleNeed, this.ruleLoop],
      [this.ruleSupply, this.ruleShare, this.ruleRest],
      [this.ruleBalance, this.rulePocketEscape, this.ruleReach, this.ruleTrunk],
      [this.ruleCombine],
    ];
    for (let level = 1; level <= maxLevel; level++) {
      let any = false;
      for (const rule of levels[level - 1]) {
        any = rule.call(this) || any;
        if (this.bad) return 0;
      }
      if (any) return level;
    }
    return 0;
  }

  /** Reason as far as the rules go. */
  run(maxLevel = 4) {
    let top = 0;
    const uses = [0, 0, 0, 0, 0];
    while (this.open > 0) {
      const level = this.step(maxLevel);
      if (!level) break;
      uses[level]++;
      top = Math.max(top, level);
    }
    return { solved: this.open === 0 && !this.bad, level: top, uses };
  }

  /** The facts behind fact `id`, itself last, in an order that reads forwards. */
  chain(id) {
    const wanted = new Set();
    const stack = [id];
    while (stack.length) {
      const f = stack.pop();
      if (wanted.has(f)) continue;
      wanted.add(f);
      stack.push(...this.facts[f].because);
    }
    return [...wanted].sort((a, b) => a - b).map((f) => ({ id: f, ...this.facts[f] }));
  }
}

/** Can the puzzle be finished by reasoning alone, using rules up to `maxLevel`? */
export function reason(puzzle, maxLevel = 4) {
  const r = new Reasoner(puzzle);
  const result = r.run(maxLevel);
  return { ...result, flow: r.out, reasoner: r };
}

/**
 * Measure a puzzle: the hardest rule level it needs, and a score that grows
 * with how often the harder rules are needed.
 */
export function grade(puzzle) {
  const { solved, level, uses } = reason(puzzle);
  const score = uses[1] + uses[2] * 3 + uses[3] * 8 + uses[4] * 15;
  return { solved, level, score, uses };
}
