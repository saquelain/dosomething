// Part 2 of 2, so that they can run side by side.
const test = require('node:test');
const assert = require('node:assert/strict');
const { planner, World } = require('./bots.js');

for (const seed of [105, 106, 107, 108]) {
  test(`swamp ${seed} can be crossed to 300 m without a fall`, () => {
    const w = planner(new World(seed), 300);
    assert.ok(w.metres >= 300, `fell at ${w.metres} m`);
  });
}
