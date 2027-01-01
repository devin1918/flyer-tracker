const test = require('node:test'), assert = require('node:assert'), fs = require('fs');
const C = require('../docs/core.js'), R = require('../docs/route.js'), T = require('../docs/tiles.js'); C.setRef(51.34);
const c = T.parse(fs.readFileSync(__dirname + '/leipzig-14-8759-5460.pbf'), 8759, 5460), net = C.weld(c.w), st = C.groupStreets(net.filter(w => w.name)); C.assign(st, c.h.map((h, i) => [i, ...h]));
test('Kachel: Straßen und Häuser aus Leipzig', () => { assert.ok(st.some(s => s.name === 'Jaspisstraße')); const n = st.reduce((a, s) => a + s.h, 0); assert.ok(n > 400 && n <= c.h.length, n); });
test('Abschneiden am Kachelrand', () => { assert.deepEqual(T.clip([[-10, 5], [10, 5], [20, 5]]), [[[0, 5], [10, 5], [20, 5]]]); assert.deepEqual(T.clip([[-10, 5], [-5, 5]]), []); assert.equal(T.clip([[10, 10], [5000, 10], [5000, 20], [10, 20]]).length, 2); });
test('Ende an durchgehender Straße wird angeschlossen', () => { const n = C.weld([{ name: 'A', g: [[51.34, 12.4], [51.34, 12.402]] }, { name: 'B', g: [[51.340005, 12.401], [51.342, 12.401]] }]); assert.equal(n[0].g.length, 3); assert.equal(R.graph(n).edges.length, 3); });
test('Route auf echtem Netz: lückenlos, alle Häuser, kaum Luftlinien', () => {
  const k = p => p.x.toFixed(1) + ',' + p.y.toFixed(1), m = new Map(st.flatMap(s => s.pcs.map(p => [k(p), [p.hr, p.hl]]))), t = Date.now();
  const r = R.suggest(net, { start: [51.338, 12.475], need: () => true, houses: e => C.pieces(e.pts).reduce((a, p) => { const h = m.get(k(p)) || [0, 0]; return [a[0] + h[0], a[1] + h[1]]; }, [0, 0]) });
  for (let i = 1; i < r.legs.length; i++) assert.ok(C.dist(r.legs[i - 1].pts.at(-1), r.legs[i].pts[0]) < .5);
  console.log(Math.round(r.m), 'm,', Math.round(r.walkM), 'm leer,', r.h, 'Häuser,', r.legs.filter(l => l.air).length, 'Luftlinien,', Date.now() - t, 'ms'); assert.ok(Math.abs(r.h - st.reduce((a, s) => a + s.h, 0)) <= 5);
});
