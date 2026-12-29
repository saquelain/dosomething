import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.js';
import { grid, isSolved, totals, loopCells, dirBetween, cellName } from '../src/core/grid.js';
import { solve } from '../src/core/solver.js';
import { allFlows, bruteCount, kirchhoff } from './helpers.js';

const blank = (w, h, mouths) => ({ w, h, mouths, clues: new Array(w * h).fill(0) });

test('grid basics', () => {
  assert.equal(cellName(7, 0), 'A1');
  assert.equal(cellName(7, 48), 'G7');
  assert.equal(dirBetween(3, 2, 3), -1, 'cells do not wrap round the edge');
  assert.equal(dirBetween(3, 4, 1), 0);
  assert.equal(dirBetween(3, 4, 5), 1);
  assert.equal(dirBetween(3, 4, 7), 2);
  assert.equal(dirBetween(3, 4, 3), 3);
});

test('totals mark loops and everything downstream of them as endless', () => {
  // Two cells feed each other; the third is dry.
  const flow = [1, 3, -1];
  assert.deepEqual(totals(3, 1, flow), [Infinity, Infinity, 1]);
  assert.deepEqual([...loopCells(3, 1, flow)].sort(), [0, 1]);
  assert.equal(loopCells(3, 1, [1, 1, 4]).size, 0);
});

test('a blank board has as many solutions as Kirchhoff says', () => {
  const boards = [
    [2, 2, [0]], [3, 3, [4]], [3, 3, [1]], [3, 3, [0, 8]], [4, 3, [3]], [4, 4, [0]], [4, 4, [2, 12]], [5, 3, [0, 7, 14]],
  ];
  for (const [w, h, mouths] of boards) {
    const expected = kirchhoff(w, h, mouths);
    const got = solve(blank(w, h, mouths), { limit: Infinity, keep: 0 });
    assert.equal(BigInt(got.count), expected, `${w}x${h} with mouths ${mouths}`);
  }
  assert.equal(kirchhoff(4, 4, [0]), 100352n, 'known count of spanning trees of the 4x4 grid');
});

test('the brute-force enumerator agrees with Kirchhoff too', () => {
  for (const [w, h, mouths] of [[3, 3, [1]], [4, 3, [3, 8]], [3, 4, [11]]]) {
    let count = 0n;
    for (const _ of allFlows(w, h, mouths)) count++;
    assert.equal(count, kirchhoff(w, h, mouths));
  }
});

test('solver and brute force count the same solutions on random clue sets', () => {
  const rng = new Rng('solver-vs-brute');
  let several = 0;
  for (let round = 0; round < 60; round++) {
    const [w, h] = rng.pick([[3, 3], [4, 3], [3, 4]]);
    const { n } = grid(w, h);
    const mouths = [rng.pick([0, 1, w - 1, n - 1])];
    if (rng.chance(1, 2)) mouths.push(n - w);
    if (new Set(mouths).size !== mouths.length) continue;
    const flows = [];
    for (const f of allFlows(w, h, mouths)) flows.push(f.slice());
    const truth = totals(w, h, rng.pick(flows));
    const clues = truth.map((t) => (rng.chance(1, 3) ? t : 0));
    // Now and then make one clue wrong, so that some boards have no solution.
    if (rng.chance(1, 4)) {
      const c = rng.below(n);
      clues[c] = 1 + rng.below(n);
    }
    const puzzle = { w, h, mouths, clues };
    const expected = bruteCount(puzzle);
    const got = solve(puzzle, { limit: Infinity });
    assert.equal(got.count, expected);
    for (const s of got.solutions) assert.ok(isSolved(puzzle, s));
    if (expected > 1) several++;
  }
  assert.ok(several > 5, 'the sample should include ambiguous boards');
});
