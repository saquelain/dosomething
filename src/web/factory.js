// Puzzles on demand. Big hard ones take a second or two, so they are made in a
// worker where the browser allows one, and here where it does not.

import { generate } from '../core/generate.js';

let worker = null;
let failed = false;
let count = 0;
const waiting = new Map();

function startWorker() {
  // `tributaryCore` is the function the build wraps round src/core.
  const source = `const core = (${tributaryCore})();
onmessage = ({ data }) => {
  try { postMessage({ id: data.id, puzzle: core.generate(data.options) }); }
  catch (error) { postMessage({ id: data.id, error: String(error) }); }
};`;
  worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
  worker.onmessage = ({ data }) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.puzzle);
  };
  worker.onerror = () => {
    failed = true;
    worker.terminate();
    for (const job of waiting.values()) makeHere(job);
    waiting.clear();
  };
}

/** Let the page paint its waiting message first. */
function makeHere({ options, resolve, reject }) {
  setTimeout(() => {
    try { resolve(generate(options)); } catch (error) { reject(error); }
  }, 30);
}

export function makePuzzle(options) {
  return new Promise((resolve, reject) => {
    const job = { options, resolve, reject };
    if (!worker && !failed) {
      try { startWorker(); } catch { failed = true; }
    }
    if (failed) { makeHere(job); return; }
    count += 1;
    waiting.set(count, job);
    worker.postMessage({ id: count, options });
  });
}
