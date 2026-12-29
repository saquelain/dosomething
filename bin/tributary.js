#!/usr/bin/env node
// Puzzles in the terminal.
//   tributary new [--size 7] [--grade medium] [--seed anything] [--solution] [--explain]

import { parseArgs } from 'node:util';
import { generate, GRADES } from '../src/core/generate.js';
import { findHint } from '../src/core/hint.js';
import { SEA, mouthSide } from '../src/core/grid.js';

const USAGE = `Usage: tributary new [options]

  --size N        cells along each side, 4 to 12 (default 7)
  --grade NAME    ${Object.keys(GRADES).join(', ')} (default medium)
  --seed TEXT     the same seed always gives the same puzzle (default: random)
  --solution      also show the solution
  --explain       also show the reasoning, one stream at a time`;

function fail(message) {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

/** The board as text. ~ marks where a mouth meets the sea. */
function show({ w, h, mouths, clues }, cell) {
  const pad = '    ';
  const edge = (side) => pad + Array.from({ length: w }, (_, x) => {
    const c = side === 0 ? x : (h - 1) * w + x;
    return mouths.includes(c) && mouthSide(w, h, c) === side ? ' ~~ ' : '    ';
  }).join(' ');
  const rule = `${pad.slice(1)}+${'----+'.repeat(w)}`;
  const lines = [`${pad}${Array.from({ length: w }, (_, x) => ` ${String.fromCharCode(65 + x)}  `).join(' ')}`, edge(0), rule];
  for (let y = 0; y < h; y++) {
    const at = (x) => y * w + x;
    const sea = (x, side) => (mouths.includes(at(x)) && mouthSide(w, h, at(x)) === side ? '~' : ' ');
    lines.push(`${String(y + 1).padStart(2)}${sea(0, 3)}|${Array.from({ length: w }, (_, x) => cell(at(x))).join('|')}|${sea(w - 1, 1)}`, rule);
  }
  lines.push(edge(2));
  return lines.filter((l) => l.trim()).join('\n');
}

let options;
let positionals;
try {
  ({ values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      size: { type: 'string', default: '7' },
      grade: { type: 'string', default: 'medium' },
      seed: { type: 'string' },
      solution: { type: 'boolean' },
      explain: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  }));
} catch (error) {
  fail(error.message);
}
if (options.help) { console.log(USAGE); process.exit(0); }
if (positionals.length !== 1 || positionals[0] !== 'new') fail('Say what to do: new');
const size = Number(options.size);
if (!Number.isInteger(size) || size < 4 || size > 12) fail('--size must be a whole number from 4 to 12');
if (!Object.hasOwn(GRADES, options.grade)) fail(`--grade must be one of ${Object.keys(GRADES).join(', ')}`);

const seed = options.seed ?? Math.floor(Math.random() * 2 ** 31).toString(36);
const puzzle = generate({ seed, w: size, grade: options.grade });
const number = (c) => (puzzle.clues[c] ? String(puzzle.clues[c]).padStart(3) : '   ');

console.log(`${GRADES[puzzle.grade].label} ${size}x${size}, seed ${seed}\n`);
console.log(show(puzzle, (c) => `${number(c)} `));
if (options.solution) {
  console.log(`\n${show(puzzle, (c) => `${number(c)}${'^>v<~'[puzzle.solution[c]]}`)}`);
}
if (options.explain) {
  const flow = puzzle.solution.map((d) => (d === SEA ? SEA : -1));
  for (let i = 1; ; i++) {
    const next = findHint(puzzle, flow);
    if (next.type !== 'step') break;
    console.log(`\n${i}. ${next.steps.map((s) => s.text).join('\n   ')}`);
    flow[next.cell] = next.dir;
  }
}
