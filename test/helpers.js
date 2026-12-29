// Independent checks for the tests. Nothing here imports the solvers.
import { grid, SEA, isSolved } from '../src/core/grid.js';

/** Every flow in which all cells reach a mouth, by plain enumeration. */
export function* allFlows(w, h, mouths) {
  const { n, nb } = grid(w, h);
  const flow = new Int8Array(n);
  const free = [];
  for (let c = 0; c < n; c++) {
    if (mouths.includes(c)) flow[c] = SEA;
    else free.push(c);
  }
  const reaches = () => {
    for (const c of free) {
      let k = c;
      for (let steps = 0; flow[k] !== SEA; steps++) {
        if (steps > n) return false;
        k = nb[k * 4 + flow[k]];
      }
    }
    return true;
  };
  function* go(i) {
    if (i === free.length) {
      if (reaches()) yield flow;
      return;
    }
    const c = free[i];
    for (let d = 0; d < 4; d++) {
      const to = nb[c * 4 + d];
      if (to < 0) continue;
      flow[c] = d;
      // Skip branches that already hold a loop through c.
      let k = to;
      let steps = 0;
      while (k !== c && flow[k] !== SEA && (free.indexOf(k) < i) && steps++ < n) k = nb[k * 4 + flow[k]];
      if (k !== c) yield* go(i + 1);
    }
  }
  yield* go(0);
}

/** Number of solutions by enumeration. */
export function bruteCount(puzzle) {
  let count = 0;
  for (const flow of allFlows(puzzle.w, puzzle.h, puzzle.mouths)) if (isSolved(puzzle, flow)) count++;
  return count;
}

/**
 * Kirchhoff's theorem: the number of ways to drain a board to its mouths is
 * the determinant of the graph Laplacian with the mouths struck out. Uses
 * exact fraction-free elimination on BigInts.
 */
export function kirchhoff(w, h, mouths) {
  const { n, nb } = grid(w, h);
  const free = [];
  for (let c = 0; c < n; c++) if (!mouths.includes(c)) free.push(c);
  const m = free.map((r) => free.map((c) => {
    if (r === c) return BigInt([0, 1, 2, 3].filter((d) => nb[r * 4 + d] >= 0).length);
    return [0, 1, 2, 3].some((d) => nb[r * 4 + d] === c) ? -1n : 0n;
  }));
  let prev = 1n;
  let sign = 1n;
  const k = m.length;
  for (let i = 0; i < k - 1; i++) {
    if (m[i][i] === 0n) {
      const swap = m.findIndex((row, r) => r > i && row[i] !== 0n);
      if (swap < 0) return 0n;
      [m[i], m[swap]] = [m[swap], m[i]];
      sign = -sign;
    }
    for (let r = i + 1; r < k; r++) {
      for (let c = i + 1; c < k; c++) m[r][c] = (m[r][c] * m[i][i] - m[r][i] * m[i][c]) / prev;
    }
    prev = m[i][i];
  }
  return k ? sign * m[k - 1][k - 1] : 1n;
}
