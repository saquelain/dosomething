import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.js';
import { totals, isSolved } from '../src/core/grid.js';
import { Reasoner, reason, grade, RULES } from '../src/core/logic.js';
import { allFlows } from './helpers.js';

/** All river systems of a small board with their totals, packed into two flat arrays. */
function world(w, h, mouths) {
  const n = w * h;
  const flows = [];
  const sums = [];
  for (const f of allFlows(w, h, mouths)) {
    for (const d of f) flows.push(d);
    for (const t of totals(w, h, f)) sums.push(t);
  }
  return { w, h, n, mouths, size: flows.length / n, flows: Int8Array.from(flows), sums: Uint8Array.from(sums), cache: new Map() };
}

/** The river systems in which a fact holds, as a bitset, worked out once per fact. */
function where(world, { kind, u, d, v }) {
  const key = `${kind} ${u} ${d ?? v}`;
  let bits = world.cache.get(key);
  if (bits) return bits;
  const { n, size, flows, sums } = world;
  const test = {
    is: (i) => sums[i] === v,
    out: (i) => flows[i] === d,
    not: (i) => flows[i] !== d,
    lo: (i) => sums[i] >= v,
    hi: (i) => sums[i] <= v,
  }[kind];
  bits = new Uint32Array((size + 31) >>> 5);
  for (let k = 0; k < size; k++) if (test(k * n + u)) bits[k >>> 5] |= 1 << (k & 31);
  world.cache.set(key, bits);
  return bits;
}

/** Is the fact true in every river system that agrees with everything given? */
function follows(world, given, fact) {
  const holds = where(world, fact);
  const agree = given.map((f) => where(world, f));
  for (let i = 0; i < holds.length; i++) {
    let left = ~holds[i];
    // Bits past the last system are zero in `holds`; mask them off here.
    if (i === holds.length - 1 && world.size & 31) left &= (1 << (world.size & 31)) - 1;
    for (let k = 0; left && k < agree.length; k++) left &= agree[k][i];
    if (left) return false;
  }
  return true;
}

const systemAt = (world, i) => ({
  flow: [...world.flows.subarray(i * world.n, (i + 1) * world.n)],
  total: [...world.sums.subarray(i * world.n, (i + 1) * world.n)],
});
const pickSystem = (rng, world) => systemAt(world, rng.below(world.size));

const worlds = [
  world(4, 3, [0]), world(3, 4, [1]), world(4, 3, [3, 8]), world(4, 3, [2, 8, 11]), world(5, 2, [4]), world(4, 4, [2, 12]),
];

test('every fact, and every reason given for it, is sound', (t) => {
  const rng = new Rng('soundness');
  const seen = new Set();
  let facts = 0;
  for (let round = 0; round < 1500; round++) {
    const place = rng.pick(worlds);
    const { w, h, mouths } = place;
    if (place.size > 20000 && round % 5) continue;
    const truth = pickSystem(rng, place);
    // Sparse clue sets on purpose: boards with many solutions test hardest.
    const keep = 1 + rng.below(3);
    const clues = truth.total.map((t) => (rng.chance(keep, 5) ? t : 0));
    const puzzle = { w, h, mouths, clues };
    const drawn = truth.flow.map((d) => (d < 4 && rng.chance(1, 8) ? d : -1));
    const r = new Reasoner(puzzle, drawn);
    r.run(4);
    assert.equal(r.bad, false, 'no contradiction on a board that has a solution');
    r.facts.forEach((fact, id) => {
      if (RULES[fact.rule].level === 0) return;
      facts++;
      seen.add(`${fact.rule}/${fact.kind}`);
      // Keep only the clues and streams that the chain cites. The fact must
      // still hold in every river system that agrees with those.
      const given = r.chain(id).filter((f) => f.rule === 'clue' || f.rule === 'drawn');
      if (!follows(place, given, fact)) {
        assert.fail(`${fact.rule} ${JSON.stringify(fact)} does not follow from ${JSON.stringify(given)} on ${JSON.stringify(puzzle)}`);
      }
    });
  }
  t.diagnostic(`${facts} facts tested`);
  assert.ok(facts > 5000, `only ${facts} facts tested`);
  const rules = new Set([...seen].map((s) => s.split('/')[0]));
  for (const name of Object.keys(RULES)) {
    if (RULES[name].level) assert.ok(rules.has(name), `the sample never used rule ${name}`);
  }
});

test('the soundness check itself can say no', () => {
  const place = worlds[0];
  const mouth = { kind: 'is', u: 0, v: 12 };
  assert.ok(follows(place, [], mouth));
  assert.ok(!follows(place, [], { kind: 'is', u: 0, v: 11 }));
  assert.ok(!follows(place, [], { kind: 'out', u: 5, d: 0 }));
  assert.ok(follows(place, [{ kind: 'is', u: 5, v: 11 }], { kind: 'not', u: 5, d: 1 }));
});

test('reasons always come before what they support', () => {
  const { w, h, mouths } = worlds[2];
  const r = new Reasoner({ w, h, mouths, clues: systemAt(worlds[2], 100).total });
  r.run();
  r.facts.forEach((f, id) => f.because.forEach((b) => assert.ok(b < id)));
});

test('a finished run is a solution', () => {
  const rng = new Rng('finish');
  let finished = 0;
  for (let i = 0; i < 200; i++) {
    const place = rng.pick(worlds);
    const { w, h, mouths } = place;
    const puzzle = { w, h, mouths, clues: pickSystem(rng, place).total.map((t) => (rng.chance(3, 4) ? t : 0)) };
    const { solved, flow } = reason(puzzle);
    if (!solved) continue;
    finished++;
    assert.ok(isSolved(puzzle, flow));
  }
  assert.ok(finished > 40);
});

test('contradictory clues are noticed, not solved', () => {
  // Two 5s on a six-cell strip cannot both be right.
  const p = { w: 3, h: 2, mouths: [0], clues: [6, 5, 0, 5, 0, 0] };
  assert.equal(grade(p).solved, false);
});
