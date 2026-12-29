// Making puzzles: draw a random river system, then take clues away for as
// long as the rest can still be reasoned out.

import { Rng } from './rng.js';
import { grid, SEA, opposite, totals } from './grid.js';
import { grade, reason } from './logic.js';

/** Put mouths on the coast, well apart. */
export function pickMouths(rng, w, h, count) {
  const coast = [];
  for (let c = 0; c < w * h; c++) {
    const x = c % w;
    const y = Math.floor(c / w);
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) coast.push(c);
  }
  const apart = Math.floor((w + h) / count);
  for (;;) {
    const mouths = [];
    rng.shuffle(coast);
    for (const c of coast) {
      const far = mouths.every((m) => Math.abs((m % w) - (c % w)) + Math.abs(Math.floor(m / w) - Math.floor(c / w)) >= apart);
      if (far) mouths.push(c);
      if (mouths.length === count) return mouths.sort((a, b) => a - b);
    }
  }
}

/** A uniformly random river system (Wilson's algorithm). */
export function wilson(rng, w, h, mouths) {
  const { n, nb } = grid(w, h);
  const flow = new Int8Array(n).fill(-1);
  const done = new Uint8Array(n);
  for (const m of mouths) { flow[m] = SEA; done[m] = 1; }
  for (const start of rng.shuffle([...Array(n).keys()])) {
    let c = start;
    while (!done[c]) {
      let d;
      do d = rng.below(4); while (nb[c * 4 + d] < 0);
      flow[c] = d;
      c = nb[c * 4 + d];
    }
    for (c = start; !done[c]; c = nb[c * 4 + flow[c]]) done[c] = 1;
  }
  return flow;
}

/** Rivers that grow back from the mouths, giving broad, bushy basins. */
export function grow(rng, w, h, mouths) {
  const { n, nb } = grid(w, h);
  const flow = new Int8Array(n).fill(-1);
  const front = [];
  const reach = (c) => {
    for (let d = 0; d < 4; d++) {
      const u = nb[c * 4 + d];
      if (u >= 0 && flow[u] < 0) front.push([u, opposite(d)]);
    }
  };
  for (const m of mouths) flow[m] = SEA;
  for (const m of mouths) reach(m);
  while (front.length) {
    // Leaning towards recent cells makes longer streams.
    const i = rng.chance(1, 2) ? front.length - 1 - rng.below(Math.min(3, front.length)) : rng.below(front.length);
    const [c, d] = front[i];
    front[i] = front[front.length - 1];
    front.pop();
    if (flow[c] >= 0) continue;
    flow[c] = d;
    reach(c);
  }
  return flow;
}

/**
 * Remove clues for as long as `ok(puzzle)` holds, never going below `floor`.
 * The 1s go first: a board full of springs gives itself away. With `pairs`, a
 * clue and its half-turn partner go together, which gives a tidier board.
 */
function thin(rng, puzzle, ok, { pairs, floor }) {
  const n = puzzle.w * puzzle.h;
  const clues = puzzle.clues.slice();
  const current = { ...puzzle, clues };
  const partner = (c) => (pairs ? n - 1 - c : c);
  const cells = rng.shuffle([...Array(n).keys()]).filter((c) => c <= partner(c) || !pairs);
  const isSpring = (c) => Math.min(clues[c], clues[partner(c)]) === 1;
  const order = [...cells.filter(isSpring), ...cells.filter((c) => !isSpring(c))];
  let left = n;
  for (const c of order) {
    const group = partner(c) === c ? [c] : [c, partner(c)];
    if (left - group.length < floor) continue;
    const kept = group.map((k) => clues[k]);
    for (const k of group) clues[k] = 0;
    if (ok(current)) left -= group.length;
    else group.forEach((k, i) => { clues[k] = kept[i]; });
  }
  return { puzzle: current, left };
}

/**
 * The named difficulties. `level` is the hardest kind of rule a solver may
 * need. Easy uses the same rules as Medium but keeps extra clues, so there is
 * nearly always more than one place to make progress.
 */
export const GRADES = {
  easy: { label: 'Easy', level: 2, atLeast: 1, keep: 0.56, pairs: true },
  medium: { label: 'Medium', level: 2, atLeast: 2, keep: 0, pairs: false },
  hard: { label: 'Hard', level: 3, atLeast: 3, keep: 0, pairs: false },
  expert: { label: 'Expert', level: 4, atLeast: 4, keep: 0, pairs: false },
};

/** How many clue removals to try on each river system; the sparsest wins. */
const ORDERS = 3;

/**
 * Make a puzzle from a seed. The same arguments always give the same puzzle.
 * @returns {{w, h, mouths, clues, solution, grade, level, score, seed, tries}}
 */
export function generate({ seed, w = 7, h = w, grade: name = 'medium', mouths: wanted }) {
  const target = GRADES[name];
  if (!target) throw new Error(`unknown grade: ${name}`);
  const rng = new Rng(`tributary/${w}x${h}/${name}/${seed}`);
  const area = w * h;
  const ok = (p) => reason(p, target.level).solved;
  const options = { pairs: target.pairs, floor: Math.round(area * target.keep) };
  for (let tries = 1; ; tries++) {
    const count = wanted ?? 1 + rng.below(area < 30 ? 2 : 3);
    const mouths = pickMouths(rng, w, h, count);
    const flow = (rng.chance(1, 2) ? wilson : grow)(rng, w, h, mouths);
    const full = { w, h, mouths, clues: totals(w, h, flow) };
    if (!ok(full)) continue;
    let best = null;
    for (let i = 0; i < ORDERS; i++) {
      const made = thin(rng, full, ok, options);
      const g = grade(made.puzzle);
      if (g.level < target.atLeast || g.level > target.level) continue;
      if (!best || made.left < best.left) best = { ...made, g };
    }
    if (!best) continue;
    return {
      ...best.puzzle, solution: Array.from(flow), grade: name, level: best.g.level, score: best.g.score, seed: String(seed), tries,
    };
  }
}
