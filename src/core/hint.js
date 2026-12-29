// Turning the reasoner's facts into help a person can follow.

import { cellName, DIR_NAMES, grid } from './grid.js';
import { Reasoner, RULES } from './logic.js';

/** Streams the player has drawn that are not in the solution. */
export function mistakes(puzzle, flow) {
  const wrong = [];
  for (let c = 0; c < flow.length; c++) {
    if (flow[c] >= 0 && flow[c] < 4 && flow[c] !== puzzle.solution[c]) wrong.push(c);
  }
  return wrong;
}

/**
 * The easiest next stream from the player's position, with the reasoning.
 * @returns one of
 *   {type: 'done'}
 *   {type: 'mistake', cells}
 *   {type: 'step', cell, dir, steps: [{text, cells, region}], focus}
 */
export function findHint(puzzle, flow) {
  const wrong = mistakes(puzzle, flow);
  if (wrong.length) return { type: 'mistake', cells: wrong };
  const r = new Reasoner(puzzle, flow);
  if (r.open === 0) return { type: 'done' };
  let from = r.facts.length;
  for (;;) {
    if (!r.step()) return { type: 'stuck' };
    let best = null;
    for (let id = from; id < r.facts.length; id++) {
      if (r.facts[id].kind !== 'out') continue;
      const chain = r.chain(id);
      const cost = chain.reduce((sum, f) => sum + RULES[f.rule].cost, 0);
      if (!best || cost < best.cost) best = { cost, chain };
    }
    from = r.facts.length;
    if (!best) continue;
    const steps = tidy(best.chain).map((f) => ({
      rule: f.rule, text: explain(puzzle, f), cells: focusOf(f), region: f.region || f.path || [],
    }));
    const last = best.chain[best.chain.length - 1];
    return { type: 'step', cell: last.u, dir: last.d, steps, focus: steps[steps.length - 1].cells };
  }
}

/** Leave out what goes without saying. */
function tidy(chain) {
  const users = new Map(chain.map((f) => [f.id, []]));
  for (const f of chain) for (const b of f.because) users.get(b).push(f);
  return chain.filter((f) => {
    if (RULES[f.rule].level === 0) return false;
    // Counting along a stream is one thought, not one per cell.
    const by = users.get(f.id);
    return !(f.rule === 'upstream' && by.length && by.every((x) => x.rule === 'upstream'));
  });
}

function focusOf(f) {
  const cells = [f.u];
  if (f.into !== undefined) cells.push(f.into);
  if (f.big !== undefined) cells.push(f.big);
  return cells;
}

/** One fact as one or two plain sentences. */
export function explain(puzzle, f) {
  const { w, h } = puzzle;
  const { nb, n } = grid(w, h);
  const name = (c) => cellName(w, c);
  const u = name(f.u);
  const dir = DIR_NAMES[f.d];
  const known = (c) => puzzle.clues[c] > 0;
  const into = f.into === undefined ? '' : name(f.into);
  const goes = f.kind === 'out' ? `So ${u} flows ${dir}.` : `So ${u} cannot flow ${dir}.`;
  switch (f.rule) {
    case 'only':
      return `${u} is the only river mouth, so it carries all ${n} cells.`;
    case 'upstream':
      return `Add up what already drains into ${u}: it carries at least ${f.v}.`;
    case 'full': {
      if (f.cap === 1) return `${into} carries only its own water, which means nothing flows into it. ${goes}`;
      if (f.held === 0) {
        const much = known(f.u) ? `${u} carries ${f.brings}` : `${u} carries at least ${f.brings}`;
        const most = known(f.into) ? `${into} carries only ${f.cap}` : `${into} can carry at most ${f.cap}`;
        return `${much} and ${most}. Rivers only grow downstream. ${goes}`;
      }
      if (f.room === 0) return `${into} already has all the water it can take. ${goes}`;
      return `${into} has room for ${f.room} more, and ${u} would bring at least ${f.brings}. ${goes}`;
    }
    case 'exit':
      return `Every other way out of ${u} is closed. ${goes}`;
    case 'need':
      if (!f.others.length) return `${into} needs water from a neighbour, and only ${u} can still supply it. ${goes}`;
      return `Without ${u}, ${into} could carry at most ${f.most}, and it needs ${known(f.into) ? '' : 'at least '}${f.floor}. ${goes}`;
    case 'loop':
      return `If ${u} flowed ${dir}, its water would run round and come back to ${u}. ${goes}`;
    case 'supply':
      if (!f.from.length) return `Nothing can flow into ${u}, so it carries 1.`;
      return `Add up the most that could still flow into ${u}: it carries at most ${f.v}.`;
    case 'share':
      return `${u} flows into ${into}, which carries at most ${f.cap}. Leave room for ${into}’s own water${
        f.others.length ? ' and its other streams' : ''}: ${u} carries at most ${f.v}.`;
    case 'rest':
      return `${into} needs ${known(f.into) ? '' : 'at least '}${f.floor}. ${
        f.others.length ? 'After the most its other neighbours could bring' : `${u} is its only stream`
      }, ${u} must bring at least ${f.v}.`.replace('only stream, ', 'only stream, so ');
    case 'reach':
      return `Only the marked cells could drain through ${u}, so it carries at most ${f.v}.`;
    case 'pocket':
      return `The marked cells can reach the sea only through ${u}, so it carries at least ${f.v}.`;
    case 'escape': {
      const to = name(nb[f.u * 4 + f.d]);
      return `Past ${to}, the only way out of the marked cells is back through ${u}. ${goes}`;
    }
    case 'balance':
      return `The mouths together carry all ${n} cells. After ${f.others.map(name).join(' and ')}, ${u} carries at ${
        f.kind === 'lo' ? 'least' : 'most'} ${f.v}.`;
    case 'trunk':
      if (puzzle.mouths.length === 1 && puzzle.mouths[0] === f.big) {
        return `All the water ends up in ${name(f.big)}, and ${u} cannot get there by flowing ${dir}.`;
      }
      return `${u} and ${name(f.big)} carry at least ${f.sum} between them, more than two separate rivers could share. So ${
        u} must drain through ${name(f.big)}, and it cannot get there by flowing ${dir}.`;
    case 'combine': {
      const start = `Try every mix of neighbours that could feed ${into}.`;
      if (f.kind === 'out') return `${start} Each one that works includes ${u}. ${goes}`;
      if (f.kind === 'not') return `${start} None that works includes ${u}. ${goes}`;
      return `${start} In each one that works, ${u} carries at ${f.kind === 'lo' ? 'least' : 'most'} ${f.v}.`;
    }
    default:
      throw new Error(`no words for rule ${f.rule}`);
  }
}
