const test = require('node:test'), assert = require('node:assert');
const C = require('../docs/core.js'), R = require('../docs/route.js'), D = require('./demo.js'); C.setRef(50);
const len = l => l.slice(1).reduce((s, p, i) => s + C.dist(l[i], p), 0), total = D.ways.reduce((s, w) => s + len(w.g), 0);
const base = { start: D.ways[0].g[0], need: () => true };
function check(r, loop = true) { // lückenlos und am Ende wieder am Start
  for (let i = 1; i < r.legs.length; i++) assert.ok(C.dist(r.legs[i - 1].pts.at(-1), r.legs[i].pts[0]) < .5, 'Lücke');
  if (loop) assert.ok(C.dist(r.legs[0].pts[0], r.legs.at(-1).pts.at(-1)) < .5);
}
const give = r => r.legs.filter(l => l.give).reduce((s, l) => s + l.m, 0);
test('Zickzack: jede Straße genau einmal, wenig Leerweg', () => { const r = R.suggest(D.ways, { ...base, sides: 'zig' }); check(r); assert.ok(Math.abs(give(r) - total) < 1); // gegen das beweisbare Optimum: beste Paarung aller ungeraden Kreuzungen
  const G = R.graph(D.ways), n = G.nodes.length, d = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? 0 : Infinity)); for (const e of G.edges) d[e.u][e.v] = d[e.v][e.u] = Math.min(d[e.u][e.v], e.m);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) d[i][j] = Math.min(d[i][j], d[i][k] + d[k][j]);
  const best = l => l.length ? Math.min(...l.slice(1).map((x, i) => d[l[0]][x] + best(l.filter((_, j) => j && j !== i + 1)))) : 0, opt = best(G.adj.map((a, i) => a.length % 2 ? i : -1).filter(i => i >= 0));
  assert.ok(r.walkM <= opt + 1, r.walkM + ' statt ' + opt); });
test('Seiten getrennt: jede Straße zweimal, null Leerweg, beide Seiten', () => {
  const r = R.suggest(D.ways, { ...base, sides: 'sep' }); check(r); assert.ok(Math.abs(give(r) - 2 * total) < 1); assert.equal(Math.round(r.walkM), 0);
  // Mitte jeder Kante: einmal rechts und einmal links der Fahrtrichtung der Daten
  for (const e of R.graph(D.ways).edges) { const mid = C.pieces(e.pts)[0], s = new Set(); for (const l of r.legs) for (const p of C.pieces(l.pts)) if (Math.hypot(p.x - mid.x, p.y - mid.y) < 1.5) s.add((p.dir[0] * mid.dir[0] + p.dir[1] * mid.dir[1] > 0) === (l.side === 'r')); assert.equal(s.size, 2, e.name); }
});
test('Große Straße automatisch zweimal, kleine einmal', () => { const w = D.ways.map(x => ({ ...x, hw: x.name === 'Gartenstraße' ? 'secondary' : 'residential' })), r = R.suggest(w, base); const m = r.legs.filter(l => l.give && l.name === 'Gartenstraße'); assert.ok(m.every(l => l.side !== 'z')); assert.ok(Math.abs(m.reduce((s, l) => s + l.m, 0) - 2 * len(D.ways.find(x => x.name === 'Gartenstraße').g)) < 1); assert.ok(r.legs.some(l => l.side === 'z')); });
test('Nur offene Straßen werden verteilt', () => { const r = R.suggest(D.ways, { ...base, need: e => e.name === 'Schulstraße' }); check(r); assert.deepEqual([...new Set(r.legs.filter(l => l.give).map(l => l.name))], ['Schulstraße']); assert.ok(r.walkM > 800); const o = R.suggest(D.ways, { ...base, loop: false, need: e => e.name === 'Schulstraße' }); check(o, false); assert.ok(o.m < r.m && o.legs.at(-1).give); });
test('Zeitlimit wird eingehalten', () => { for (const h of [.5, 1]) { const r = R.suggest(D.ways, { ...base, maxS: h * 3600 }); check(r); assert.ok(r.s <= h * 3600 && r.s > h * 2000, r.s); assert.ok(r.left > 0); } assert.ok(R.suggest(D.ways, { ...base, maxS: 60 }).tooShort); assert.equal(R.suggest(D.ways, { ...base, need: () => false }), null); });
test('Getrenntes Netz wird per Luftlinie erreicht', () => { const w = [...D.ways, { id: 99, name: 'Inselweg', g: [[50.005, 9], [50.005, 9.002]] }], r = R.suggest(w, base); check(r); assert.ok(r.legs.some(l => l.air) && r.streets.includes('Inselweg')); });
test('Großes Netz in vertretbarer Zeit', () => {
  const w = [], N = 32; for (let i = 0; i < N; i++) { const a = [], b = []; for (let j = 0; j < N; j++) { a.push([50 + i * .001, 9 + j * .0015]); b.push([50 + j * .001, 9 + i * .0015]); } w.push({ id: i, name: 'A' + i, g: a }, { id: 100 + i, name: 'B' + i, g: b }); }
  const t = Date.now(), r = R.suggest(w, { start: [50.01, 9.01], need: () => true, maxS: 3 * 3600 }); check(r); console.log(N * (N - 1) * 2, 'Abschnitte,', Date.now() - t, 'ms'); const t2 = Date.now(); check(R.suggest(w, { start: [50.01, 9.01], need: () => true })); console.log('alles', Date.now() - t2, 'ms'); assert.ok(Date.now() - t < 15000);
});
test('Mitlaufen: Abschnitte werden der Reihe nach abgehakt', () => { const r = R.suggest(D.ways, { ...base, sides: 'sep' }), nav = { i: 0, m: 0 }; for (const l of r.legs) { const at = nav.i; for (const p of C.pieces(l.pts)) R.follow(nav, r.legs, p.q); assert.equal(nav.i, at + 1); } assert.equal(nav.i, r.legs.length); });
test('Sackgasse: hin eine Seite, zurück die andere, kein Leerweg', () => {
  const w = [{ id: 1, name: 'Sackgasse', g: [[50, 9], [50.001, 9], [50.002, 9]] }], r = R.suggest(w, { start: [50, 9], need: () => true }); check(r);
  assert.equal(Math.round(r.walkM), 0); assert.equal(r.legs.length, 1); assert.ok(r.legs[0].back); assert.ok(Math.abs(r.m - 2 * len(w[0].g)) < 1);
  const z = R.suggest(w, { start: [50, 9], need: () => true, sides: 'zig' }); assert.ok(z.walkM > 200 && !z.legs[0].back);
});
