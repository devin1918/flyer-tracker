const test = require('node:test'), assert = require('node:assert'), fs = require('fs');
const C = require('../docs/core.js'), S = require('../docs/stats.js'), R = require('../docs/route.js'), T = require('../docs/tiles.js'), D = require('./demo.js');
C.setRef(50);
const rec = (legs, t0) => { const f = new C.Filter(), pts = []; for (const g of D.walk(legs, t0)) { const q = f.add(g.lat, g.lng, g.t, g.acc); if (q) pts.push(q); } return pts; };
test('Sicherheit der Erkennung: Verteilen und Rückweg sind klar, Korrektur ist 100 %', () => {
  const pts = rec([['Ahornweg', 'v'], ['Ahornweg', 'l', 1]], 1e12), a = C.analyse({ pts }, 3.5), g = a.runs.find(r => r.give), w = a.runs.filter(r => !r.give).sort((x, y) => y.b - y.a - x.b + x.a)[0];
  const jg = C.judge(pts, g, 3.5), jw = C.judge(pts, w, 3.5); assert.ok(jg.conf > .75, 'give ' + JSON.stringify(jg)); assert.ok(jw.conf > .75, 'walk ' + JSON.stringify(jw)); assert.ok(jg.stops > 20 && jw.stops < 4);
  assert.equal(C.judge(pts, g, 3.5, [[pts[0][2], pts[pts.length - 1][2], 0]]).conf, 1);
});
test('Lernen: erst ab drei Korrekturen, dann passt die Grenze zum eigenen Tempo', () => {
  const pts = rec([['Ahornweg', 'v'], ['Ahornweg', 'l', 1]], 1e12), r = C.analyse({ pts }, 3.5).runs.find(r => r.give), t = { start: 1, pts, fixes: [[pts[r.a][2], pts[r.b][2], 0]] };
  assert.equal(C.learn([t]), null); t.fixes = [t.fixes[0], t.fixes[0], t.fixes[0]]; const l = C.learn([t]); assert.ok(l.kmh < 3, JSON.stringify(l));
});
test('Langes Stehen ist Pause, kurze Stopps nicht', () => {
  const pts = []; for (let i = 0; i < 100; i++) pts.push([50 + i * 1e-5, 9, i * 1000, 5, 0]); for (let i = 0; i < 300; i++) pts.push([50 + 99e-5, 9, 1e5 + i * 1000, 5, 0]);
  const s = C.analyse({ pts }, 3.5).standMs; assert.ok(s > 29e4 && s < 32e4, s);
});
test('Von Hand bestätigt zählt als ein Mal, auch in Querstraßen nicht mehr', () => {
  const ix = new C.Index(), st = C.groupStreets(D.ways), a = st.find(s => s.name === 'Ahornweg'), b = st.find(s => s.name === 'Kirchgasse'); ix.mark('m1', a.pcs);
  assert.equal(C.cover(a.pcs, [ix]).times, 1); assert.equal(C.cover(b.pcs, [ix]).done, 0);
});
test('Endpunkt: Route beginnt am Start und endet am Ziel, alles ist dabei', () => {
  const net = C.weld(D.ways), start = D.ways[0].g[0], end = D.ways.find(w => w.name === 'Schulstraße').g[3], r = R.suggest(net, { start, end, need: e => /weg|Garten/.test(e.name), sides: 'zig' });
  assert.ok(C.dist(r.legs[0].pts[0], start) < 3); const l = r.legs[r.legs.length - 1].pts; assert.ok(C.dist(l[l.length - 1], end) < 3); assert.deepEqual(r.streets.sort(), ['Ahornweg', 'Birkenweg', 'Gartenstraße']);
  for (let i = 1; i < r.legs.length; i++) { const p = r.legs[i - 1].pts; assert.ok(C.dist(p[p.length - 1], r.legs[i].pts[0]) < 1, 'Lücke'); }
});
test('Feste Reihenfolge: bleibt erhalten, lückenlos, nie kürzer als optimiert', () => {
  const net = C.weld(D.ways), start = D.ways[0].g[0], o = { start, need: e => /weg|straße/.test(e.name) && e.name !== 'Bergstraße', sides: 'sep' }, r = R.suggest(net, o), g = r.legs.filter(l => l.give), rev = g.slice().reverse(), x = R.arrange(R.graph(net), rev, start, { loop: true });
  assert.deepEqual(x.legs.filter(l => l.give).map(l => l.name), rev.map(l => l.name)); for (let i = 1; i < x.legs.length; i++) { const p = x.legs[i - 1].pts; assert.ok(C.dist(p[p.length - 1], x.legs[i].pts[0]) < 1, 'Lücke'); }
  const a = R.arrange(R.graph(net), g.slice().sort((a, b) => a.name.localeCompare(b.name)), start, { loop: true }); assert.ok(r.m <= a.m + 1 && r.m <= x.m + 1, [r.m, a.m, x.m].join());
});
test('Gebäudearten: geschätzte Briefkästen nie kleiner als Hausnummern', () => {
  const c = T.parse(fs.readFileSync(__dirname + '/leipzig-14-8759-5460.pbf'), 8759, 5460), n = [0, 0, 0, 0]; let u = 0; for (const h of c.h) { n[h[4]]++; u += h[5]; }
  assert.equal(c.h.length, 496); assert.ok(n[1] > 200 && n[2] > 10 && n[3] > 10, n.join()); assert.ok(u >= c.h.length && u < c.h.length * 3, u); console.log('  Arten', n.join(), 'Briefkästen', u);
});
test('Zeiträume', () => {
  const now = +new Date(2026, 11, 31, 15); assert.equal(S.since('week', now), +new Date(2026, 11, 28)); assert.equal(S.since('month', now), +new Date(2026, 11, 1)); assert.equal(S.since('year', now), +new Date(2026, 0, 1));
  const b = S.buckets('week', now, [{ t: +new Date(2026, 11, 29, 9), m: 1000, ms: 5 }, { t: +new Date(2026, 11, 27, 9), m: 9, ms: 9 }]); assert.equal(b.length, 7); assert.equal(b[1].m, 1000); assert.equal(b.reduce((s, x) => s + x.m, 0), 1000); assert.equal(S.buckets('year', now, []).length, 12); assert.equal(S.buckets('month', now, []).length, 31);
});
test('GPX: schreiben und wieder lesen, mit Sonderzeichen und Lücken', () => {
  const t = { name: 'Süd <& "Nord"', pts: [[51.1, 12.1, 1e12, 5, 0, 120], [51.2, 12.2, 1e12 + 1000, 5, 0], [51.3, 12.3, 1e12 + 9000, 5, 1]] }, r = S.parseGpx(S.gpx(t)); assert.equal(r.name, t.name); assert.deepEqual(r.pts, [[51.1, 12.1, 1e12, 0, 120], [51.2, 12.2, 1e12 + 1000, 0, null], [51.3, 12.3, 1e12 + 9000, 1, null]]);
  assert.throws(() => S.parseGpx('<html></html>')); assert.equal(S.parseGpx('<gpx><rte><name>A</name><rtept lat="1" lon="2"/><rtept lon="3" lat="2"></rtept></rte></gpx>').pts.length, 2);
});
test('CSV: Zahlen deutsch, Formeln entschärft', () => { assert.equal(S.csv([['a;b', 1.5, '=1+1', 'x"y']]), '\ufeff"a;b";1,5;\'=1+1;"x""y"\r\n'); });
