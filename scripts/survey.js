// Make many puzzles and check every one with the complete solver.
//   node scripts/survey.js [how many] [size] [grade...]

import { generate, GRADES } from '../src/core/generate.js';
import { solve } from '../src/core/solver.js';

const count = Number(process.argv[2]) || 200;
const w = Number(process.argv[3]) || 7;
const grades = process.argv.length > 4 ? process.argv.slice(4) : Object.keys(GRADES);
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];

for (const grade of grades) {
  const clues = [];
  const scores = [];
  const times = [];
  let bad = 0;
  for (let i = 0; i < count; i++) {
    const t = performance.now();
    const p = generate({ seed: `survey-${i}`, w, grade });
    times.push(performance.now() - t);
    clues.push(p.clues.filter(Boolean).length);
    scores.push(p.score);
    const found = solve(p);
    if (found.count !== 1 || found.solutions[0].some((d, c) => d !== p.solution[c])) {
      bad++;
      console.log(`seed survey-${i}: ${found.count} solutions`);
    }
  }
  const ms = middle(times);
  console.log(`${grade.padEnd(7)} ${w}x${w}: ${count} made, ${bad} without a single solution, median ${middle(clues)} numbers, score ${middle(scores)}, ${ms.toFixed(0)} ms (slowest ${times[count - 1].toFixed(0)})`);
  if (bad) process.exitCode = 1;
}
