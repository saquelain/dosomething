import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/build.js';

const run = promisify(execFile);
const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const cli = (...args) => run(process.execPath, [path('bin/tributary.js'), ...args]);

test('the page in dist is up to date', () => {
  assert.equal(readFileSync(path('dist/tributary.html'), 'utf8'), build(), 'run "npm run build"');
});

test('the command line prints a puzzle, its solution and the reasoning', async () => {
  const { stdout } = await cli('new', '--size', '5', '--grade', 'hard', '--seed', 'demo', '--solution', '--explain');
  assert.match(stdout, /^Hard 5x5, seed demo/);
  assert.match(stdout, /\n24\. /, 'one numbered step for each cell but the mouth');
  assert.doesNotMatch(stdout, /undefined|After ,/);
  assert.equal(stdout, (await cli('new', '--size=5', '--grade=hard', '--seed=demo', '--solution', '--explain')).stdout);
});

test('the command line refuses nonsense politely', async () => {
  for (const args of [[], ['old'], ['new', '--size', '99'], ['new', '--grade', 'toString'], ['new', '--colour', 'red']]) {
    await assert.rejects(cli(...args), (e) => e.code === 1 && /Usage:/.test(e.stderr) && !/at .*\.js:\d/.test(e.stderr));
  }
});
