// Painting the map. One board unit is one cell; the sea margin is outside 0..w.

import { grid, cellName, loopCells, mouthSide, opposite, totals, SEA } from '../core/grid.js';
import { hashString } from '../core/rng.js';
import { terrain, contour, channels, crossing, curveAt, noiseAt, sheetKey } from '../core/terrain.js';

export const MARGIN = 0.72;
const TAU = Math.PI * 2;
const STEP = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const WATER = "'Source Serif 4', Georgia, 'Times New Roman', serif";
const PLAIN = "'Public Sans', 'Helvetica Neue', Arial, sans-serif";

/** Stream width in cells for a given flow. */
const widthOf = (t) => Math.min(0.4, 0.065 + 0.044 * Math.sqrt(t === Infinity ? 1 : t));

/** The shore: a box a little outside the cells, with its edges worn. */
export function coastline(seed, w, h) {
  const points = [];
  const out = 0.15;
  const corner = 0.42;
  const push = (x, y, nx, ny) => {
    const k = points.length;
    const wear = (noiseAt(seed, k, 9) - 0.35) * 0.13;
    points.push([x + nx * wear, y + ny * wear]);
  };
  const side = (x0, y0, dx, dy, length) => {
    const nx = dy;
    const ny = -dx;
    const steps = Math.round(length * 3);
    for (let i = 0; i <= steps; i++) {
      const t = corner + ((length - 2 * corner) * i) / steps;
      push(x0 + dx * t, y0 + dy * t, nx, ny);
    }
  };
  side(-out, -out, 1, 0, w + 2 * out);
  side(w + out, -out, 0, 1, h + 2 * out);
  side(w + out, h + out, -1, 0, w + 2 * out);
  side(-out, h + out, 0, -1, h + 2 * out);
  return points;
}

function smoothLoop(ctx, points) {
  const n = points.length;
  const mid = (i) => [(points[i % n][0] + points[(i + 1) % n][0]) / 2, (points[i % n][1] + points[(i + 1) % n][1]) / 2];
  ctx.beginPath();
  ctx.moveTo(...mid(0));
  for (let i = 1; i <= n; i++) ctx.quadraticCurveTo(...points[i % n], ...mid(i));
  ctx.closePath();
}

/** Where to write each river's name: the straightest reach of its main stem. */
function placeNames(seed, puzzle, flow, names) {
  const { w, h, mouths } = puzzle;
  const { nb } = grid(w, h);
  const total = totals(w, h, flow);
  return mouths.map((m, i) => {
    const stem = [];
    for (let c = m; c >= 0; ) {
      stem.push([(c % w) + 0.5, Math.floor(c / w) + 0.5]);
      let up = -1;
      for (let k = 0; k < 4; k++) {
        const u = nb[c * 4 + k];
        if (u >= 0 && flow[u] === opposite(k) && (up < 0 || total[u] > total[up])) up = u;
      }
      c = up;
    }
    const need = names[i].length * 0.115 + 0.2;
    let best = null;
    for (let a = 0; a < stem.length; a++) {
      for (let b = a + 1; b < stem.length; b++) {
        const span = Math.hypot(stem[b][0] - stem[a][0], stem[b][1] - stem[a][1]);
        if (span < Math.min(need, 1.9) || span > need + 1.5) continue;
        let bend = 0;
        for (let k = a; k <= b; k++) {
          const cross = (stem[b][0] - stem[a][0]) * (stem[k][1] - stem[a][1]) - (stem[b][1] - stem[a][1]) * (stem[k][0] - stem[a][0]);
          bend = Math.max(bend, Math.abs(cross) / span);
        }
        // Level names read best; steep ones only if the river insists.
        const tilt = Math.abs(stem[b][1] - stem[a][1]) / span;
        const cost = bend * 2 + tilt * 0.7 + Math.abs(span - need) * 0.2 + a * 0.03;
        if (!best || cost < best.cost) best = { cost, a: stem[a], b: stem[b], bend };
      }
    }
    if (!best) return null;
    let { a, b } = best;
    if (b[0] < a[0] || (b[0] === a[0] && b[1] > a[1])) [a, b] = [b, a];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const off = 0.21 + widthOf(total[m]) * 0.4 + best.bend * 0.45;
    return {
      name: names[i], angle, x: (a[0] + b[0]) / 2 + Math.sin(angle) * off, y: (a[1] + b[1]) / 2 - Math.cos(angle) * off,
      half: names[i].length * 0.06,
    };
  }).filter(Boolean);
}

export class Board {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.land = null;
  }

  setPuzzle(puzzle) {
    this.puzzle = puzzle;
    this.seed = hashString(`terrain/${sheetKey(puzzle)}`);
    this.coast = coastline(this.seed, puzzle.w, puzzle.h);
    this.land = null;
  }

  /** Fit the canvas to a width in CSS pixels. */
  resize(cssWidth, ratio = window.devicePixelRatio || 1) {
    const { w, h } = this.puzzle;
    this.cell = cssWidth / (w + 2 * MARGIN);
    const cssHeight = this.cell * (h + 2 * MARGIN);
    this.ratio = ratio;
    this.canvas.width = Math.round(cssWidth * ratio);
    this.canvas.height = Math.round(cssHeight * ratio);
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    this.land = null;
  }

  /** Board units for a point in CSS pixels from the canvas corner. */
  toBoard(px, py) {
    return [px / this.cell - MARGIN, py / this.cell - MARGIN];
  }

  /** The finished ground, painted once and kept. */
  paintLand(colors, flow) {
    const { puzzle, cell, ratio } = this;
    const field = terrain(puzzle, flow, { res: Math.min(14, Math.max(9, Math.round(cell / 4))) });
    const canvas = document.createElement('canvas');
    canvas.width = this.canvas.width;
    canvas.height = this.canvas.height;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(cell * ratio, 0, 0, cell * ratio, MARGIN * cell * ratio, MARGIN * cell * ratio);
    smoothLoop(ctx, this.coast);
    ctx.clip();
    ctx.fillStyle = colors.land;
    ctx.fillRect(-1, -1, puzzle.w + 2, puzzle.h + 2);

    this.paintShade(ctx, field, colors);

    const { top } = field;
    const gap = top > 420 ? 30 : 20;
    ctx.strokeStyle = colors.contour;
    ctx.lineJoin = 'round';
    for (let level = gap; level < top; level += gap) {
      const index = (level / gap) % 5 === 0;
      ctx.lineWidth = (index ? 1.5 : 0.7) / cell;
      ctx.globalAlpha = index ? 0.95 : 0.7;
      ctx.beginPath();
      for (const path of contour(field, level)) {
        path.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      }
      ctx.stroke();
    }
    this.land = { canvas, field, key: colors.key };
  }

  /** Woodland and hill shading, worked out for every other screen pixel. */
  paintShade(ctx, { cols, rows, res, pad, z, top }, colors) {
    const { w, h } = this.puzzle;
    const fine = Math.max(res, Math.round((this.cell * this.ratio) / 2));
    const across = Math.round((w + 2 * pad) * fine);
    const down = Math.round((h + 2 * pad) * fine);
    const canvas = document.createElement('canvas');
    canvas.width = across;
    canvas.height = down;
    const sctx = canvas.getContext('2d');
    const image = sctx.createImageData(across, down);
    const { data } = image;
    const [wr, wg, wb] = colors.rgb.wood;
    const [dr, dg, db] = colors.rgb.shade;
    const s = this.seed;
    const edge = 1.2 / fine;
    // How fast the ground falls away from the light at each grid point.
    const fall = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const west = z[j * cols + Math.max(0, i - 1)];
        const east = z[j * cols + Math.min(cols - 1, i + 1)];
        const north = z[Math.max(0, j - 1) * cols + i];
        const south = z[Math.min(rows - 1, j + 1) * cols + i];
        fall[j * cols + i] = ((west - east + north - south) * res) / 2;
      }
    }
    for (let j = 0; j < down; j++) {
      const y = (j + 0.5) / fine;
      const gy = Math.min(rows - 2, Math.floor(y * res));
      const ty = Math.min(1, y * res - gy);
      for (let i = 0; i < across; i++) {
        const x = (i + 0.5) / fine;
        const gx = Math.min(cols - 2, Math.floor(x * res));
        const tx = Math.min(1, x * res - gx);
        const k = gy * cols + gx;
        const a = z[k];
        const b = z[k + 1];
        const c = z[k + cols];
        const d = z[k + cols + 1];
        const v = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
        // Woods keep to the middle heights, off the flats and off the tops.
        const patch = 0.05 * Math.sin(x * 2.9 + (s % 7)) * Math.cos(y * 2.3 + (s % 5)) + 0.02 * Math.sin(x * 9 + y * 7);
        const lift = v / top + patch;
        const wood = smoothstep(0.15 - edge, 0.15 + edge, lift) * (1 - smoothstep(0.72 - edge, 0.72 + edge, lift));
        // Light from the north-west, as on every shaded map.
        const near = fall[k] + (fall[k + 1] - fall[k]) * tx;
        const far = fall[k + cols] + (fall[k + cols + 1] - fall[k + cols]) * tx;
        const dark = Math.max(0, Math.min(1, (near + (far - near) * ty) / 300)) * 0.4;
        const under = wood * colors.woodAlpha;
        if (!under && !dark) continue;
        // Shade lies over the woods.
        const wa = under * (1 - dark);
        const o = (j * across + i) * 4;
        data[o] = (wr * wa + dr * dark) / (wa + dark);
        data[o + 1] = (wg * wa + dg * dark) / (wa + dark);
        data[o + 2] = (wb * wa + db * dark) / (wa + dark);
        data[o + 3] = (wa + dark) * 255;
      }
    }
    sctx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, -pad, -pad, across / fine, down / fine);
  }

  /**
   * Draw everything.
   * view: {flow, dams, colors, reveal 0..1, names, showTotals, cursor, hint: {cells, region}, wrong: Set, plate}
   * With `plate` set, only the land and water are drawn, for a small picture.
   */
  draw(view) {
    const { ctx, puzzle, cell, ratio } = this;
    const { w, h, clues, mouths } = puzzle;
    const { n, nb } = grid(w, h);
    const { flow, colors, reveal = 0, hint } = view;
    const k = cell * ratio;
    const px = 1 / cell;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(k, 0, 0, k, MARGIN * k, MARGIN * k);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Waterlining: rings that follow the shore, as engravers drew the sea.
    for (let i = 3; i >= 1; i--) {
      smoothLoop(ctx, this.coast);
      ctx.strokeStyle = colors.ring;
      ctx.globalAlpha = 0.95 - i * 0.22;
      ctx.lineWidth = i * 0.17 + 1.6 * px;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.sea;
      ctx.lineWidth = i * 0.17;
      ctx.stroke();
    }

    smoothLoop(ctx, this.coast);
    ctx.fillStyle = colors.land;
    ctx.fill();

    if (reveal > 0) {
      if (!this.land || this.land.key !== colors.key) this.paintLand(colors, flow);
      this.paintReveal(view);
    }

    // Grid.
    ctx.globalAlpha = 1 - 0.86 * reveal;
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = px;
    ctx.beginPath();
    for (let x = 1; x < w; x++) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = 1; y < h; y++) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    ctx.globalAlpha = 1;

    smoothLoop(ctx, this.coast);
    ctx.strokeStyle = colors.shore;
    ctx.lineWidth = 1.5 * px;
    ctx.stroke();

    if (hint) this.paintHint(hint, colors);

    const total = totals(w, h, flow);
    const loops = loopCells(w, h, flow);
    const names = reveal > 0 && view.names ? placeNames(this.seed, puzzle, flow, view.names) : [];

    // Streams, biggest last so that main stems run over their side streams.
    const list = channels(this.seed, w, h, flow).sort((a, b) => widthOf(total[a.cell]) - widthOf(total[b.cell]));
    for (const ch of list) {
      const bad = loops.has(ch.cell) || view.wrong?.has(ch.cell);
      const end = widthOf(total[ch.cell]);
      const begin = ch.from < 0 ? 0.045 : widthOf(total[ch.from]);
      ctx.strokeStyle = bad ? colors.wrong : colors.water;
      const parts = 8;
      let p = curveAt(ch, 0);
      for (let i = 1; i <= parts; i++) {
        const q = curveAt(ch, i / parts);
        ctx.lineWidth = begin + (end - begin) * ((i - 0.5) / parts);
        ctx.beginPath();
        ctx.moveTo(...p);
        ctx.lineTo(...q);
        ctx.stroke();
        p = q;
      }
    }

    // River mouths open through the shore.
    for (const m of mouths) this.paintEstuary(m, total[m], colors);

    // Arrowheads where streams cross from cell to cell.
    if (reveal < 1) {
      ctx.globalAlpha = 1 - reveal;
      for (let c = 0; c < n; c++) {
        const d = flow[c];
        if (d < 0 || d === SEA) continue;
        const [x, y] = crossing(this.seed, w, c, d);
        const [dx, dy] = STEP[d];
        const wide = widthOf(total[c]);
        const bad = loops.has(c) || view.wrong?.has(c);
        const half = wide / 2 + 0.05;
        ctx.fillStyle = bad ? colors.wrong : colors.water;
        ctx.beginPath();
        ctx.moveTo(x + dx * (half + 0.03), y + dy * (half + 0.03));
        ctx.lineTo(x - dy * half - dx * 0.06, y + dx * half - dy * 0.06);
        ctx.lineTo(x + dy * half - dx * 0.06, y - dx * half - dy * 0.06);
        ctx.closePath();
        ctx.fill();
        if (wide > 0.19) {
          ctx.strokeStyle = colors.onWater;
          ctx.lineWidth = 1.7 * px;
          const s = 0.055;
          ctx.beginPath();
          ctx.moveTo(x - dx * s * 0.7 - dy * s, y - dy * s * 0.7 + dx * s);
          ctx.lineTo(x + dx * s * 0.7, y + dy * s * 0.7);
          ctx.lineTo(x - dx * s * 0.7 + dy * s, y - dy * s * 0.7 - dx * s);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    // Dams.
    ctx.globalAlpha = 1 - reveal;
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 0.075;
    ctx.lineCap = 'butt';
    for (const key of view.dams || []) {
      const c = key >> 1;
      const x = c % w;
      const y = Math.floor(c / w);
      ctx.beginPath();
      if (key & 1) { ctx.moveTo(x + 0.27, y + 1); ctx.lineTo(x + 0.73, y + 1); } else { ctx.moveTo(x + 1, y + 0.27); ctx.lineTo(x + 1, y + 0.73); }
      ctx.stroke();
    }
    ctx.lineCap = 'round';

    // Numbers and running totals. A finished sheet is a map, so they fade.
    ctx.globalAlpha = 1 - reveal;
    for (let c = 0; c < n && reveal < 1; c++) {
      const x = (c % w) + 0.5;
      const y = Math.floor(c / w) + 0.5;
      const t = total[c];
      if (clues[c]) {
        const over = t > clues[c];
        const met = t === clues[c];
        ctx.beginPath();
        ctx.arc(x, y, 0.265, 0, TAU);
        ctx.fillStyle = met ? colors.water : colors.land;
        ctx.fill();
        ctx.lineWidth = over ? 2.4 * px : 1.2 * px;
        ctx.strokeStyle = over ? colors.wrong : met ? colors.land : colors.water;
        ctx.stroke();
        this.letter(clues[c], x - 0.012, y + 0.115, clues[c] > 9 ? 0.32 : 0.36, {
          face: WATER, fill: met ? colors.onWater : over ? colors.wrong : colors.number,
        });
      } else if (view.showTotals && t > 1 && t !== Infinity) {
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.15, widthOf(t) / 2), 0, TAU);
        ctx.fillStyle = loops.has(c) || view.wrong?.has(c) ? colors.wrong : colors.water;
        ctx.fill();
        this.letter(t, x, y + 0.066, 0.185, { fill: colors.onWater });
      } else if (flow[c] < 0) {
        ctx.beginPath();
        ctx.arc(x, y, 0.032, 0, TAU);
        ctx.fillStyle = colors.shore;
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    if (view.plate) return;
    if (reveal > 0) this.paintLabels(names, colors, reveal);
    this.paintMargin(colors);

    if (view.cursor >= 0) {
      const x = view.cursor % w;
      const y = Math.floor(view.cursor / w);
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = 2.4 * px;
      ctx.strokeRect(x + 0.06, y + 0.06, 0.88, 0.88);
    }
  }

  /** Let the ground come up cell by cell, from the sea inland. */
  paintReveal({ flow, reveal }) {
    const { ctx, puzzle, cell, ratio } = this;
    const { w, h, mouths } = puzzle;
    const { canvas } = this.land;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (reveal >= 1) {
      ctx.drawImage(canvas, 0, 0);
      ctx.restore();
      return;
    }
    const { n, nb } = grid(w, h);
    const far = new Array(n).fill(0);
    const order = [...mouths];
    let last = 0;
    for (let i = 0; i < order.length; i++) {
      for (let k = 0; k < 4; k++) {
        const u = nb[order[i] * 4 + k];
        if (u >= 0 && flow[u] === opposite(k)) { far[u] = far[order[i]] + 1; last = Math.max(last, far[u]); order.push(u); }
      }
    }
    const k = cell * ratio;
    for (let c = 0; c < n; c++) {
      const a = Math.max(0, Math.min(1, reveal * (last / 3 + 1.4) - far[c] / 3));
      if (!a) continue;
      ctx.globalAlpha = a;
      const x = c % w;
      const y = Math.floor(c / w);
      // Coastal cells bring their strip of shore with them.
      const x0 = Math.round((x === 0 ? 0 : x + MARGIN) * k);
      const y0 = Math.round((y === 0 ? 0 : y + MARGIN) * k);
      const x1 = Math.round((x === w - 1 ? w + 2 * MARGIN : x + 1 + MARGIN) * k);
      const y1 = Math.round((y === h - 1 ? h + 2 * MARGIN : y + 1 + MARGIN) * k);
      ctx.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    ctx.restore();
  }

  paintEstuary(m, total, colors) {
    const { ctx, puzzle } = this;
    const d = mouthSide(puzzle.w, puzzle.h, m);
    const [x, y] = crossing(this.seed, puzzle.w, m, d);
    const [dx, dy] = STEP[d];
    const narrow = widthOf(total) / 2;
    const wide = narrow + 0.13;
    const at = (along, across) => [x + dx * along - dy * across, y + dy * along + dx * across];
    ctx.beginPath();
    ctx.moveTo(...at(-0.12, narrow));
    ctx.quadraticCurveTo(...at(0.1, narrow), ...at(0.3, wide));
    ctx.lineTo(...at(0.3, -wide));
    ctx.quadraticCurveTo(...at(0.1, -narrow), ...at(-0.12, -narrow));
    ctx.closePath();
    const run = ctx.createLinearGradient(...at(-0.1, 0), ...at(0.3, 0));
    run.addColorStop(0, colors.water);
    run.addColorStop(1, colors.sea);
    ctx.fillStyle = run;
    ctx.fill();
  }

  paintHint(hint, colors) {
    const { ctx, puzzle, cell } = this;
    const { w } = puzzle;
    ctx.fillStyle = colors.hint;
    for (const c of hint.region || []) {
      ctx.globalAlpha = 0.2;
      ctx.fillRect(c % w, Math.floor(c / w), 1, 1);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colors.hint;
    ctx.lineWidth = 2.6 / cell;
    for (const c of hint.cells || []) ctx.strokeRect((c % w) + 0.07, Math.floor(c / w) + 0.07, 0.86, 0.86);
  }

  paintLabels(names, colors, reveal) {
    const { ctx } = this;
    const { field } = this.land;
    ctx.globalAlpha = Math.max(0, reveal * 2 - 1);
    for (const p of field.peaks) {
      if (names.some((q) => {
        const u = (p.x - q.x) * Math.cos(q.angle) + (p.y - q.y) * Math.sin(q.angle);
        const v = -(p.x - q.x) * Math.sin(q.angle) + (p.y - q.y) * Math.cos(q.angle);
        return Math.abs(u) < q.half + 0.35 && Math.abs(v) < 0.4;
      })) continue;
      ctx.fillStyle = colors.ink;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 0.075);
      ctx.lineTo(p.x + 0.07, p.y + 0.045);
      ctx.lineTo(p.x - 0.07, p.y + 0.045);
      ctx.fill();
      this.letter(Math.round(p.z), p.x, p.y + 0.2, 0.165, { fill: colors.ink, halo: colors.land, haloWidth: 0.05 });
    }
    for (const q of names) {
      this.letter(q.name, q.x, q.y, 0.25, {
        face: WATER, fill: colors.number, halo: colors.land, haloWidth: 0.075, angle: q.angle, drop: 0.08,
      });
    }
    ctx.globalAlpha = 1;
  }

  /** Map references round the edge. */
  paintMargin(colors) {
    const { w, h } = this.puzzle;
    const size = Math.max(0.2, 12 / this.cell);
    for (let x = 0; x < w; x++) this.letter(cellName(w, x)[0], x + 0.5, -0.45, size, { fill: colors.ref });
    for (let y = 0; y < h; y++) this.letter(y + 1, -0.52, y + 0.57, size, { fill: colors.ref });
  }

  /**
   * Write on the map. Sizes and places are in cells, but the text itself is
   * set at true pixel size: browsers disagree about fonts smaller than 1px.
   */
  letter(text, x, y, size, { face = PLAIN, fill, halo, haloWidth = 0, angle = 0, drop = 0 }) {
    const { ctx, cell, ratio } = this;
    ctx.save();
    ctx.setTransform(ratio, 0, 0, ratio, (x + MARGIN) * cell * ratio, (y + MARGIN) * cell * ratio);
    ctx.rotate(angle);
    ctx.font = `${face === WATER ? 'italic ' : ''}600 ${size * cell}px ${face}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    if (halo) {
      ctx.lineWidth = haloWidth * cell;
      ctx.strokeStyle = halo;
      ctx.strokeText(text, 0, drop * cell);
    }
    ctx.fillStyle = fill;
    ctx.fillText(text, 0, drop * cell);
    ctx.restore();
  }
}

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
