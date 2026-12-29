import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.js';
import { isSolved, SEA } from '../src/core/grid.js';
import { solve } from '../src/core/solver.js';
import { reason } from '../src/core/logic.js';
import { generate, GRADES, wilson, grow, pickMouths } from '../src/core/generate.js';

for (const grade of Object.keys(GRADES)) {
  test(`${grade}: one solution, the promised rules, no guessing`, () => {
    for (const w of [5, 6, 7]) {
      for (let seed = 0; seed < 8; seed++) {
        const p = generate({ seed: `t${seed}`, w, grade });
        const { count, solutions } = solve(p);
        assert.equal(count, 1);
        assert.deepEqual([...solutions[0]], [...p.solution]);
        assert.ok(isSolved(p, p.solution));
        assert.ok(reason(p, GRADES[grade].level).solved);
        assert.ok(p.level >= GRADES[grade].atLeast && p.level <= GRADES[grade].level);
        if (GRADES[grade].atLeast > 2) assert.ok(!reason(p, GRADES[grade].level - 1).solved);
      }
    }
  });
}

test('the same seed gives the same puzzle, another seed another', () => {
  const a = generate({ seed: 'x', grade: 'hard' });
  assert.deepEqual(a, generate({ seed: 'x', grade: 'hard' }));
  assert.notDeepEqual(a.clues, generate({ seed: 'y', grade: 'hard' }).clues);
});

test('a known seed is pinned, so old daily puzzles never change', () => {
  const p = generate({ seed: 'pinned', w: 5, grade: 'medium' });
  assert.equal(`${p.mouths}|${p.clues.join('.')}`, PINNED);
});
const PINNED = '0|25.0.0.0.0.23.22.0.0.0.0.0.0.12.4.0.19.0.4.0.0.17.15.3.0';

test('boards need not be square', () => {
  const p = generate({ seed: 1, w: 8, h: 5, grade: 'medium' });
  assert.equal(p.clues.length, 40);
  assert.equal(solve(p).count, 1);
});

test('both kinds of river system drain every cell', () => {
  const rng = new Rng('trees');
  for (let i = 0; i < 50; i++) {
    for (const make of [wilson, grow]) {
      const mouths = pickMouths(rng, 6, 7, 1 + (i % 3));
      const flow = make(rng, 6, 7, mouths);
      assert.ok(isSolved({ w: 6, h: 7, mouths, clues: new Array(42).fill(0) }, flow));
      assert.equal(flow.filter((d) => d === SEA).length, mouths.length);
    }
  }
});

test("Wilson's algorithm is uniform", () => {
  // A 2x2 board with one mouth has four river systems.
  const rng = new Rng('uniform');
  const counts = {};
  const rounds = 8000;
  for (let i = 0; i < rounds; i++) {
    const key = wilson(rng, 2, 2, [0]).join();
    counts[key] = (counts[key] || 0) + 1;
  }
  assert.equal(Object.keys(counts).length, 4);
  for (const c of Object.values(counts)) assert.ok(Math.abs(c - rounds / 4) < 200, `${JSON.stringify(counts)}`);
});
