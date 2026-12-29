// The board. Cells are numbered row by row from the top left. A "flow" is an
// array holding, for each cell, the direction its water leaves by.

export const N = 0;
export const E = 1;
export const S = 2;
export const W = 3;
/** The water leaves the land here: only river mouths have this direction. */
export const SEA = 4;
/** Not decided yet. */
export const OPEN = -1;

export const DIRS = [N, E, S, W];
export const DIR_NAMES = ['north', 'east', 'south', 'west', 'out to sea'];

export const opposite = (d) => (d + 2) & 3;

const gridCache = new Map();

/** Neighbour table for a w × h board: `nb[cell * 4 + dir]`, or -1 off the edge. */
export function grid(w, h) {
  const key = w * 1000 + h;
  let g = gridCache.get(key);
  if (g) return g;
  const n = w * h;
  const nb = new Int16Array(n * 4).fill(-1);
  for (let c = 0; c < n; c++) {
    const x = c % w;
    const y = (c - x) / w;
    if (y > 0) nb[c * 4 + N] = c - w;
    if (x < w - 1) nb[c * 4 + E] = c + 1;
    if (y < h - 1) nb[c * 4 + S] = c + w;
    if (x > 0) nb[c * 4 + W] = c - 1;
  }
  g = { w, h, n, nb };
  gridCache.set(key, g);
  return g;
}

/** Direction from cell a to adjacent cell b, or -1 when they do not touch. */
export function dirBetween(w, a, b) {
  const d = b - a;
  if (d === -w) return N;
  if (d === w) return S;
  if (d === 1 && b % w !== 0) return E;
  if (d === -1 && a % w !== 0) return W;
  return -1;
}

/** Map reference for a cell: column letter, then row number. */
export function cellName(w, c) {
  return String.fromCharCode(65 + (c % w)) + (Math.floor(c / w) + 1);
}

/** The side of the board on which a mouth meets the sea. */
export function mouthSide(w, h, c) {
  const x = c % w;
  const y = Math.floor(c / w);
  if (y === h - 1) return S;
  if (x === w - 1) return E;
  if (x === 0) return W;
  return N;
}

/**
 * Water carried by each cell, itself included, given a full or partial flow.
 * Cells caught in or downstream of a loop have no finite answer and get
 * `Infinity`.
 */
export function totals(w, h, flow) {
  const { n, nb } = grid(w, h);
  const waiting = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const d = flow[c];
    if (d >= 0 && d < 4) waiting[nb[c * 4 + d]]++;
  }
  const total = new Array(n).fill(1);
  const done = new Uint8Array(n);
  const queue = [];
  for (let c = 0; c < n; c++) if (!waiting[c]) queue.push(c);
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    done[c] = 1;
    const d = flow[c];
    if (d >= 0 && d < 4) {
      const to = nb[c * 4 + d];
      total[to] += total[c];
      if (--waiting[to] === 0) queue.push(to);
    }
  }
  for (let c = 0; c < n; c++) if (!done[c]) total[c] = Infinity;
  return total;
}

/** Cells that lie on a closed loop of a full or partial flow. */
export function loopCells(w, h, flow) {
  const { n, nb } = grid(w, h);
  const mark = new Int16Array(n);
  const onLoop = new Set();
  for (let start = 0; start < n; start++) {
    if (mark[start]) continue;
    let c = start;
    while (c >= 0 && !mark[c]) {
      mark[c] = start + 1;
      const d = flow[c];
      c = d >= 0 && d < 4 ? nb[c * 4 + d] : -1;
    }
    if (c >= 0 && mark[c] === start + 1) {
      let k = c;
      do {
        onLoop.add(k);
        k = nb[k * 4 + flow[k]];
      } while (k !== c);
    }
  }
  return onLoop;
}

/**
 * Check a flow against the rules. This is the plain statement of the puzzle
 * and shares no code with the solvers.
 */
export function isSolved(puzzle, flow) {
  const { w, h, mouths, clues } = puzzle;
  const { n, nb } = grid(w, h);
  for (let c = 0; c < n; c++) {
    const d = flow[c];
    if (mouths.includes(c)) {
      if (d !== SEA) return false;
    } else if (!(d >= 0 && d < 4) || nb[c * 4 + d] < 0) {
      return false;
    }
  }
  const total = totals(w, h, flow);
  for (let c = 0; c < n; c++) {
    if (total[c] === Infinity) return false;
    if (clues[c] && clues[c] !== total[c]) return false;
  }
  return true;
}
