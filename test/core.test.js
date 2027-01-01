const test = require('node:test'), assert = require('node:assert');
const C = require('../docs/core.js'), D = require('./demo.js');
C.setRef(50);
function rec(legs, id = 'a') { const f = new C.Filter(), pts = []; for (const g of D.walk(legs, 1e12)) { const p = f.add(g.lat, g.lng, g.t, g.acc); if (p) pts.push(p); } return { id, pts }; }
const streets = C.groupStreets(D.ways), st = n => streets.find(s => s.name === n);
function cov(name, tours, ids) { const ix = new C.Index(); tours.forEach(t => ix.add(t.id, t.pts, C.analyse(t, 3.5).runs)); return C.cover(st(name).pcs, [ix], ids); }

test('Straße verteilt, dann zurücklaufen: zählt genau 1x', () => {
  const t = rec([['Gartenstraße', 'v'], ['Gartenstraße', 'l', 1]]), a = C.analyse(t, 3.5), r = cov('Gartenstraße', [t]);
  assert.deepEqual(a.runs.map(r => r.give), [true, false]);
  assert.equal(r.times, 1); assert.ok(r.share > .95, r.share);
});
test('Nur durchgelaufen: zählt 0x, gilt aber als gelaufen', () => {
  const t = rec([['Gartenstraße', 'l']]), r = cov('Gartenstraße', [t]);
  assert.equal(r.times, 0); assert.equal(r.done, 0); assert.ok(st('Gartenstraße').pcs.every(p => p.walked));
});
test('Zwei Touren: 2x; Querstraßen und Parallelstraßen bleiben offen', () => {
  const ts = [rec([['Gartenstraße', 'v']], 'a'), rec([['Gartenstraße', 'v', 1]], 'b')];
  assert.equal(cov('Gartenstraße', ts).times, 2);
  assert.equal(cov('Gartenstraße', ts, new Set(['b'])).times, 1);
  assert.equal(cov('Birkenweg', ts).done, 0); assert.ok(cov('Kirchgasse', ts).share < .15);
});
test('Halbe Straße: etwa 2/3 erledigt', () => { const s = cov('Lindenstraße', [rec([['Lindenstraße', 'v', 0, 0, 2]])]).share; assert.ok(s > .6 && s < .75, s); });
test('Strecke beim Durchlaufen stimmt auf 5 %', () => { const m = C.length(rec([['Gartenstraße', 'l']]).pts); assert.ok(Math.abs(m - 650) < 33, m); });
test('Stillstand erzeugt kaum Strecke und kein Verteilen', () => {
  const t = rec([['Gartenstraße', 'l']]), l = t.pts.at(-1), m0 = C.length(t.pts);
  for (let i = 1; i < 900; i++) t.pts.push([l[0] + Math.sin(i / 9) * 2e-5, l[1], l[2] + i * 1000, 5, 0]);
  assert.ok(C.length(t.pts) - m0 < 15); assert.ok(C.analyse(t, 3.5).runs.every(r => !r.give));
});
test('GPS-Sprung und ungenaue Punkte werden verworfen', () => {
  const f = new C.Filter(); assert.ok(f.add(50, 9, 1000, 5));
  assert.equal(f.add(50.01, 9, 2000, 5), null); assert.equal(f.add(50, 9, 3000, 80), null); assert.ok(f.add(50.00001, 9, 4000, 5));
});
test('Pause: Weg dazwischen zählt nicht', () => {
  const f = new C.Filter(), a = f.add(50, 9, 1000, 5); f.pause(); const b = f.add(50.01, 9, 600000, 5);
  assert.equal(b[4], 1); assert.equal(C.length([a, b]), 0); assert.equal(C.analyse({ pts: [a, b] }, 3.5).ms, 0);
});
test('Manuelle Korrektur schlägt Automatik', () => {
  const t = rec([['Gartenstraße', 'l']]); t.fixes = [[0, 2e12, 1]]; assert.equal(cov('Gartenstraße', [t]).times, 1);
});
test('Straßensuche: Abkürzung, Umlaute und Wortmitte', () => {
  const f = q => C.find(streets, q).map(s => s.name);
  assert.deepEqual(f('garten str.'), ['Gartenstraße']); assert.deepEqual(f('GARTENSTR'), ['Gartenstraße']);
  assert.deepEqual(f('muehlbach'), ['Am Mühlbach']); assert.deepEqual(f('berg'), ['Bergstraße']);
  assert.equal(f('strasse').length, 4); assert.deepEqual(f('  '), []); assert.deepEqual(f('xyz'), []);
});
