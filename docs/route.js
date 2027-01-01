// Routenvorschlag: alle offenen Straßen ablaufen und dabei möglichst wenig doppelt gehen (Briefträgerproblem).
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
  const WALK = 4.7 / 3.6, GIVE = 2.2 / 3.6; // m/s: nur laufen, beide Seiten im Zickzack verteilen
  const BIG = /^(primary|secondary|tertiary)$/;

  class Heap {
    constructor() { this.a = []; }
    push(d, v) { const a = this.a; let i = a.length; a.push([d, v]); while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
    pop() { const a = this.a, r = a[0], l = a.pop(); if (a.length) { a[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[i][0] <= a[c][0]) break; [a[c], a[i]] = [a[i], a[c]]; i = c; } } return r; }
  }

  // Straßen an Kreuzungen in Kanten zerlegen
  function graph(ways) {
    const use = new Map(), key = p => p[0].toFixed(6) + ',' + p[1].toFixed(6), nodes = [], id = new Map(), edges = [], adj = [];
    for (const w of ways) w.g.forEach((p, i) => use.set(key(p), (use.get(key(p)) || 0) + (i && i < w.g.length - 1 ? 1 : 2)));
    const node = p => { const k = key(p); if (!id.has(k)) { id.set(k, nodes.length); nodes.push(p); adj.push([]); } return id.get(k); };
    const link = (u, v, pts, o) => { let m = 0; for (let i = 1; i < pts.length; i++) m += C.dist(pts[i - 1], pts[i]); const e = Object.assign({ i: edges.length, u, v, pts, m }, o); edges.push(e); adj[u].push(e.i); if (u !== v) adj[v].push(e.i); return e; };
    for (const w of ways) {
      let s = 0;
      for (let i = 1; i < w.g.length; i++) if (i === w.g.length - 1 || use.get(key(w.g[i])) > 1) { const pts = w.g.slice(s, i + 1); s = i; if (pts.length > 1) link(node(pts[0]), node(pts[pts.length - 1]), pts, { name: w.name || '', one: false, big: BIG.test(w.hw || '') }); }
    }
    // Zweispurig getrennte Straßen sind zwei parallele Linien: dort hat jede Linie nur eine Häuserseite
    const big = edges.filter(e => e.big && e.name).map(e => [e, C.pieces(e.pts)]);
    for (const [e, ps] of big) { const n = ps.filter(p => big.some(([f, qs]) => f !== e && f.name === e.name && qs.some(q => { const x = q.x - p.x, y = q.y - p.y, s = Math.abs(x * p.dir[1] - y * p.dir[0]); return s > 5 && s < 28 && Math.abs(x * p.dir[0] + y * p.dir[1]) < 15 && Math.abs(p.dir[0] * q.dir[0] + p.dir[1] * q.dir[1]) > .9; }))).length; if (n > ps.length * .6) e.one = true; }
    return { nodes, edges, adj, link };
  }
  function dijkstra(G, src, stop) {
    const n = G.nodes.length, d = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1), h = new Heap();
    for (const s of src) { d[s] = 0; h.push(0, s); }
    while (h.a.length) {
      const [x, v] = h.pop(); if (x > d[v]) continue;
      if (stop && stop(v)) return { d, via, hit: v };
      for (const i of G.adj[v]) { const e = G.edges[i], w = e.u === v ? e.v : e.u; if (x + e.m < d[w]) { d[w] = x + e.m; via[w] = i; h.push(d[w], w); } }
    }
    return { d, via, hit: -1 };
  }
  function trace(G, r, v) { const out = []; while (r.via[v] >= 0) { const e = G.edges[r.via[v]]; out.push(e.i); v = e.u === v ? e.v : e.u; } return out; }
  function near(nodes, list, p) { let b = -1, m = Infinity; for (const i of list) { const d = C.dist(nodes[i], p); if (d < m) { m = d; b = i; } } return [b, m]; }

  // Getrennte Straßennetze per Luftlinie verbinden, falls ein Verbindungsweg in den Daten fehlt
  function connect(G, must, start) {
    const comp = new Int32Array(G.nodes.length).fill(-1), groups = [];
    for (let s = 0; s < comp.length; s++) if (comp[s] < 0) { const g = [s]; comp[s] = groups.length; for (const v of g) for (const i of G.adj[v]) { const e = G.edges[i], w = e.u === v ? e.v : e.u; if (comp[w] < 0) { comp[w] = groups.length; g.push(w); } } groups.push(g); }
    const main = groups[comp[start]].slice(), todo = new Set(must.map(e => comp[e.u])); todo.delete(comp[start]);
    while (todo.size) {
      let best = null;
      for (const c of todo) for (const v of groups[c]) { const [a, m] = near(G.nodes, main, G.nodes[v]); if (!best || m < best.m) best = { a, v, m, c }; }
      G.link(best.a, best.v, [G.nodes[best.a], G.nodes[best.v]], { name: '', air: true }); main.push(...groups[best.c]); todo.delete(best.c);
    }
  }

  const two = (e, sides) => !e.one && (sides === 'sep' || (sides !== 'zig' && e.big)); // zwei Durchgänge, je Seite einer
  const giveTime = (e, sides, v) => two(e, sides) ? e.m * (1 / v + 1 / WALK) : e.m / v;

  function solve(G, req, start, o, cache) {
    const inst = [], on = new Map(), add = (i, give) => { const k = inst.length; inst.push({ i, give }); const e = G.edges[i]; for (const v of [e.u, e.v]) { if (!on.has(v)) on.set(v, []); on.get(v).push(k); } };
    for (const e of req) { add(e.i, true); if (two(e, o.sides)) add(e.i, true); }
    const end = o.endNode; if (end !== undefined) for (const v of [start, end]) if (!on.has(v)) on.set(v, []);
    // 1. Alle Teile mit dem Start verbinden
    for (;;) {
      const seen = new Set([start]); for (const v of seen) for (const k of on.get(v) || []) { const e = G.edges[inst[k].i]; seen.add(e.u); seen.add(e.v); }
      if ([...on.keys()].every(v => seen.has(v))) break;
      const r = dijkstra(G, seen, v => on.has(v) && !seen.has(v)); if (r.hit < 0) break;
      for (const i of trace(G, r, r.hit)) add(i, false);
    }
    // 2. Kreuzungen mit ungerader Anzahl Wege möglichst kurz paaren
    const odd = [...on].filter(([v, l]) => (l.length + (end !== undefined && end !== start && (v === start || v === end) ? 1 : 0)) % 2).map(([v]) => v), D = v => { if (!cache.has(v)) cache.set(v, dijkstra(G, [v])); return cache.get(v); };
    const pairs = []; for (let a = 0; a < odd.length; a++) { const d = D(odd[a]).d; for (let b = a + 1; b < odd.length; b++) pairs.push([d[odd[b]], odd[a], odd[b]]); }
    pairs.sort((a, b) => a[0] - b[0]); const used = new Set(), M = [];
    for (const [, a, b] of pairs) if (!used.has(a) && !used.has(b)) { used.add(a); used.add(b); M.push([a, b]); }
    for (let run = 0, better = true; better && run < 30; run++) {
      better = false;
      for (let i = 0; i < M.length; i++) for (let j = i + 1; j < M.length; j++) {
        const [a, b] = M[i], [c, d] = M[j], now = D(a).d[b] + D(c).d[d], x = D(a).d[c] + D(b).d[d], y = D(a).d[d] + D(b).d[c];
        if (Math.min(x, y) < now - .01) { better = true; if (x < y) { M[i] = [a, c]; M[j] = [b, d]; } else { M[i] = [a, d]; M[j] = [b, c]; } }
      }
    }
    for (const [a, b] of M) for (const i of trace(G, D(a), b)) add(i, false);
    // Überflüssige Leerwege: zweimal leer durch eine Straße, die sowieso dran ist
    const dead = new Map(), give = new Set(req.map(e => e.i)), drop = new Set();
    inst.forEach((x, k) => { if (!x.give && give.has(x.i)) { const q = dead.get(x.i); if (q !== undefined) { drop.add(k); drop.add(q); dead.delete(x.i); } else dead.set(x.i, k); } });
    // Straße einmal verteilen und einmal leer zurück: besser hin die eine, zurück die andere Seite
    const both = new Set(); if (o.sides !== 'zig') for (const [i, k] of dead) if (!G.edges[i].one && !two(G.edges[i], o.sides)) { both.add(i); inst[k].give = true; }
    // 3. Rundweg, an Kreuzungen möglichst geradeaus
    const done = new Uint8Array(inst.length), dirOf = (pts, rev, end) => { const p = rev ? pts.slice().reverse() : pts, a = end ? p[p.length - 2] : p[0], b = end ? p[p.length - 1] : p[1]; return Math.atan2(b[0] - a[0], (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180)); };
    for (const k of drop) done[k] = 1;
    const stack = [{ v: start, k: -1, h: null }], out = [];
    while (stack.length) {
      const t = stack[stack.length - 1]; let best = -1, cost = Infinity;
      for (const k of on.get(t.v) || []) if (!done[k]) {
        const e = G.edges[inst[k].i]; let c = 0;
        if (t.h !== null) { c = Math.abs(dirOf(e.pts, e.u !== t.v) - t.h); if (c > Math.PI) c = 2 * Math.PI - c; }
        if (c < cost) { cost = c; best = k; }
      }
      if (best < 0) { stack.pop(); if (t.k >= 0) out.push(t); continue; }
      done[best] = 1; const e = G.edges[inst[best].i], rev = e.u !== t.v;
      stack.push({ v: rev ? e.u : e.v, k: best, rev, h: dirOf(e.pts, rev, true) });
    }
    out.reverse(); if (!o.loop && end === undefined) while (out.length && !inst[out[out.length - 1].k].give) out.pop();
    // 4. Abschnitte mit Straßenseite
    const first = new Map(), legs = []; let giveS = 0, hs = 0, walkS = 0, m = 0, walkM = 0;
    for (const s of out) {
      const x = inst[s.k], e = G.edges[x.i], pts = s.rev ? e.pts.slice().reverse() : e.pts; let side = '', back = false, h = 0;
      if (x.give) { if (two(e, o.sides) || both.has(x.i)) { side = first.has(x.i) && first.get(x.i) === s.rev ? 'l' : 'r'; if (first.has(x.i)) back = true; first.set(x.i, s.rev); giveS += giveTime(e, o.sides, o.v) / 2; } else { side = e.one ? 'e' : 'z'; giveS += giveTime(e, o.sides, o.v); } }
      if (x.give && o.houses) { const c = o.houses(e); h = side === 'z' || side === 'e' ? c[0] + c[1] : (side === 'r') !== s.rev ? c[0] : c[1]; hs += h; }
      if (!x.give) { walkS += e.m / WALK; walkM += e.m; }
      m += e.m; const L = legs[legs.length - 1];
      if (L && L.give === x.give && L.side === side && (L.name === e.name || !x.give) && !!L.air === !!e.air) { L.pts.push(...pts.slice(1)); L.m += e.m; L.h += h; L.ids.add(x.i); if (back && L.ids.size < ++L.n) L.back = true; } else legs.push({ name: e.name, give: x.give, side, m: e.m, pts: pts.slice(), air: !!e.air, h, ids: new Set([x.i]), n: 1 });
    }
    return { legs, m, h: hs, walkM, s: giveS + walkS, streets: [...new Set(req.map(e => e.name))], req: req.map(e => e.i), lines: req.map(e => e.pts) };
  }

  // o: start [lat,lng], need(edge)->bool, sides 'auto'|'zig'|'sep', maxS Sekunden oder 0, loop, v Verteiltempo m/s
  function suggest(ways, o) {
    o = Object.assign({ sides: 'auto', maxS: 0, loop: true, v: GIVE }, o);
    const G = graph(ways), all = G.edges.filter(e => e.name && e.m > 3 && o.need(e)); if (!all.length) return null;
    const nodes = new Set(); for (const e of G.edges) { nodes.add(e.u); nodes.add(e.v); }
    const start = near(G.nodes, nodes, o.start)[0]; const endN = o.end ? near(G.nodes, nodes, o.end)[0] : undefined; connect(G, endN === undefined ? all : all.concat([...G.adj[endN]].slice(0, 1).map(i => G.edges[i])), start); if (endN !== undefined) o.endNode = endN;
    const d = dijkstra(G, [start]).d, cache = new Map(), req = all.sort((a, b) => Math.min(d[a.u], d[a.v]) + a.m / 2 - Math.min(d[b.u], d[b.v]) - b.m / 2);
    const plan = n => solve(G, req.slice(0, n), start, o, cache);
    let r = null, lo = 1, hi = req.length;
    if (o.maxS) { // größte Menge nahe am Start, die in die Zeit passt; vorab grob begrenzen
      let t = 0; hi = 0; while (hi < req.length && (t += giveTime(req[hi], o.sides, o.v)) <= o.maxS) hi++; hi = Math.max(1, hi);
      while (lo <= hi) { const mid = (lo + hi) >> 1, x = plan(mid); if (x.s <= o.maxS) { r = x; r.n = mid; lo = mid + 1; } else hi = mid - 1; }
      if (!r) return { tooShort: true, needS: plan(1).s };
    } else { r = plan(req.length); r.n = req.length; }
    r.left = req.length - r.n; r.far = C.dist(G.nodes[start], o.start); return r;
  }

  // Verteil-Abschnitte in fester Reihenfolge laufen, dazwischen jeweils der kürzeste Weg
  function arrange(G, gives, start, o) {
    o = o || {}; const nodes = new Set(); for (const e of G.edges) { nodes.add(e.u); nodes.add(e.v); }
    const at = p => near(G.nodes, nodes, p)[0], legs = [], flip = { r: 'l', l: 'r' }; let cur = at(start), walkM = 0, m = 0; const first = cur;
    const go = (d, v) => {
      if (v === cur) return; if (!isFinite(d.d[v])) { const x = C.dist(G.nodes[cur], G.nodes[v]); legs.push({ name: '', give: false, side: '', m: x, h: 0, air: true, pts: [G.nodes[cur], G.nodes[v]] }); walkM += x; m += x; cur = v; return; }
      const es = []; for (let w = v; w !== cur && es.length < 1e5;) { const e = G.edges[d.via[w]]; es.push(e); w = e.u === w ? e.v : e.u; } es.reverse();
      for (const e of es) { const r = e.u !== cur, p = r ? e.pts.slice().reverse() : e.pts, L = legs[legs.length - 1]; if (L && !L.give && !L.air && L.name === e.name) { L.pts.push(...p.slice(1)); L.m += e.m; } else legs.push({ name: e.name, give: false, side: '', m: e.m, h: 0, air: false, pts: p.slice() }); walkM += e.m; m += e.m; cur = r ? e.u : e.v; }
    };
    for (const g of gives) { let a = at(g.pts[0]), b = at(g.pts[g.pts.length - 1]), l = Object.assign({}, g); const d = dijkstra(G, [cur]); if (d.d[b] < d.d[a]) { l.pts = g.pts.slice().reverse(); l.side = flip[g.side] || g.side; [a, b] = [b, a]; } go(d, a); legs.push(l); m += l.m; cur = b; }
    if (o.end) go(dijkstra(G, [cur]), at(o.end)); else if (o.loop) go(dijkstra(G, [cur]), first);
    return { legs, m, walkM };
  }

  // Welcher Abschnitt ist dran: weiter, wenn man am Ende ist und wirklich (fast) die ganze Länge gelaufen ist
  function follow(nav, legs, p) {
    if (nav.p) { const s = C.dist(nav.p, p); if (s > 5) { nav.m += s; nav.p = [p[0], p[1]]; } } else nav.p = [p[0], p[1]];
    const L = legs[nav.i]; if (!L) return false;
    if (C.dist(L.pts[L.pts.length - 1], p) < 20 && nav.m >= L.m * .7 - 20) { nav.i++; nav.m = 0; return true; }
    return false;
  }
  // Linie um x Meter nach rechts versetzen, damit man die Straßenseite sieht
  function shift(pts, x) {
    return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], c = Math.cos(p[0] * Math.PI / 180), dx = (b[1] - a[1]) * c, dy = b[0] - a[0], l = Math.hypot(dx, dy) || 1; return [p[0] - dx / l * x / 111195, p[1] + dy / l * x / 111195 / c]; });
  }
  const api = { suggest, arrange, graph, follow, shift, WALK, GIVE };
  if (typeof module !== 'undefined') module.exports = api; else root.Route = api;
})(typeof self !== 'undefined' ? self : this);
