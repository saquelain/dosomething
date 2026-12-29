// A complete solver: propagation plus search. It answers "how many solutions
// are there?" and is the referee for everything else. It knows nothing about
// how a person would reason; that is logic.js.

import { grid, OPEN, SEA } from './grid.js';

/**
 * Count solutions, stopping at `limit`.
 * @returns {{count: number, solutions: Int8Array[], nodes: number, complete: boolean}}
 */
export function solve(puzzle, { limit = 2, keep = limit, maxNodes = Infinity } = {}) {
  const { w, h, mouths, clues } = puzzle;
  const { n, nb } = grid(w, h);
  const result = { count: 0, solutions: [], nodes: 0, complete: true };

  const can = new Uint8Array(n);
  const lo = new Int16Array(n);
  const hi = new Int16Array(n);
  const isMouth = new Uint8Array(n);
  for (const m of mouths) isMouth[m] = 1;
  for (let c = 0; c < n; c++) {
    if (!isMouth[c]) {
      for (let d = 0; d < 4; d++) if (nb[c * 4 + d] >= 0) can[c] |= 1 << d;
    }
    lo[c] = clues[c] || 1;
    hi[c] = clues[c] || n;
  }

  const queue = new Int16Array(n);
  const seen = new Uint8Array(n);

  /** Tighten until nothing changes. Returns false on contradiction. */
  function propagate(can, lo, hi) {
    for (let changed = true; changed; ) {
      changed = false;
      for (let v = 0; v < n; v++) {
        if (!isMouth[v] && can[v] === 0) return false;
        let forcedLo = 0;
        let allHi = 0;
        for (let d = 0; d < 4; d++) {
          const u = nb[v * 4 + d];
          if (u < 0) continue;
          const bit = 1 << ((d + 2) & 3);
          if (!(can[u] & bit)) continue;
          allHi += hi[u];
          if (can[u] === bit) forcedLo += lo[u];
        }
        if (1 + forcedLo > lo[v]) { lo[v] = 1 + forcedLo; changed = true; }
        if (1 + allHi < hi[v]) { hi[v] = 1 + allHi; changed = true; }
        if (lo[v] > hi[v]) return false;
        for (let d = 0; d < 4; d++) {
          const u = nb[v * 4 + d];
          if (u < 0) continue;
          const bit = 1 << ((d + 2) & 3);
          if (!(can[u] & bit)) continue;
          if (can[u] === bit) {
            const most = hi[v] - 1 - (forcedLo - lo[u]);
            const least = lo[v] - 1 - (allHi - hi[u]);
            if (most < hi[u]) {
              // Keep the running sums honest for the other neighbours.
              allHi -= hi[u] - most;
              hi[u] = most;
              changed = true;
            }
            if (least > lo[u]) {
              forcedLo += least - lo[u];
              lo[u] = least;
              changed = true;
            }
            if (lo[u] > hi[u]) return false;
          } else if (1 + forcedLo + lo[u] > hi[v]) {
            can[u] &= ~bit;
            allHi -= hi[u];
            changed = true;
            if (!can[u]) return false;
          } else if (1 + allHi - hi[u] < lo[v]) {
            can[u] = bit;
            forcedLo += lo[u];
            changed = true;
          }
        }
      }
      // Every cell needs a way to some mouth.
      seen.fill(0);
      let tail = 0;
      for (const m of mouths) { seen[m] = 1; queue[tail++] = m; }
      for (let i = 0; i < tail; i++) {
        const v = queue[i];
        for (let d = 0; d < 4; d++) {
          const u = nb[v * 4 + d];
          if (u >= 0 && !seen[u] && can[u] & (1 << ((d + 2) & 3))) {
            seen[u] = 1;
            queue[tail++] = u;
          }
        }
      }
      if (tail < n) return false;
    }
    return true;
  }

  function search(can, lo, hi) {
    if (result.nodes >= maxNodes) { result.complete = false; return; }
    result.nodes++;
    if (!propagate(can, lo, hi)) return;
    let best = -1;
    let bestCount = 9;
    for (let c = 0; c < n; c++) {
      if (isMouth[c]) continue;
      const m = can[c];
      const k = (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
      if (k > 1 && k < bestCount) {
        best = c;
        bestCount = k;
        if (k === 2) break;
      }
    }
    if (best < 0) {
      // All cells decided and all of them reach a mouth, so the bounds have
      // closed on the true totals and every clue has been met.
      result.count++;
      if (result.solutions.length < keep) {
        const flow = new Int8Array(n).fill(OPEN);
        for (let c = 0; c < n; c++) flow[c] = isMouth[c] ? SEA : 31 - Math.clz32(can[c]);
        result.solutions.push(flow);
      }
      return;
    }
    for (let d = 0; d < 4 && result.count < limit; d++) {
      if (!(can[best] & (1 << d))) continue;
      const can2 = can.slice();
      can2[best] = 1 << d;
      search(can2, lo.slice(), hi.slice());
    }
  }

  search(can, lo, hi);
  return result;
}

/** True when the puzzle has exactly one solution. */
export function isUnique(puzzle) {
  return solve(puzzle, { limit: 2, keep: 0 }).count === 1;
}
