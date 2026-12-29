import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.js';
import { isSolved, SEA } from '../src/core/grid.js';
import { generate, GRADES } from '../src/core/generate.js';
import { findHint, mistakes } from '../src/core/hint.js';
import { riverNames } from '../src/core/names.js';

const start = (p) => p.solution.map((d) => (d === SEA ? SEA : -1));

for (const grade of Object.keys(GRADES)) {
  test(`${grade}: hints alone solve the puzzle, in words`, () => {
    for (let seed = 0; seed < 5; seed++) {
      const p = generate({ seed: `h${seed}`, w: 6, grade });
      const flow = start(p);
      for (let i = 0; ; i++) {
        assert.ok(i <= 36, 'hints must make progress');
        const h = findHint(p, flow);
        if (h.type === 'done') break;
        assert.equal(h.type, 'step');
        assert.equal(flow[h.cell], -1, 'a hint is about a cell that is still open');
        assert.equal(h.dir, p.solution[h.cell]);
        assert.ok(h.steps.length > 0);
        for (const s of h.steps) {
          assert.match(s.text, /^[A-Z].*\.$/);
          assert.doesNotMatch(s.text, /undefined|NaN|Infinity|null| {2}| [,.]/);
        }
        flow[h.cell] = h.dir;
      }
      assert.ok(isSolved(p, flow));
    }
  });
}

test('hints work from any correct position, whatever order it was reached in', () => {
  const rng = new Rng('positions');
  const p = generate({ seed: 'any', w: 7, grade: 'expert' });
  for (let i = 0; i < 60; i++) {
    const flow = p.solution.map((d) => (d === SEA || rng.chance(rng.below(10), 10) ? d : -1));
    const h = findHint(p, flow);
    if (h.type === 'done') continue;
    assert.equal(h.type, 'step');
    assert.equal(h.dir, p.solution[h.cell]);
  }
});

test('a wrong stream is reported before any reasoning', () => {
  const p = generate({ seed: 'wrong', w: 5, grade: 'easy' });
  const flow = start(p);
  const c = p.solution.findIndex((d) => d < 2);
  flow[c] = p.solution[c] + 2;
  assert.deepEqual(mistakes(p, flow), [c]);
  assert.deepEqual(findHint(p, flow), { type: 'mistake', cells: [c] });
});

test('river names are steady, distinct and fit the size', () => {
  const a = riverNames('s', [30, 12, 7], 49);
  assert.deepEqual(a, riverNames('s', [30, 12, 7], 49));
  assert.equal(new Set(a).size, 3);
  assert.match(a[0], / River$/);
});
