// The land around a finished river system.
//
// The puzzle fixes only the rivers. The hills are worked back from them: each
// stream's bed climbs away from the sea, steeply where it carries little and
// gently where it carries much (Flint's law), and the ground rises from the
// nearest bed. Ridges appear by themselves where two valleys meet.

import { grid, opposite, SEA, mouthSide, totals } from './grid.js';
import { hashString } from './rng.js';

/** What the look and the names of a sheet are drawn from. */
export const sheetKey = ({ w, h, grade, seed }) => `${w}x${h}/${grade}/${seed}`;

/** A steady pseudo-random number in [0, 1) for a pair of integers. */
export function noiseAt(seed, a, b) {
  let h = seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth value noise in [-1, 1]. */
function smoothNoise(seed, x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (i, j) => noiseAt(seed, xi + i + 64, yi + j + 64);
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * sx;
  const low = at(0, 1) + (at(1, 1) - at(0, 1)) * sx;
  return (top + (low - top) * sy) * 2 - 1;
}

/**
 * Where a stream crosses from cell c in direction d, in board units (one cell
 * is one unit). Crossings wander a little so that rivers do not look ruled.
 * Both cells that share a border agree on its crossing.
 */
export function crossing(seed, w, c, d) {
  const x = c % w;
  const y = Math.floor(c / w);
  const ax = d === 3 ? x - 1 : x;
  const ay = d === 0 ? y - 1 : y;
  const across = d === 1 || d === 3;
  const t = (noiseAt(seed, (ax + 1) * 64 + ay + 1, across ? 1 : 2) - 0.5) * 0.26;
  return across ? [ax + 1, ay + 0.5 + t] : [ax + 0.5 + t, ay + 1];
}

/**
 * The channels inside each cell, as quadratic curves from where water enters
 * to where it leaves. Works on unfinished boards too.
 * @returns {Array<{cell, from, a: number[], q: number[], b: number[]}>}
 */
export function channels(seed, w, h, flow) {
  const { n, nb } = grid(w, h);
  const list = [];
  for (let c = 0; c < n; c++) {
    const mid = [(c % w) + 0.5, Math.floor(c / w) + 0.5];
    const d = flow[c];
    let end = null;
    if (d === SEA) {
      const side = mouthSide(w, h, c);
      end = crossing(seed, w, c, side);
    } else if (d >= 0) {
      end = crossing(seed, w, c, d);
    }
    let fed = false;
    for (let k = 0; k < 4; k++) {
      const u = nb[c * 4 + k];
      if (u < 0 || flow[u] !== opposite(k)) continue;
      fed = true;
      const a = crossing(seed, w, c, k);
      list.push(end ? { cell: c, from: u, a, q: mid, b: end } : { cell: c, from: u, a, q: mid, b: mid });
    }
    if (!fed && end) list.push({ cell: c, from: -1, a: mid, q: [(mid[0] + end[0]) / 2, (mid[1] + end[1]) / 2], b: end });
  }
  return list;
}

export const curveAt = ({ a, q, b }, t) => {
  const s = 1 - t;
  return [s * s * a[0] + 2 * s * t * q[0] + t * t * b[0], s * s * a[1] + 2 * s * t * q[1] + t * t * b[1]];
};

/**
 * Heights in metres over the board and a little beyond.
 * @returns {{cols, rows, res, pad, z: Float32Array, top: number, peaks: Array}}
 */
export function terrain(puzzle, flow, { res = 12, pad = 0.25, seed = sheetKey(puzzle) } = {}) {
  const { w, h, mouths } = puzzle;
  const { n, nb } = grid(w, h);
  const s = hashString(`terrain/${seed}`);
  const total = totals(w, h, flow);

  // Height of the bed where the water leaves each cell, from the sea up.
  const bed = new Float32Array(n);
  const climb = (c) => 34 * total[c] ** -0.42;
  const order = [...mouths];
  for (const m of mouths) bed[m] = 0;
  for (let i = 0; i < order.length; i++) {
    const c = order[i];
    for (let k = 0; k < 4; k++) {
      const u = nb[c * 4 + k];
      if (u >= 0 && flow[u] === opposite(k)) {
        bed[u] = bed[c] + climb(c);
        order.push(u);
      }
    }
  }

  const points = [];
  for (const ch of channels(s, w, h, flow)) {
    const low = bed[ch.cell];
    const high = low + climb(ch.cell) * (ch.from < 0 ? 0.5 : 1);
    for (let t = 0; t <= 1.001; t += 0.125) {
      const [x, y] = curveAt(ch, t);
      // Big rivers have cut wider floors.
      points.push([x, y, high + (low - high) * t, 0.02 + 0.012 * Math.sqrt(total[ch.cell])]);
    }
  }

  const cols = Math.round((w + 2 * pad) * res) + 1;
  const rows = Math.round((h + 2 * pad) * res) + 1;
  const z = new Float32Array(cols * rows);
  let top = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x0 = i / res - pad;
      const y0 = j / res - pad;
      // Bend space slightly so that the contours are not all rounded alike.
      const x = x0 + 0.13 * smoothNoise(s, x0 * 1.7, y0 * 1.7);
      const y = y0 + 0.13 * smoothNoise(s + 1, x0 * 1.7, y0 * 1.7);
      let best = Infinity;
      for (const p of points) {
        const dx = x - p[0];
        const dy = y - p[1];
        const reach = Math.max(0, Math.sqrt(dx * dx + dy * dy) - p[3]);
        const v = p[2] + 92 * reach + 46 * reach * reach;
        if (v < best) best = v;
      }
      const rough = 5 * smoothNoise(s + 2, x0 * 3.1, y0 * 3.1);
      const v = Math.max(1, best + rough * Math.min(1, best / 60));
      z[j * cols + i] = v;
      if (v > top) top = v;
    }
  }
  const field = { cols, rows, res, pad, z, top };
  smooth(field);
  field.peaks = findPeaks(field, w, h, points);
  return field;
}

/** Take the crease off the ridges. */
function smooth({ cols, rows, z }) {
  for (let pass = 0; pass < 2; pass++) {
    const old = z.slice();
    for (let j = 1; j < rows - 1; j++) {
      for (let i = 1; i < cols - 1; i++) {
        const k = j * cols + i;
        z[k] = (old[k] * 4 + (old[k - 1] + old[k + 1] + old[k - cols] + old[k + cols]) * 2
          + old[k - cols - 1] + old[k - cols + 1] + old[k + cols - 1] + old[k + cols + 1]) / 16;
      }
    }
  }
}

/** The high points, tallest first and well apart. */
function findPeaks({ cols, rows, res, pad, z }, w, h, points) {
  const found = [];
  for (let j = 2; j < rows - 2; j++) {
    for (let i = 2; i < cols - 2; i++) {
      const k = j * cols + i;
      const v = z[k];
      let highest = true;
      for (let dj = -2; dj <= 2 && highest; dj++) {
        for (let di = -2; di <= 2; di++) if (z[k + dj * cols + di] > v) { highest = false; break; }
      }
      const x = i / res - pad;
      const y = j / res - pad;
      if (!highest || x < 0.4 || y < 0.4 || x > w - 0.4 || y > h - 0.4) continue;
      // Leave room for the height to be written under the mark, clear of water.
      if (points.every((p) => (p[0] - x) ** 2 + (p[1] - y - 0.08) ** 2 > 0.1)) found.push({ x, y, z: v });
    }
  }
  found.sort((a, b) => b.z - a.z);
  const kept = [];
  for (const p of found) {
    if (kept.every((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > 4)) kept.push(p);
  }
  return kept.slice(0, Math.max(2, Math.round((w * h) / 14)));
}

/**
 * Contour lines at one height by marching squares, as joined-up paths in
 * board units.
 */
export function contour({ cols, rows, res, pad, z }, level) {
  // Each crossing sits on a grid edge; edges are numbered so ends can be matched.
  const next = new Map();
  const place = (e) => {
    const k = e >> 1;
    const i = k % cols;
    const j = (k - i) / cols;
    const k2 = e & 1 ? k + cols : k + 1;
    const t = (level - z[k]) / (z[k2] - z[k]);
    return e & 1 ? [i / res - pad, (j + t) / res - pad] : [(i + t) / res - pad, j / res - pad];
  };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const k = j * cols + i;
      const a = z[k] > level;
      const b = z[k + 1] > level;
      const c = z[k + cols + 1] > level;
      const d = z[k + cols] > level;
      const code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const top = k * 2;
      const left = k * 2 + 1;
      const right = (k + 1) * 2 + 1;
      const low = (k + cols) * 2;
      // Each segment keeps the high ground on its left, so ends always chain.
      const go = (p, q) => next.set(p, q);
      switch (code) {
        case 1: go(low, left); break;
        case 2: go(right, low); break;
        case 3: go(right, left); break;
        case 4: go(top, right); break;
        case 5: go(top, left); go(low, right); break;
        case 6: go(top, low); break;
        case 7: go(top, left); break;
        case 8: go(left, top); break;
        case 9: go(low, top); break;
        case 10: go(left, low); go(right, top); break;
        case 11: go(right, top); break;
        case 12: go(left, right); break;
        case 13: go(low, right); break;
        case 14: go(left, low); break;
      }
    }
  }
  const paths = [];
  const starts = new Set(next.keys());
  for (const q of next.values()) starts.delete(q);
  const follow = (e) => {
    const path = [];
    let k = e;
    while (next.has(k)) {
      path.push(place(k));
      const q = next.get(k);
      next.delete(k);
      k = q;
    }
    path.push(place(k));
    return path;
  };
  for (const e of starts) paths.push(follow(e)); // open lines, from the edge
  for (const e of [...next.keys()]) if (next.has(e)) paths.push(follow(e)); // closed rings
  return paths;
}
