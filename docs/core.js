// Auswertung ohne Oberfläche: GPS filtern, Verteilen/Laufen erkennen, Abdeckung zählen.
(function (root) {
  'use strict';
  const R = 6371000, RAD = Math.PI / 180;
  const MAX_ACC = 35;      // ungenauere Punkte (m) verwerfen
  const MAX_SPEED = 12;    // schneller als 12 m/s = GPS-Sprung
  const PIECE = 20;        // Straßen werden in 20-m-Stücke zerlegt
  const REACH = 18;        // so nah (m) muss man am Straßenstück gewesen sein
  const CELL = 30;
  let lat0 = null;

  const setRef = lat => { if (lat0 === null) lat0 = lat; };
  const xy = p => [R * p[1] * RAD * Math.cos(lat0 * RAD), R * p[0] * RAD];
  function dist(a, b) {
    const x = (b[1] - a[1]) * RAD * Math.cos((a[0] + b[0]) / 2 * RAD), y = (b[0] - a[0]) * RAD;
    return Math.hypot(x, y) * R;
  }

  // Punkt: [lat, lng, zeitMs, genauigkeit, luecke]; luecke=1: hier beginnt ein neues Teilstück
  class Filter {
    constructor(last) { this.last = last || null; this.v = 9; this.anchor = last || null; this.gap = !!last; this.rejects = 0; }
    pause() { this.gap = true; }
    add(lat, lng, t, acc) {
      acc = acc || 10;
      if (acc > MAX_ACC) return null;
      const L = this.last;
      if (L && t <= L[2]) return null;
      let gap = this.gap ? 1 : 0;
      if (L && !gap) {
        const d = dist(L, [lat, lng]), s = (t - L[2]) / 1000;
        if (d / s > MAX_SPEED && d > acc * 2) {
          if (++this.rejects < 5) return null;
          gap = 1;
        }
        if (s > 30 && d > 60) gap = 1; // Signal war weg: Strecke dazwischen ist unbekannt
      }
      this.rejects = 0;
      let p;
      if (!L || gap) { this.v = acc * acc; p = [lat, lng, t, Math.round(acc), L ? 1 : 0]; this.anchor = p; }
      else { // einfacher Kalman-Filter gegen Zittern
        this.v += (t - L[2]) / 1000 * 2.2;
        const k = this.v / (this.v + acc * acc);
        p = [L[0] + k * (lat - L[0]), L[1] + k * (lng - L[1]), t, Math.round(acc), 0];
        this.v *= 1 - k;
      }
      this.gap = false; this.last = p;
      return p;
    }
  }

  // Strecke: erst zählen, wenn man sich wirklich wegbewegt hat
  function length(pts) {
    let m = 0, a = null;
    for (const p of pts) {
      if (!a || p[4]) { a = p; continue; }
      const d = dist(a, p);
      if (d >= 7) { m += d; a = p; }
    }
    return m;
  }

  function parts(pts) {
    const out = []; let s = 0;
    for (let i = 1; i <= pts.length; i++) if (i === pts.length || pts[i][4]) { if (i > s) out.push([s, i - 1]); s = i; }
    return out;
  }

  // Liefert Abschnitte {a, b, give}. give = Flyer verteilt (langsames Vorankommen wegen Stopps an Häusern)
  function classify(pts, kmh) {
    const thr = (kmh || 3.5) / 3.6, runs = [];
    for (const [s, e] of parts(pts)) {
      const n = e - s + 1, tc = new Float64Array(n);
      // Lange Pausen auf der Stelle (über 90 s) auf 15 s kürzen, sonst sähe Warten wie Verteilen aus
      for (let i = 1; i < n; i++) tc[i] = (pts[s + i][2] - pts[s + i - 1][2]) / 1000;
      for (let i = 0; i < n - 1;) {
        let j = i; while (j + 1 < n && dist(pts[s + i], pts[s + j + 1]) < 12) j++;
        const T = (pts[s + j][2] - pts[s + i][2]) / 1000;
        if (T > 90) { for (let k = i + 1; k <= j; k++) tc[k] *= 15 / T; i = j; } else i++;
      }
      for (let i = 1; i < n; i++) tc[i] += tc[i - 1];
      const lab = new Uint8Array(n); let a = 0, b = 0;
      for (let i = 0; i < n; i++) {
        while (tc[a] < tc[i] - 30) a++;
        while (b + 1 < n && tc[b + 1] <= tc[i] + 30) b++;
        const T = tc[b] - tc[a], P = pts[s + i];
        lab[i] = T >= 20 && (dist(P, pts[s + a]) + dist(P, pts[s + b])) / T < thr ? 1 : 0;
      }
      let rs = [];
      for (let i = 0; i < n; i++) { const q = rs[rs.length - 1]; if (q && q.l === lab[i]) q.b = i; else rs.push({ l: lab[i], a: i, b: i }); }
      const merge = () => { rs = rs.reduce((o, r) => { const q = o[o.length - 1]; if (q && q.l === r.l) q.b = r.b; else o.push(r); return o; }, []); };
      rs.forEach((r, i) => { if (!r.l && i && i < rs.length - 1 && tc[r.b] - tc[r.a] < 35) r.l = 1; }); merge();
      const span = r => { let m = 0; for (let i = r.a; i <= r.b; i += 3) m = Math.max(m, dist(pts[s + r.a], pts[s + i])); return m; };
      rs.forEach(r => { if (r.l && span(r) < 40) r.l = 0; }); merge();
      rs.forEach((r, i) => runs.push({ a: s + (i ? r.a - 1 : r.a), b: s + r.b, give: !!r.l }));
    }
    return runs;
  }

  // Manuelle Korrekturen: [vonMs, bisMs, give]; die letzte gewinnt
  function applyFixes(pts, runs, fixes) {
    if (!fixes || !fixes.length) return runs;
    const out = [];
    for (const r of runs) {
      let cur = null;
      for (let i = r.a; i < r.b; i++) {
        const t = (pts[i][2] + pts[i + 1][2]) / 2; let g = r.give;
        for (const f of fixes) if (t >= f[0] && t <= f[1]) g = !!f[2];
        if (cur && cur.give === g) cur.b = i + 1; else out.push(cur = { a: i, b: i + 1, give: g });
      }
      if (r.a === r.b) out.push(r);
    }
    return out;
  }

  function analyse(tour, kmh) {
    const runs = applyFixes(tour.pts, classify(tour.pts, kmh), tour.fixes);
    let giveMs = 0, ms = 0;
    for (const r of runs) { const d = tour.pts[r.b][2] - tour.pts[r.a][2]; ms += d; if (r.give) giveMs += d; }
    return { runs, giveMs, ms, standMs: standing(tour.pts), m: length(tour.pts) };
  }

  // Zeit, in der man länger als 90 s am selben Fleck stand (Pause, nicht Briefkasten)
  function standing(pts) {
    let ms = 0;
    for (const [s, e] of parts(pts)) for (let i = s; i < e;) { let j = i; while (j < e && dist(pts[i], pts[j + 1]) < 12) j++; const T = pts[j][2] - pts[i][2]; if (T > 9e4) { ms += T; i = j; } else i++; }
    return ms;
  }

  // Merkmale eines Abschnitts und wie sicher die Erkennung ist (0.5 = geraten, 1 = von Hand festgelegt)
  function judge(pts, r, kmh, fixes) {
    const p = pts.slice(r.a, r.b + 1), s = (p[p.length - 1][2] - p[0][2]) / 1000, m = length(p), thr = kmh || 3.5;
    let stops = 0, j = 0, busy = false;
    for (let i = 0; i < p.length; i++) { while (p[i][2] - p[j][2] > 6000) j++; const dt = (p[i][2] - p[j][2]) / 1000, slow = dt >= 3 && dist(p[i], p[j]) / dt < .55; if (slow && !busy) stops++; busy = slow; }
    const v = s ? m / s * 3.6 : 0, per = m > 20 ? stops / m * 100 : 0, q = Math.min(1, per / 4), mid = (p[0][2] + p[p.length - 1][2]) / 2;
    const hand = (fixes || []).some(f => mid >= f[0] && mid <= f[1]), d = r.give ? (thr - v) / thr / .35 : (v - thr) / thr / .25;
    return { stops, v, m, s, hand, conf: hand ? 1 : Math.max(.5, Math.min(.98, .5 + .3 * Math.max(-.5, Math.min(1, d)) + .18 * (r.give ? q : 1 - q))) };
  }

  // Aus deinen Korrekturen lernen: welche Geschwindigkeitsgrenze passt am besten zu dem, was du selbst festgelegt hast?
  function learn(tours) {
    const l = tours.filter(t => t.pts.length > 30 && t.fixes && t.fixes.length).sort((a, b) => b.start - a.start).slice(0, 6), n = l.reduce((s, t) => s + t.fixes.length, 0); if (n < 3) return null;
    let best = null, all = 0;
    for (let k = 2; k <= 5; k += .25) {
      let bad = 0, tot = 0;
      for (const t of l) for (const r of classify(t.pts, k)) for (let i = r.a; i < r.b; i++) { const d = t.pts[i + 1][2] - t.pts[i][2], m = t.pts[i][2] + d / 2; let g = null; for (const f of t.fixes) if (m >= f[0] && m <= f[1]) g = !!f[2]; if (g === null) continue; tot += d; if (g !== r.give) bad += d; }
      all = tot; const c = bad + Math.abs(k - 3.5) * 3e4; if (!best || c < best.c) best = { c, k, bad };
    }
    return all < 3e5 ? null : { kmh: best.k, ms: all, hit: 1 - best.bad / all, n };
  }
  const inPoly = (p, l) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][0] > p[0]) !== (l[j][0] > p[0]) && p[1] < (l[j][1] - l[i][1]) * (p[0] - l[i][0]) / (l[j][0] - l[i][0]) + l[i][1]) c = !c; return c; };

  // Räumlicher Index: welche Tour war wo, verteilend (give) oder nur laufend
  class Index {
    constructor() { this.h = new Map(); }
    add(id, pts, runs) {
      for (const r of runs) {
        let lx = null, ly = 0;
        for (let i = r.a; i <= r.b; i++) {
          let a = i, b = i; // Laufrichtung über ca. 15 m, damit Wege zur Haustür nicht stören
          while (a > r.a && dist(pts[a], pts[i]) < 15) a--;
          while (b < r.b && dist(pts[b], pts[i]) < 15) b++;
          const A = xy(pts[a]), B = xy(pts[b]), P = xy(pts[i]);
          if (lx !== null && i < r.b && Math.hypot(P[0] - lx, P[1] - ly) < 4) continue;
          const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
          const ux = len > 8 ? (B[0] - A[0]) / len : 0, uy = len > 8 ? (B[1] - A[1]) / len : 0;
          const d = lx === null ? 0 : Math.hypot(P[0] - lx, P[1] - ly), k = Math.max(1, Math.ceil(d / 8));
          for (let q = 1; q <= k; q++) {
            const x = lx === null ? P[0] : lx + (P[0] - lx) * q / k, y = lx === null ? P[1] : ly + (P[1] - ly) * q / k;
            const key = Math.floor(x / CELL) + ',' + Math.floor(y / CELL);
            let c = this.h.get(key); if (!c) this.h.set(key, c = []);
            c.push([id, x, y, ux, uy, r.give]);
          }
          lx = P[0]; ly = P[1];
        }
      }
    }
    // Von Hand bestätigte Straßenstücke zählen wie verteilt
    mark(id, pcs) { for (const p of pcs) { const k = Math.floor(p.x / CELL) + ',' + Math.floor(p.y / CELL); let c = this.h.get(k); if (!c) this.h.set(k, c = []); c.push([id, p.x, p.y, p.dir[0], p.dir[1], true]); } }
    // dir weglassen = jede Richtung zählt
    at(x, y, dir, reach) {
      reach = reach || REACH;
      const give = new Set(), walk = new Set(), cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const e of this.h.get((cx + i) + ',' + (cy + j)) || []) {
        if (Math.hypot(e[1] - x, e[2] - y) > reach) continue;
        if (dir && (e[3] || e[4]) && Math.abs(dir[0] * e[3] + dir[1] * e[4]) < 0.6) continue;
        (e[5] ? give : walk).add(e[0]);
      }
      return { give, walk };
    }
  }

  // Linie (Straße oder Plan) in gleich lange Stücke teilen
  function pieces(line) {
    const out = [];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], d = dist(a, b); if (d < 1) continue;
      const k = Math.max(1, Math.round(d / PIECE)), A = xy(a), B = xy(b), l = Math.hypot(B[0] - A[0], B[1] - A[1]);
      for (let q = 0; q < k; q++) {
        const f = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        out.push({ p: f(q / k), q: f((q + 1) / k), m: d / k, x: A[0] + (B[0] - A[0]) * (q + .5) / k, y: A[1] + (B[1] - A[1]) * (q + .5) / k, dir: [(B[0] - A[0]) / l, (B[1] - A[1]) / l] });
      }
    }
    return out;
  }

  // ids: optionale Menge erlaubter Touren (z. B. nur die letzten 30 Tage)
  function cover(pcs, indexes, ids, reach) {
    let total = 0, done = 0, hd = 0; const seen = new Set();
    for (const p of pcs) {
      p.n = 0; p.walked = false;
      for (const ix of indexes) {
        const r = ix.at(p.x, p.y, p.dir, reach);
        for (const id of r.give) if (!ids || ids.has(id)) { p.n++; seen.add(id); }
        for (const id of r.walk) if (!ids || ids.has(id)) p.walked = true;
      }
      total += p.m; if (p.n) { done += p.m; hd += (p.hr || 0) + (p.hl || 0); }
    }
    // Wie oft war die Straße dran: so oft, wie mindestens 70 % der Länge erreicht wurden
    let times = 0;
    while (total && pcs.reduce((s, p) => s + (p.n > times ? p.m : 0), 0) >= total * .7) times++;
    return { total, done, hd, share: total ? done / total : 0, times, seen };
  }

  // Schreibweisen angleichen: "Garten Str." = "Gartenstraße", "Mühlbach" = "Muehlbach"
  const norm = s => s.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/str(\.|(?=\s|$))/g, 'strasse').replace(/[^a-z0-9]/g, '');
  function find(list, q) {
    const n = norm(q); if (!n) return [];
    return list.map(s => ({ s, i: norm(s.name).indexOf(n) })).filter(r => r.i >= 0).sort((a, b) => (a.i > 0) - (b.i > 0) || a.s.name.localeCompare(b.s.name, 'de')).map(r => r.s);
  }

  // Straßenstücke gleichen Namens zusammenfassen, aber nicht über Ortsgrenzen hinweg
  function groupStreets(ways) {
    const gs = [];
    for (const w of ways) {
      const near = gs.filter(g => g.name === w.name && g.ways.some(o => o.g.some(a => w.g.some(b => dist(a, b) < 300))));
      const g = near[0] || { name: w.name, ways: [] };
      if (!near.length) gs.push(g);
      for (const o of near.slice(1)) { g.ways.push(...o.ways); gs.splice(gs.indexOf(o), 1); }
      g.ways.push(w);
    }
    for (const g of gs) { g.pcs = g.ways.flatMap(w => pieces(w.g)); }
    return gs.filter(g => g.pcs.length).map((g, i) => Object.assign(g, { id: i + 1 }));
  }

  // Häuser [id, lat, lng, straße, hausnummer] der Straße gleichen Namens zuordnen, je Stück rechts (hr) und links (hl) der Linienrichtung
  function assign(streets, houses) {
    const by = new Map(), EST = 15;
    for (const g of streets) { g.h = g.u = 0; g.ty = [0, 0, 0, 0]; g.seen = new Map(); for (const p of g.pcs) { p.hr = p.hl = p.u = 0; p.hs = []; } const n = norm(g.name); if (!by.has(n)) by.set(n, []); by.get(n).push(g); }
    const grid = new Map(), at = (x, y) => Math.floor(x / 60) + ',' + Math.floor(y / 60);
    for (const g of streets) for (const p of g.pcs) { const k = at(p.x, p.y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([g, p]); }
    for (const h of houses) {
      const q = xy([h[1], h[2]]); let b = null, m = h[3] ? 120 : 60, bg = null;
      const look = (g, p) => { const d = Math.hypot(p.x - q[0], p.y - q[1]); if (d < m) { m = d; b = p; bg = g; } };
      if (h[3]) { for (const g of by.get(norm(h[3])) || []) for (const p of g.pcs) look(g, p); }
      else for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const [g, p] of grid.get(at(q[0] + i * 60, q[1] + j * 60)) || []) look(g, p); // ohne Straßenname: nächste Straße
      const nr = h[4].toLowerCase().replace(/\s/g, ''); if (!b) continue; const old = bg.seen.get(nr); if (old && old.some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) < 40)) continue; // Läden im selben Haus nicht doppelt zählen
      bg.seen.set(nr, (old || []).concat([q])); bg.h++; const un = h[6] || 1; bg.u += un; b.u += un; bg.ty[h[5] || 0]++; b.hs.push([h[1], h[2], h[4], h[5] || 0]); if (b.dir[1] * (q[0] - b.x) - b.dir[0] * (q[1] - b.y) > 0) b.hr++; else b.hl++;
    }
    const known = streets.filter(g => g.h).length >= streets.length * .2; // Gebiet hat Hausnummern in der Karte
    for (const g of streets) {
      delete g.seen; g.est = false; g.none = known && !g.h;
      if (!known && !g.h) { g.est = true; for (const p of g.pcs) { p.hr = p.hl = p.m / EST / 2; p.u = p.m / EST; g.h += p.m / EST; g.u += p.m / EST; } } // ohne Daten: grob ein Haus je 15 m Straße
    }
    return known;
  }

  // Kreuzungen dicht machen: fast gleiche Punkte zusammenlegen, Enden an durchlaufende Straßen anschließen
  function weld(ways) {
    const SNAP = 1.5, pts = new Map(), cell = (x, y, c) => Math.floor(x / c) + ',' + Math.floor(y / c);
    const canon = p => { const q = xy(p); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const o of pts.get(cell(q[0] + i * SNAP, q[1] + j * SNAP, SNAP)) || []) if (Math.hypot(o.q[0] - q[0], o.q[1] - q[1]) < SNAP) return o; const o = { p, q }, k = cell(q[0], q[1], SNAP); if (!pts.has(k)) pts.set(k, []); pts.get(k).push(o); return o; };
    const out = ways.map(w => Object.assign({}, w, { o: w.g.map(canon).filter((p, i, a) => !i || p !== a[i - 1]) })), segs = new Map(), ins = new Map();
    out.forEach((w, n) => { for (let i = 1; i < w.o.length; i++) { const a = w.o[i - 1].q, b = w.o[i].q, k = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20), seen = new Set(); for (let t = 0; t <= k; t++) { const c = cell(a[0] + (b[0] - a[0]) * t / k, a[1] + (b[1] - a[1]) * t / k, 20); if (!seen.has(c)) { seen.add(c); if (!segs.has(c)) segs.set(c, []); segs.get(c).push([n, i]); } } } });
    for (const w of out) for (const e of [w.o[0], w.o[w.o.length - 1]]) { if (!e || e.done) continue; e.done = true; const hit = new Set(); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const [n, k] of segs.get(cell(e.q[0] + i * 10, e.q[1] + j * 10, 20)) || []) {
      const id = n + ':' + k; if (hit.has(id) || out[n].o.includes(e)) continue; hit.add(id); const a = out[n].o[k - 1].q, b = out[n].o[k].q, l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = l ? ((e.q[0] - a[0]) * (b[0] - a[0]) + (e.q[1] - a[1]) * (b[1] - a[1])) / l : 0;
      if (t > 0 && t < 1 && Math.hypot(a[0] + (b[0] - a[0]) * t - e.q[0], a[1] + (b[1] - a[1]) * t - e.q[1]) < 2) { if (!ins.has(n)) ins.set(n, []); ins.get(n).push([k, t, e]); }
    } }
    for (const [n, l] of ins) for (const [k, , e] of l.sort((a, b) => b[0] - a[0] || b[1] - a[1])) out[n].o.splice(k, 0, e);
    return out.filter(w => w.o.length > 1).map(w => { const r = Object.assign({}, w, { g: w.o.map(o => o.p) }); delete r.o; return r; });
  }

  const api = { judge, learn, inPoly, weld, setRef, xy, dist, Filter, length, classify, analyse, Index, pieces, cover, groupStreets, assign, find, REACH };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
