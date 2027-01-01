// Nur für die Vorschau: erfundener Ort und ein simulierter Verteiler.
(function (root) {
  'use strict';
  const O = [50, 9], ky = 111195, kx = ky * Math.cos(50 * Math.PI / 180);
  const ll = (x, y) => [O[0] + y / ky, O[1] + x / kx];
  const S = {
    'Ahornweg': [[-330, 190], [-120, 200], [90, 190], [300, 205]],
    'Birkenweg': [[-335, 90], [-120, 98], [95, 90], [305, 100]],
    'Gartenstraße': [[-340, -15], [-120, -8], [100, -12], [310, -5]],
    'Lindenstraße': [[-340, -125], [-120, -118], [100, -120], [312, -112]],
    'Schulstraße': [[-340, -230], [-120, -226], [102, -228], [315, -220]],
    'Bergstraße': [[-330, 190], [-335, 90], [-340, -15], [-340, -125], [-340, -230]],
    'Kirchgasse': [[90, 190], [95, 90], [100, -12], [100, -120], [102, -228]],
    'Am Mühlbach': [[300, 205], [305, 100], [310, -5], [312, -112], [315, -220]]
  };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // mode 'v' = verteilen (an jedem Haus kurz rein), 'l' = durchlaufen
  function* walk(legs, t) {
    let nx = 0, ny = 0, x = null, y;
    const out = () => { nx = nx * .93 + (rnd() - .5) * 1.5; ny = ny * .93 + (rnd() - .5) * 1.5; t += 1000; const p = ll(x + nx, y + ny); return { lat: p[0], lng: p[1], t, acc: 4 + rnd() * 4 }; };
    function* go(X, Y, v) { let d; while ((d = Math.hypot(X - x, Y - y)) > v) { x += (X - x) / d * v; y += (Y - y) / d * v; yield out(); } x = X; y = Y; }
    for (const [name, mode, back, from = 0, to = 9] of legs) {
      let L = S[name].slice(from, to + 1); if (back) L = L.reverse();
      if (x === null) [x, y] = L[0]; else yield* go(L[0][0], L[0][1], 1.35);
      for (let i = 1; i < L.length; i++) {
        const [ax, ay] = L[i - 1], [bx, by] = L[i], d = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / d, uy = (by - ay) / d;
        if (mode === 'l') { yield* go(bx, by, 1.35); continue; }
        for (let m = 12, side = 1; m < d; m += 11, side = -side) {
          yield* go(ax + ux * m, ay + uy * m, 1.25);
          yield* go(ax + ux * m - uy * 7 * side, ay + uy * m + ux * 7 * side, 1.25);
          for (let w = 4 + rnd() * 5; w > 0; w--) yield out();
        }
        yield* go(bx, by, 1.25);
      }
    }
  }
  const ways = Object.entries(S).map(([name, l], i) => ({ id: i + 1, name, g: l.map(p => ll(...p)) }));
  const houses = [], addr = [];
  for (const n of ['Ahornweg', 'Birkenweg', 'Gartenstraße', 'Lindenstraße', 'Schulstraße']) for (let i = 1; i < 4; i++) {
    const [ax, ay] = S[n][i - 1], [bx, by] = S[n][i], d = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / d, uy = (by - ay) / d;
    for (let m = 24; m < d - 18; m += 22) for (const s of [-1, 1]) {
      const c = (a, b) => ll(ax + ux * (m + a) - uy * s * b, ay + uy * (m + a) + ux * s * b), w = 6 + rnd() * 2, h = 24 + rnd() * 6;
      if (n === 'Gartenstraße' && i === 2 && s < 0) continue;
      addr.push(['d' + addr.length, ...c(0, 20), n, String(addr.filter(a => a[3] === n).length + 1)]); houses.push([c(-w, 13), c(w, 13), c(w, h), c(-w, h)]);
    }
  }
  const poly = a => a.map(p => ll(...p));
  root.Demo = {
    center: ll(-10, -10), ways, houses, addr, walk,
    park: poly([[-105, -28], [85, -30], [85, -104], [-105, -102]]),
    water: poly([[372, 330], [350, 190], [366, 60], [348, -90], [362, -330]]),
    past: [
      { name: 'Ahornweg und Birkenweg', days: 41, legs: [['Ahornweg', 'v'], ['Ahornweg', 'l', 1], ['Bergstraße', 'l', 0, 0, 1], ['Birkenweg', 'v']] },
      { name: 'Ahornweg zweite Runde', days: 12, legs: [['Ahornweg', 'v'], ['Am Mühlbach', 'l', 0, 0, 1], ['Birkenweg', 'v', 1, 2, 3]] },
      { name: 'Lindenstraße halb', days: 4, legs: [['Lindenstraße', 'v', 0, 0, 2], ['Kirchgasse', 'l', 0, 3, 4]] }
    ],
    live: [['Gartenstraße', 'v'], ['Gartenstraße', 'l', 1], ['Bergstraße', 'l', 0, 2, 4], ['Schulstraße', 'v'], ['Schulstraße', 'l', 1]]
  };
  if (typeof module !== 'undefined') module.exports = root.Demo;
})(typeof self !== 'undefined' ? self : this);
