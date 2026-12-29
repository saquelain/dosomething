import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, borderKey, encodeFlow, decodeFlow } from '../src/web/game.js';
import { generate } from '../src/core/generate.js';
import { SEA } from '../src/core/grid.js';

// A 3x3 board with its mouth at the bottom right.
const board = () => ({ w: 3, h: 3, mouths: [8], clues: [1, 0, 0, 0, 0, 0, 0, 0, 9] });
const drag = (g, ...cells) => { g.strokeStart(cells[0]); cells.slice(1).forEach((c) => g.strokeTo(c)); return g.strokeEnd(); };
const show = (g) => encodeFlow(g.flow);

test('a drag draws downstream and stops at the sea', () => {
  const g = new Game(board());
  assert.ok(drag(g, 0, 1, 2, 5, 8, 7));
  assert.equal(show(g), '112..2..4');
  assert.equal(g.drained(), 5);
});

test('a drag from a mouth draws upstream', () => {
  const g = new Game(board());
  drag(g, 8, 7, 6, 3);
  assert.equal(show(g), '...2..114');
});

test('backing up along a drag takes it back, old streams included', () => {
  const g = new Game(board());
  g.drawStream(1, 2);
  g.strokeStart(0);
  g.strokeTo(1);
  g.strokeTo(2);
  assert.equal(show(g), '11......4');
  g.strokeTo(1);
  assert.equal(show(g), '12......4', 'the old stream from cell 1 is back');
  g.strokeTo(0);
  assert.equal(g.strokeEnd(), false, 'a drag that ends where it began is no move');
  assert.equal(show(g), '.2......4');
  assert.equal(g.past.length, 1);
});

test('skipped cells are filled in', () => {
  const g = new Game(board());
  drag(g, 0, 2, 8);
  assert.equal(show(g), '112..2..4');
});

test('drawing against a stream turns it round', () => {
  const g = new Game(board());
  drag(g, 0, 1);
  drag(g, 1, 0);
  assert.equal(show(g), '.3......4');
});

test('dams and streams replace each other', () => {
  const g = new Game(board());
  drag(g, 0, 1);
  g.toggleDam(1, 3);
  assert.equal(show(g), '........4');
  assert.ok(g.dams.has(borderKey(3, 0, 1)));
  drag(g, 0, 1);
  assert.equal(g.dams.size, 0);
  assert.equal(g.toggleDam(0, 0), false, 'no dams on the coast');
});

test('undo and redo walk the moves', () => {
  const g = new Game(board());
  drag(g, 0, 1);
  drag(g, 1, 2);
  g.toggleDam(4, 1);
  g.undo();
  assert.equal(g.dams.size, 0);
  g.undo();
  assert.equal(show(g), '1.......4');
  g.redo();
  assert.equal(show(g), '11......4');
  drag(g, 3, 4);
  assert.equal(g.redo(), false, 'a new move drops the redo list');
  g.clear();
  assert.equal(show(g), '........4');
  g.undo();
  assert.equal(show(g), '11.1....4');
});

test('finishing is noticed and then the board is fixed', () => {
  const p = generate({ seed: 'play', w: 5, grade: 'easy' });
  const g = new Game(p);
  const cells = [...p.solution.keys()].filter((c) => p.solution[c] !== SEA);
  cells.forEach((c, i) => {
    assert.equal(g.done, false);
    g.drawStream(c, p.solution[c]);
    assert.equal(g.done, i === cells.length - 1);
  });
  assert.equal(g.erase(cells[0]), false);
  assert.equal(g.undo(), false);
  assert.equal(g.drained(), 25);
});

test('a saved game comes back as it was', () => {
  const g = new Game(board());
  drag(g, 0, 1, 4);
  g.toggleDam(4, 1);
  g.hints = 2;
  const back = new Game(board(), JSON.parse(JSON.stringify(g.save())));
  assert.deepEqual(back.save(), g.save());
  assert.deepEqual(decodeFlow(encodeFlow([-1, 0, 4])), [-1, 0, 4]);
});
