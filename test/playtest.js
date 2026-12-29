// How far do players of different skill get?  node test/playtest.js [runs] [who]
const { planner, fumbler, World } = require('./bots.js');
const runs = Number(process.argv[2]) || 100;
const who = process.argv[3];
const mid = (l, q = 0.5) => l.slice().sort((a, b) => a - b)[Math.floor((l.length - 1) * q)];
for (const slop of [0.05, 0.1, 0.18, 0.28]) {
  if (who && who !== 'fumbler') break;
  const w = Array.from({ length: runs }, (_, i) => fumbler(new World(i + 1), slop, i + 77));
  const m = w.map((x) => x.metres);
  console.log(`fumbler ±${Math.round(slop * 1000)} ms: median ${mid(m)} m, best tenth ${mid(m, 0.9)} m, worst tenth ${mid(m, 0.1)} m, ${(w.reduce((s, x) => s + x.total, 0) / runs).toFixed(0)} flies, ${mid(w.map((x) => x.time)).toFixed(0)} s`);
}
if (!who || who === 'planner') {
  const n = Math.max(2, Math.round(runs / 10));
  const from = Number(process.argv[4]) || 1;
  const w = Array.from({ length: n }, (_, i) => planner(new World(i + from), 600));
  w.forEach((x, i) => { if (x.metres < 600) console.log(`  seed ${i + from} fell at ${x.metres} m, last held a ${x.lastKind}`); });
  const m = w.map((x) => x.metres);
  console.log(`planner: ${m.filter((x) => x >= 600).length} of ${n} reach 600 m, worst ${Math.min(...m)} m, ${(w.reduce((s, x) => s + x.metres / x.time, 0) / n).toFixed(1)} m/s`);
}
