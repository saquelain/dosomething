import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../src/core/generate.js';
import { terrain, contour, channels, crossing } from '../src/core/terrain.js';
import { grid, opposite, SEA } from '../src/core/grid.js';

const p = generate({ seed: 'land', w: 6, grade: 'easy' });

test('water runs downhill along every stream', () => {
  const land = terrain(p, p.solution);
  const at = (x, y) => land.z[Math.round((y + land.pad) * land.res) * land.cols + Math.round((x + land.pad) * land.res)];
  const { n, nb } = grid(6, 6);
  let down = 0;
  let all = 0;
  for (let c = 0; c < n; c++) {
    if (p.solution[c] === SEA) continue;
    const to = nb[c * 4 + p.solution[c]];
    const z = (k) => at((k % 6) + 0.5, Math.floor(k / 6) + 0.5);
    all++;
    if (z(c) > z(to)) down++;
  }
  // Curves cut corners inside a cell, so allow the odd centre to sit off its stream.
  assert.ok(down / all > 0.9, `${down} of ${all}`);
  assert.ok(land.top > 60 && land.top < 1500, `top ${land.top}`);
  assert.ok(land.peaks.length >= 2);
});

test('neighbouring cells agree where a stream crosses', () => {
  const { n, nb } = grid(5, 4);
  for (let c = 0; c < n; c++) {
    for (let d = 0; d < 4; d++) {
      if (nb[c * 4 + d] >= 0) assert.deepEqual(crossing(7, 5, c, d), crossing(7, 5, nb[c * 4 + d], opposite(d)));
    }
  }
});

test('contours are closed rings or run from edge to edge', () => {
  const land = terrain(p, p.solution);
  const max = [(land.cols - 1) / land.res - land.pad, (land.rows - 1) / land.res - land.pad];
  const onEdge = ([x, y]) => [x + land.pad, y + land.pad, max[0] - x, max[1] - y].some((v) => Math.abs(v) < 1e-6);
  let lines = 0;
  for (let level = 20; level < land.top; level += 20) {
    for (const path of contour(land, level)) {
      lines++;
      const a = path[0];
      const b = path[path.length - 1];
      const closed = Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
      assert.ok(closed || (onEdge(a) && onEdge(b)), `loose end at ${level}`);
      for (let i = 1; i < path.length; i++) {
        assert.ok(Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]) < 2 / land.res);
      }
    }
  }
  assert.ok(lines > 10);
});

test('channels handle empty and half-drawn boards', () => {
  const empty = p.solution.map((d) => (d === SEA ? SEA : -1));
  assert.equal(channels(1, 6, 6, empty).length, p.mouths.length);
  assert.ok(channels(1, 6, 6, p.solution).length >= 36);
});
