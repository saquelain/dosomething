// A room that contains itself. No drawing in here, only the arithmetic.
//
// The model on the table is the whole room shrunk by K, turned by TURN and
// moved to AT. That one mapping, `shrink`, is the entire trick: apply it again
// for the model inside the model, undo it for the room outside this one.
(function () {
  'use strict';

  const K = 0.145;
  const TURN = -0.14;
  const AT = [-0.13, 0.7545, -0.1];
  const c = Math.cos(TURN);
  const s = Math.sin(TURN);

  // The box one copy of the room fills, walls and floor included.
  const LOW = [-2.22, -0.1, -1.82];
  const HIGH = [2.22, 2.52, 1.72];

  const LAMP = [0.405, 1.6, 0.03]; // the bulb of the lamp on the table

  const spin = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z];
  const unspin = ([x, y, z]) => [c * x - s * z, y, s * x + c * z];
  const shrink = (p) => spin(p).map((v, i) => v * K + AT[i]);
  const grow = (p) => unspin(p.map((v, i) => (v - AT[i]) / K));

  // The one point that is the same place in every copy. Everything zooms there.
  const CENTRE = (() => {
    let p = [0, 0, 0];
    for (let i = 0; i < 60; i++) p = shrink(p);
    return p;
  })();

  const inside = (p) => p.every((v, i) => v >= LOW[i] && v <= HIGH[i]);

  // ---- Where you stand -------------------------------------------------------

  const FAR = 1.62; // distance from the centre at depth 0
  const YAW = 0.2;
  const RISE = 0.4;

  /** The way in: a spiral that looks the same after every whole step of depth. */
  function pathAt(depth) {
    const d = FAR * K ** depth;
    const yaw = YAW + depth * TURN;
    const flat = d * Math.cos(RISE);
    return {
      at: [CENTRE[0] + flat * Math.sin(yaw), CENTRE[1] + d * Math.sin(RISE), CENTRE[2] + flat * Math.cos(yaw)],
      d,
      size: d * 0.085,
      yaw: yaw + Math.PI, // facing the centre
      pitch: -(RISE - 0.1),
    };
  }

  /** Which copy of the room a depth is in, so numbers never get too small. */
  function levelOf(depth) {
    let level = Math.floor(depth);
    while (inside(grow(pathAt(depth - level).at))) level += 1;
    while (!inside(pathAt(depth - level).at)) level -= 1;
    return level;
  }

  const facing = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];

  // ---- Delay -----------------------------------------------------------------

  /** Remembers a changing value, to be asked what it was a little while ago. */
  class Memory {
    constructor(first, keep = 12) {
      this.keep = keep;
      this.log = [[-Infinity, first]];
    }

    put(time, value) {
      this.log.push([time, value]);
      while (this.log.length > 2 && this.log[1][0] < time - this.keep) this.log.shift();
    }

    at(time) {
      let i = this.log.length - 1;
      while (i > 0 && this.log[i][0] > time) i -= 1;
      const [t0, a] = this.log[i];
      const next = this.log[i + 1];
      if (!next || t0 === -Infinity) return a;
      const f = (time - t0) / (next[0] - t0 || 1);
      return a.map((v, n) => v + (next[1][n] - v) * f);
    }
  }

  // ---- The marble ------------------------------------------------------------

  const SMALL = 0.036; // its radius in the hand
  const BIG = SMALL / K; // and in the room it lands in
  const REST = [0.5, 0.74 + SMALL, 0.2];
  const LANDING = [-1.27, 0, -0.60]; // the clear floor beside the table
  const LIFT = 0.75; // seconds from the table to above the model
  const PULL = 19; // gravity as felt in the room it falls into

  /** Its fall in the room below: heights and places, one every 1/120 s. */
  const FALL = (() => {
    const start = grow([0, 1.52, 0])[1];
    let [y, v, x, z] = [start, 0, LANDING[0], LANDING[2]];
    let [vx, vz] = [0, 0];
    const track = [];
    const hits = [];
    for (let i = 0; i < 120 * 6; i++) {
      v -= PULL / 120;
      y += v / 120;
      if (y < BIG) {
        y = BIG;
        if (v < -0.5) {
          hits.push([i / 120, -v]);
          if (hits.length === 1) [vx, vz] = [0.03, -0.22];
          v *= -0.42;
        } else v = 0;
      }
      if (y < BIG + 0.01) { vx *= 0.985; vz *= 0.985; }
      x += vx / 120;
      z += vz / 120;
      track.push([x, y, z]);
    }
    return { track, hits, top: [LANDING[0], start, LANDING[2]] };
  })();

  /**
   * The marble a time after it was picked up, as seen by whoever dropped it.
   * `place` is in their room. Below the model's rim that is inside the model,
   * and `grow(place)` is where the people in there see a boulder.
   */
  function marbleAt(time) {
    if (time <= 0) return REST;
    if (time < LIFT) {
      const f = time / LIFT;
      const e = f * f * (3 - 2 * f);
      const over = shrink(FALL.top);
      return REST.map((v, i) => v + (over[i] - v) * e + (i === 1 ? Math.sin(Math.PI * f) * 0.09 : 0));
    }
    const i = Math.min(FALL.track.length - 1, Math.floor((time - LIFT) * 120));
    return shrink(FALL.track[i]);
  }

  const World = {
    K, TURN, AT, LOW, HIGH, LAMP, CENTRE, FAR, SMALL, BIG, REST, LIFT, FALL,
    shrink, grow, spin, unspin, inside, pathAt, levelOf, facing, marbleAt, Memory,
  };
  globalThis.YouAreHere = World;
  if (typeof module !== 'undefined') module.exports = World;
})();
