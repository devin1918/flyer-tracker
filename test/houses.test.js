const test = require('node:test'), assert = require('node:assert');
const C = require('../docs/core.js'), R = require('../docs/route.js'), D = require('./demo.js'); C.setRef(50);
const S = () => C.groupStreets(D.ways), k = p => p.x.toFixed(1) + ',' + p.y.toFixed(1);
test('Jedes Haus genau einmal, auf der richtigen Seite', () => {
  const s = S(); assert.ok(C.assign(s, D.addr)); assert.equal(s.reduce((a, x) => a + x.h, 0), D.addr.length);
  const g = s.find(x => x.name === 'Gartenstraße'), n = D.addr.filter(a => a[3] === 'Gartenstraße'), north = n.filter(a => a[1] > 50 - 8 / 111195).length; // Linie läuft nach Osten: links = Norden
  assert.equal(g.pcs.reduce((a, p) => a + p.hl, 0), north); assert.equal(g.pcs.reduce((a, p) => a + p.hr, 0), n.length - north); assert.ok(north && north !== n.length);
});
test('Gleiche Hausnummer (Laden im Haus) zählt einmal, Schreibweise egal', () => { const s = S(), h = [50, 9.0005]; C.assign(s, [['n1', ...h, 'Gartenstraße', '7 a'], ['w1', ...h, 'Gartenstr.', '7A'], ['n2', ...h, 'Weit weg', '1']]); assert.equal(s.reduce((a, x) => a + (x.est ? 0 : x.h), 0), 1); });
test('Ohne Hausnummern wird geschätzt', () => { const s = S(); assert.equal(C.assign(s, []), false); assert.ok(s.every(x => x.est && x.h > 5)); });
for (const sides of ['zig', 'sep', 'auto']) test('Route zählt alle Häuser genau einmal: ' + sides, () => {
  const s = S(); C.assign(s, D.addr); const m = new Map(s.flatMap(x => x.pcs.map(p => [k(p), [p.hr, p.hl]])));
  const r = R.suggest(D.ways, { start: [50, 9], need: () => true, sides, houses: e => C.pieces(e.pts).reduce((a, p) => { const h = m.get(k(p)); return [a[0] + h[0], a[1] + h[1]]; }, [0, 0]) });
  assert.equal(r.h, D.addr.length); assert.equal(r.legs.reduce((a, l) => a + l.h, 0), D.addr.length);
});
