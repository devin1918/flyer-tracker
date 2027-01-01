(function () {
  'use strict';
  const S = window.Stats, R = window.Route, C = window.Core, D = window.Demo, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const iosTab = !native && !D && /iP(hone|ad|od)/.test(navigator.userAgent) && !navigator.standalone;
  const COL = ['#8b95a5', '#22a861', '#3573f0', '#d16be0', '#e0433f'], PART = '#d08700', col = n => COL[Math.min(n, 4)], began = c => c.share >= .3 /* weniger entsteht schon beim Überqueren von Kreuzungen */, scol = s => s.c.times ? col(s.c.times) : began(s.c) ? PART : COL[0];
  const txt = { '#8b95a5': '#a3adbc', '#22a861': '#4fd08a', '#3573f0': '#8ab4ff', '#d16be0': '#e29bee', '#e0433f': '#ff8d86', '#d08700': '#f0ac3c' }, tcol = s => txt[scol(s)]; // hellere Töne für Schrift
  const INK = () => set.light ? '#15171c' : '#f4f7fb', HI = '#35e083';
  const km = m => (m / 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const min = ms => { const s = Math.round(ms / 60000); return s < 60 ? s + ' min' : Math.floor(s / 60) + ' h ' + String(s % 60).padStart(2, '0'); };
  const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return (h ? h + ':' : '') + String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const day = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
  const hm = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const times = n => n ? n + '× verteilt' : 'offen';

  // ---------- Speicher (IndexedDB auf dem Gerät) ----------
  const store = {
    mem: new Map(), db: null,
    async open() {
      if (D) return;
      this.db = await new Promise((ok, no) => { const r = indexedDB.open('flyer-tracker', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    },
    run(mode, f) { return new Promise((ok, no) => { const t = this.db.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); },
    async all() { if (!this.db) return []; const k = await this.run('readonly', s => s.getAllKeys()), v = await this.run('readonly', s => s.getAll()); return k.map((x, i) => [x, v[i]]); },
    set(k, v) { return this.db ? this.run('readwrite', s => s.put(v, k)) : Promise.resolve(); },
    del(k) { return this.db ? this.run('readwrite', s => s.delete(k)) : Promise.resolve(); }
  };
  const save = (k, v) => store.set(k, v).catch(e => { say('Speichern fehlgeschlagen: ' + (e && e.message || e), 9000); throw e; });

  // ---------- Zustand ----------
  let tours = [], plans = [], cells = new Map(), area = [], hide = [], net = [], hmap = new Map(), streets = [];
  let set = { kmh: 3.5, since: 0, tracks: true, view: null, learn: true, light: false };
  let index = new C.Index(), ids = null, liveIx = new C.Index();
  let view = 'dash', openStreet = null, period = 'month', grid = new Map(), openTour = null, openPlan = null, draw = null, filter = 'all', ending = false, armed = null, follow = true;
  let sug = null, sync = null, sv = {}, syncMsg = '', syncOk = false, rem = [], remIx = new C.Index(), fixT = 0;
  let live = null, flt = null, stopSrc = null, liveA = null, lastFix = null, gpsErr = '';

  let hintT; function say(t, ms) { const h = $('hint'); clearTimeout(hintT); h.textContent = t; h.hidden = !t; if (ms) hintT = setTimeout(() => h.hidden = true, ms); }

  // ---------- Karte ----------
  const map = L.map('map', { preferCanvas: true, zoomControl: false, zoomSnap: D ? 0.1 : 1 }).setView([51.16, 10.45], 6);
  map.attributionControl.setPrefix(false);
  const rs = L.canvas({ padding: .3, tolerance: 8 });
  const base = L.layerGroup().addTo(map), cov = L.layerGroup().addTo(map), mark = L.layerGroup().addTo(map), top = L.layerGroup().addTo(map), me = L.layerGroup().addTo(map);
  if (D) {
    L.polygon(D.park, { color: '#24402f', fillColor: '#1d3327', fillOpacity: 1, weight: 1, interactive: false }).addTo(base);
    L.polyline(D.water, { color: '#1f4560', weight: 14, interactive: false }).addTo(base);
    const mid = g => { const i = g.length > 4 ? 2 : 1, a = g[i], b = g[i + (i > 1 ? 1 : -1)]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    for (const h of D.houses) L.polygon(h, { stroke: false, fillColor: '#2a3341', fillOpacity: 1, interactive: false }).addTo(base);
    for (const w of D.ways) { L.polyline(w.g, { color: '#333d4c', weight: 15, interactive: false }).addTo(base); L.marker(mid(w.g), { opacity: 0, interactive: false, keyboard: false }).bindTooltip(w.name, { permanent: true, direction: 'center', className: 'name' }).addTo(base); }
  } else {
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://openfreemap.org">OpenFreeMap</a>' }).on('tileerror', () => { if (!navigator.onLine) say('Kein Internet: Karte fehlt, GPS läuft weiter.', 5000); }).addTo(map);
  }
  map.on('zoomend', () => { if (view === 'plans' && (sug || openPlan)) paint(); else if (view === 'streets' || view === 'map') paint(); else if (live && live.plan) paintTop(); });
  map.on('dragstart', () => { follow = false; });
  map.on('moveend', () => { if ((view === 'streets' || view === 'map') && map.getZoom() >= 16 && !live) paint(); if (!D) { const c = map.getCenter(); set.view = [c.lat, c.lng, map.getZoom()]; store.set('settings', set).catch(() => {}); } });
  map.on('click', e => { if (sug && sug.res && view === 'plans') { tapRoute([e.latlng.lat, e.latlng.lng]); return; } if (draw) { draw.pts.push([e.latlng.lat, e.latlng.lng]); C.setRef(e.latlng.lat); paintTop(); render(); } });
  const line = (pts, o, g) => L.polyline(pts.map(p => [p[0], p[1]]), Object.assign({ renderer: rs, interactive: false, lineCap: 'round' }, o)).addTo(g);

  // gleichfarbige Nachbarstücke zusammen zeichnen
  function drawPieces(pcs, g, weight, tap, part) {
    let cur = null;
    const flush = () => { if (!cur) return; const l = line(cur.pts, { color: cur.c, weight, opacity: cur.n ? .85 : .6, interactive: !!tap }, g); if (tap) l.on('click', e => { if (!draw) { L.DomEvent.stop(e); tap(); } }); };
    for (const p of pcs) {
      const c = !p.n && part ? PART : col(p.n), e = cur && cur.pts[cur.pts.length - 1];
      if (cur && cur.c === c && e[0] === p.p[0] && e[1] === p.p[1]) cur.pts.push(p.q); else { flush(); cur = { c, n: p.n, pts: [p.p, p.q] }; }
    }
    flush();
  }
  function trackPieces(t, a) { // gespeicherte Spur, nach Anzahl der Touren eingefärbt
    for (const r of a.runs) {
      const p = t.pts.slice(r.a, r.b + 1);
      if (!r.give) { line(p, { color: '#a3adbc', weight: 2.5, dashArray: '2 7' }, cov); continue; }
      let cur = [], n0 = -1;
      for (let i = 0; i < p.length; i += 8) {
        const q = C.xy(p[i]); let n = 0; for (const id of index.at(q[0], q[1]).give) if (!ids || ids.has(id)) n++;
        const part = p.slice(i, i + 9);
        if (n === n0) cur.push(...part); else { if (cur.length) line(cur, { color: col(n0), weight: 3 }, cov); cur = part; n0 = n; }
      }
      if (cur.length) line(cur, { color: col(n0), weight: 3 }, cov);
    }
  }
  const planIds = p => new Set([...tours.filter(t => t.start >= p.since).map(t => t.id), ...(live && live.start >= p.since ? ['live'] : []), ...rem.filter(r => r.head.start >= p.since).map(r => r.dev)]);
  function recount() {
    const from = set.since ? now() - set.since * 864e5 : 0;
    ids = set.since ? new Set([...tours.filter(t => t.start >= from).map(t => t.id), 'live', ...rem.map(r => r.dev)]) : null;
    for (const s of streets) s.c = C.cover(s.pcs, [index, liveIx, remIx], ids);
    for (const p of plans) { p.pcs = p.pcs || (p.lines || [p.pts]).flatMap(C.pieces); p.c = C.cover(p.pcs, [index, liveIx, remIx], planIds(p), 24); }
  }
  function paint() {
    cov.clearLayers();
    if (openTour) { const t = tours.find(t => t.id === openTour); if (t) { const a = an(t); for (const r of a.runs) line(t.pts.slice(r.a, r.b + 1), r.give ? { color: COL[1], weight: 5 } : { color: '#a3adbc', weight: 3, dashArray: '2 7' }, cov); return paintTop(); } }
    if (view === 'plans' && (plans.length || sug)) { if (sug) { if (sug.res) { for (const s of streets) drawPieces(s.pcs, cov, 6, null, began(s.c)); drawRoute(sug.res.legs, cov); const q = sug.start; L.circleMarker(q, { renderer: rs, radius: 9, color: INK(), weight: 4, fillColor: HI, fillOpacity: 1, interactive: false }).addTo(cov); if (sug.end) L.circleMarker(sug.end, { renderer: rs, radius: 9, color: '#fff', weight: 4, fillColor: COL[4], fillOpacity: 1, interactive: false }).addTo(cov); } } else for (const p of plans) if (!openPlan || p.id === openPlan) { drawPieces(p.pcs, cov, 8); if (p.legs && p.id === openPlan) drawRoute(p.legs, cov); } }
    else { for (const s of streets) drawPieces(s.pcs, cov, 8, () => focusStreet(s), began(s.c)); for (const p of plans) line(p.pts, { color: INK(), weight: 2, opacity: .75 }, cov); }
    if (set.tracks && view !== 'plans') for (const t of tours) if (!ids || ids.has(t.id)) trackPieces(t, an(t));
    if (view === 'streets' || view === 'map') drawHouses();
    paintTop();
  }
  function drawHouses() { // Häuser als Punkte in der Farbe ihres Straßenstücks, Hausnummern erst ganz nah
    if (map.getZoom() < 16) return; const b = map.getBounds().pad(.1), nr = map.getZoom() >= 18; let n = 0;
    for (const s of streets) for (const p of s.pcs) for (const h of p.hs || []) if (b.contains([h[0], h[1]]) && n++ < 900) { const m = L.circleMarker([h[0], h[1]], { renderer: rs, radius: nr ? 9 : 4, stroke: true, color: '#0f1319', weight: 1, fillColor: p.n ? col(p.n) : COL[0], fillOpacity: 1, interactive: false }).addTo(cov); if (nr && n < 250) m.bindTooltip(h[2], { permanent: true, direction: 'center', className: 'hnr' }); }
  }
  // Routenvorschlag: durchgezogen = verteilen (auf der passenden Straßenseite), gepunktet = Leerweg, Zahlen = Reihenfolge
  function drawRoute(legs, g, from) {
    let n = 0; const used = []; // Nummern nur dort, wo Platz ist; mehr beim Hineinzoomen
    legs.forEach((l, i) => {
      const pts = l.side === 'r' ? R.shift(l.pts, 5) : l.side === 'l' ? R.shift(l.pts, -5) : l.pts; if (l.give) n++; if (i < (from || 0)) return;
      line(pts, l.give ? { color: INK(), weight: 3 } : { color: INK(), weight: 3, dashArray: '1 8', opacity: .7 }, g);
      const k = Math.max(1, Math.floor(pts.length / 2)), a = pts[k - 1], b = pts[k], w = Math.atan2(-(b[0] - a[0]), (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180)) * 180 / Math.PI;
      const at = map.latLngToContainerPoint([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); if (used.some(q => Math.abs(q.x - at.x) < 36 && Math.abs(q.y - at.y) < 24)) return; used.push(at);
      L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'step', iconSize: [30, 18], html: (l.give ? n : '') + '<i style="transform:rotate(' + Math.round(w) + 'deg)"></i>' }) }).addTo(g);
    });
  }
  function paintTop() {
    top.clearLayers();
    for (const r of rem) { for (const q of r.runs) line(r.pts.slice(q.a, q.b + 1), { color: '#5b9bff', weight: q.give ? 5 : 3, dashArray: q.give ? null : '1 7' }, top); const p = r.pts[r.pts.length - 1]; if (p) L.circleMarker([p[0], p[1]], { renderer: rs, radius: 10, color: '#fff', weight: 3, fillColor: '#5b9bff', fillOpacity: 1, interactive: false }).addTo(top); }
    const np = live && plans.find(p => p.id === live.plan); if (np && np.legs && view === 'track') { const l = np.legs[live.nav.i]; if (l) line(l.pts, { color: HI, weight: 16, opacity: .75 }, top); drawRoute(np.legs, top, live.nav.i); }
    if (live && liveA) for (const r of liveA.runs) line(live.pts.slice(r.a, r.b + 1), r.give ? { color: INK(), weight: 4 } : { color: INK(), weight: 3, dashArray: '1 7' }, top);
    if (draw) { if (draw.area && draw.pts.length > 2) L.polygon(draw.pts, { renderer: rs, color: HI, weight: 2, fillOpacity: .15, interactive: false }).addTo(top); if (draw.pts.length > 1) line(draw.pts, { color: INK(), weight: 5 }, top); for (const p of draw.pts) L.circleMarker(p, { renderer: rs, radius: 6, color: INK(), weight: 2, fillColor: HI, fillOpacity: 1, interactive: false }).addTo(top); }
  }
  function paintMe() {
    me.clearLayers(); if (!lastFix) return;
    L.circle(lastFix.p, { renderer: rs, radius: lastFix.acc, stroke: false, fillColor: '#1f5fd6', fillOpacity: .13, interactive: false }).addTo(me);
    L.circleMarker(lastFix.p, { renderer: rs, radius: 9, color: '#fff', weight: 3, fillColor: HI, fillOpacity: 1, interactive: false }).addTo(me);
    if (follow && live) map.panTo(lastFix.p, { animate: !D });
  }
  const an = t => t._a || (t._v = null, t._a = C.analyse(t, set.kmh)), real = () => tours.filter(t => !t.mark);
  // Gesamtzeit = Bewegung + Pause; lange stehen (über 90 s) zählt als Pause
  const timing = t => { const all = t.end - t.start, move = Math.max(0, t.dur - an(t).standMs); return { all, move, pause: Math.max(0, all - move), v: move ? an(t).m / move * 3600 : 0 }; };
  const G0 = 30, gk = (x, y) => Math.floor(x / G0) + ',' + Math.floor(y / G0);
  function streetAt(q, reach) { let b = null, m = reach || 25; const cx = Math.floor(q[0] / G0), cy = Math.floor(q[1] / G0); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const [s, p] of grid.get((cx + i) + ',' + (cy + j)) || []) { const d = Math.hypot(p.x - q[0], p.y - q[1]); if (d < m) { m = d; b = s; } } return b; }
  // Wie lange war die Tour in welcher Straße, verteilend und nur laufend
  function visits(t) {
    if (t._v) return t._v; const m = new Map(), a = an(t);
    for (const r of a.runs) for (let i = r.a + 1; i <= r.b; i++) { const s = streetAt(C.xy(t.pts[i])); if (!s) continue; let o = m.get(s); if (!o) m.set(s, o = { give: 0, walk: 0, p: [] }); o[r.give ? 'give' : 'walk'] += Math.min(9e4, t.pts[i][2] - t.pts[i - 1][2]); if (r.give) { const q = t.pts[i].slice(0, 5), l = o.p[o.p.length - 1]; if (!l || o.li !== i - 1) q[4] = 1; o.li = i; o.p.push(q); } }
    for (const o of m.values()) { o.m = C.length(o.p); delete o.p; } return t._v = m;
  }
  // Alle Male, die eine Straße dran war, älteste zuerst
  function past(s) {
    return tours.filter(t => t.mark ? s.c.seen.has(t.id) : s.c.seen.has(t.id)).sort((a, b) => a.start - b.start).map(t => { const v = t.mark ? null : visits(t).get(s), c = C.cover(s.pcs.map(p => Object.assign({}, p)), [index], new Set([t.id])); return { t, ms: v ? v.give : 0, m: v ? v.m : 0, walk: v ? v.walk : 0, share: c.share }; }).filter(x => x.share >= .1 || x.t.mark);
  }
  function rebuild() { index = new C.Index(); for (const t of tours) { if (t.mark) index.mark(t.id, t.mark.g.flatMap(C.pieces)); else if (t.pts.length) index.add(t.id, t.pts, an(t).runs); } recount(); paint(); }
  const pk = p => p.x.toFixed(1) + ',' + p.y.toFixed(1);
  function regroup() { const all = [...cells.values()]; net = C.weld(all.flatMap(c => c.w)); const gs = C.groupStreets(net.filter(w => w.name)), inside = p => D || area.some(b => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && (!b[4] || C.inPoly(p, b[4])));
    C.assign(gs, all.flatMap(c => c.h).map((h, i) => [i, ...h])); const onPlan = new Set(); if (plans.length && net.length) { const G = R.graph(net); for (const p of plans) for (const i of pick(G, planLines(p), !p.legs)) for (const q of C.pieces(G.edges[i].pts)) onPlan.add(pk(q)); }
    const gone = s => hide.some(h => h[0] === s.name && s.pcs.some(p => C.dist(p.p, h[1]) < 60));
    streets = gs.filter(s => { s.plan = s.pcs.some(p => onPlan.has(pk(p))); return s.plan || s.pcs.some(p => inside(p.p)) && !gone(s); }); for (const s of streets) s.c = C.cover(s.pcs, [], null); openStreet = null; grid = new Map(); for (const s of streets) for (const p of s.pcs) { const k = gk(p.x, p.y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([s, p]); } for (const t of tours) t._v = null; hmap = new Map(); for (const s of gs) for (const p of s.pcs) if (p.hr || p.hl) hmap.set(pk(p), [p.hr, p.hl, p.u]); }
  const sideHouses = pts => C.pieces(pts).reduce((a, p) => { const h = hmap.get(pk(p)); return h ? [a[0] + h[0], a[1] + h[1], a[2] + h[2]] : a; }, [0, 0, 0]);
  const boxes = lines => lines.reduce((s, l) => s + sideHouses(l)[2], 0), fly = n => 'ca. ' + Math.round(n).toLocaleString('de-DE') + (Math.round(n) === 1 ? ' Briefkasten' : ' Briefkästen');
  const ca = n => 'ca. ' + Math.round(n).toLocaleString('de-DE') + (Math.round(n) === 1 ? ' Haus' : ' Häuser');
  const openH = () => streets.reduce((s, x) => s + x.h - x.c.hd, 0);
  const clean = t => { const o = Object.assign({}, t); delete o._a; delete o._v; delete o.pcs; delete o.c; return o; };
  function fit(pts) { if (pts.length) map.fitBounds(L.latLngBounds(pts.map(p => [p[0], p[1]])), { padding: [40, 40], maxZoom: 18 }); }
  function halo(lines) { mark.clearLayers(); for (const l of lines) line(l, { color: HI, weight: 20, opacity: .8 }, mark); if (lines.length) mark.eachLayer(l => l.bringToBack()); }
  function focusStreet(s) { halo(s.ways.map(w => w.g)); view = 'streets'; openTour = null; openStreet = s; follow = false; fit(s.pcs.flatMap(p => [p.p, p.q])); render(); }

  // ---------- GPS-Quelle ----------
  let simT = 0; const now = () => D && live && live.pts.length ? simT : Date.now();
  async function source(onPos, onErr) {
    if (D) {
      const g = D.walk(D.live, Date.now()); simT = Date.now();
      const iv = setInterval(() => { for (let i = 0; i < 3; i++) { const n = g.next(); if (n.done) { clearInterval(iv); say('Simulation am Ende. Tippe auf „Runde beenden“, um die Tour zu speichern.'); return; } simT = n.value.t; if (live.paused) continue; onPos(n.value); } }, 80);
      return () => clearInterval(iv);
    }
    if (native) {
      const BG = window.Capacitor.registerPlugin('BackgroundGeolocation');
      const id = await BG.addWatcher({ backgroundTitle: 'Tour läuft', backgroundMessage: 'Dein Weg wird aufgezeichnet.', requestPermissions: true, stale: false, distanceFilter: 0 }, (l, e) => {
        if (e) { onErr(e.code === 'NOT_AUTHORIZED' ? 'denied' : e.message); return; }
        if (l) onPos({ lat: l.latitude, lng: l.longitude, t: l.time || Date.now(), acc: l.accuracy, alt: l.altitude, v: l.speed });
      });
      return () => BG.removeWatcher({ id });
    }
    if (!navigator.geolocation) { onErr('Dieses Gerät hat kein GPS.'); return () => {}; }
    const id = navigator.geolocation.watchPosition(p => onPos({ lat: p.coords.latitude, lng: p.coords.longitude, t: p.timestamp, acc: p.coords.accuracy, alt: p.coords.altitude, v: p.coords.speed }), e => onErr(e.code === 1 ? 'denied' : e.code === 3 ? 'Warte auf GPS-Signal' : 'Kein GPS-Signal'), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
  }
  let lock = null;
  async function wake() { if (live && !native && navigator.wakeLock && document.visibilityState === 'visible') try { lock = await navigator.wakeLock.request('screen'); } catch (e) { say('Der Bildschirm kann ausgehen. Stell in den Einstellungen die automatische Sperre aus.', 8000); } }
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', async () => {
    if (!live) return;
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); saveLive(); return; }
    const s = Math.round((Date.now() - hiddenAt) / 1000); await wake(); // im Browser steht das GPS, solange die Seite nicht sichtbar ist
    if (!native && !D && live && !live.paused && hiddenAt && s > 20) say('Die App war ' + (s < 90 ? s + ' Sekunden' : Math.round(s / 60) + ' Minuten') + ' nicht sichtbar. Der Weg in dieser Zeit fehlt.', 12000);
  });
  // Hosentaschen-Modus: schwarz und gegen Berührungen gesperrt, entsperren durch 1,5 s Halten
  let holdT; const pocket = $('pocket'), unhold = () => { clearTimeout(holdT); $('unlock').classList.remove('on'); };
  $('unlock').addEventListener('pointerdown', () => { $('unlock').classList.add('on'); holdT = setTimeout(() => { unhold(); pocket.hidden = true; }, 1500); });
  for (const e of ['pointerup', 'pointercancel', 'pointerleave']) $('unlock').addEventListener(e, unhold);
  for (const e of ['touchmove', 'contextmenu']) pocket.addEventListener(e, x => x.preventDefault(), { passive: false });

  // ---------- Aufzeichnung ----------
  const saveLive = () => live ? save('live', clean(live)).catch(() => {}) : null;
  function onPos(g) {
    if (!live || live.paused) return;
    gpsErr = ''; C.setRef(g.lat); lastFix = { p: [g.lat, g.lng], acc: g.acc, v: g.v };
    const p = flt.add(g.lat, g.lng, g.t, g.acc); if (p && typeof g.alt === 'number') { p[5] = Math.round(g.alt); if (typeof g.v === 'number') p[6] = Math.round(g.v * 10) / 10; }
    if (p) { if (!live.pts.length) map.setView([p[0], p[1]], D ? map.getZoom() : 18); live.pts.push(p); lastFix.p = [p[0], p[1]]; const np = plans.find(x => x.id === live.plan); if (np && np.legs && R.follow(live.nav, np.legs, p)) paintTop(); if (live.mode !== 'auto') { const f = live.fixes[live.fixes.length - 1]; if (f && f.open) f[1] = p[2]; } }
  }
  function onErr(m) { gpsErr = m === 'denied' ? 'Standort ist nicht erlaubt. Erlaube ihn in den Einstellungen deines Handys für diese App.' : m; render(); }
  async function begin(resume, plan) {
    openTour = null; view = 'track'; follow = true; ending = false; lastA = lastS = 0;
    if (!resume) live = { id: 'live', start: Date.now(), paused: false, pausedMs: 0, mode: 'auto', fixes: [], pts: [], plan: plan || null, nav: { i: 0, m: 0, p: null } };
    flt = new C.Filter(live.pts[live.pts.length - 1]); liveA = C.analyse(live, set.kmh); render(); await saveLive(); wake();
    try { stopSrc = await source(onPos, onErr); } catch (e) { onErr('GPS konnte nicht starten: ' + (e.message || e)); }
  }
  let lastA = 0, lastS = 0, lastL = 0;
  setInterval(() => { if (sync && !live && rem.length && (view === 'dash' || view === 'track')) render(); }, 20000);
  setInterval(() => {
    if (!live) return;
    const t = Date.now();
    if (t - lastA > (D ? 700 : 3000)) {
      lastA = t; liveA = C.analyse(live, set.kmh); liveIx = new C.Index(); if (live.pts.length) liveIx.add('live', live.pts, liveA.runs);
      recount(); if (!ending) { if (document.visibilityState === 'visible') paint(); }
    }
    if (t - lastS > 5000) { lastS = t; saveLive(); }
    if (sync && !D && t - lastL > 3000 && liveA) { lastL = t; sync.sendLive(live.pts, { start: live.start, t, m: liveA.m, ms: elapsed(), giveMs: liveA.giveMs, paused: live.paused, fixes: live.fixes.map(f => [f[0], f[1], f[2]]), kmh: set.kmh, plan: live.plan || null }); }
    paintMe(); if (view === 'track' && !ending) tick();
  }, 250);
  const elapsed = () => live.paused ? live.pauseAt - live.start - live.pausedMs : now() - live.start - live.pausedMs;
  function pause() {
    if (live.paused) { live.pausedMs += now() - live.pauseAt; live.paused = false; flt.pause(); } else { live.pauseAt = now(); live.paused = true; }
    saveLive(); render();
  }
  function mode(m) {
    const t = live.pts.length ? live.pts[live.pts.length - 1][2] : now(), f = live.fixes[live.fixes.length - 1];
    if (f && f.open) { f[1] = t; f.open = false; }
    live.mode = m; if (m !== 'auto') { const n = [t, t, m === 'give' ? 1 : 0]; n.open = true; live.fixes.push(n); } render();
  }
  function here(give) { if (!lastFix) return 0; const q = C.xy(lastFix.p); let n = 0; for (const id of index.at(q[0], q[1]).give) if (!ids || ids.has(id)) n++; if (!give && liveIx.at(q[0], q[1]).give.size) n++; return n; }
  function tick() {
    if (!$('t-time')) return;
    const mv = Math.max(0, elapsed() - liveA.standMs), all = (live.paused ? now() : live.start + elapsed() + live.pausedMs) - live.start;
    $('t-time').textContent = clock(all); $('t-km').textContent = km(liveA.m); $('t-give').textContent = min(liveA.giveMs); $('t-move').textContent = min(mv); $('t-pause').textContent = min(Math.max(0, all - mv)); $('t-v').textContent = (mv > 3e4 ? liveA.m / mv * 3600 : 0).toFixed(1).replace('.', ',');
    const ls = streets.filter(s => s.c.seen.has('live')); $('t-str').textContent = ls.length; $('t-h').textContent = Math.round(ls.reduce((n, s) => n + s.pcs.reduce((x, p) => x + (liveIx.at(p.x, p.y, p.dir).give.size ? (p.hr || 0) + (p.hl || 0) : 0), 0), 0)); tickStreet();
    tickNav();
    const give = live.mode === 'auto' ? (liveA.runs.length ? liveA.runs[liveA.runs.length - 1].give : false) : live.mode === 'give', n = here(give);
    $('state').className = 'state' + (give && !live.paused ? '' : ' walk');
    $('st1').textContent = gpsErr || (live.paused ? 'Pausiert' : !live.pts.length ? (lastFix && lastFix.acc > 35 ? 'GPS noch zu ungenau (' + Math.round(lastFix.acc) + ' m)' : 'Warte auf GPS-Signal') : give ? 'Du verteilst' : 'Du läufst nur, zählt nicht');
    $('pk1').textContent = $('st1').textContent; $('pk2').textContent = km(liveA.m) + ' km · ' + clock(elapsed());
    $('st2').textContent = gpsErr || !live.pts.length ? '' : (n ? n + '× verteilt · ' : '') + (lastFix ? 'GPS ' + quality(lastFix.acc) + ', ±' + Math.round(lastFix.acc) + ' m' : 'GPS wird gesucht');
  }
  // Wo bin ich, und was weiß die App schon über diese Straße?
  let curS = null, curT = '';
  function tickStreet() {
    const e = $('t-at'); if (!e) return; const s = lastFix ? streetAt(C.xy(lastFix.p), 30) : null;
    if (s !== curS || !curT) { curS = s; if (!s) curT = '<b>' + (streets.length ? 'Keine deiner Straßen' : 'Keine Straßen geladen') + '</b>'; else { const h = past(s).filter(x => x.t.start < live.start), l = h[h.length - 1]; curT = '<b>' + esc(s.name) + '</b><span>' + (l ? (h.length === 1 ? 'Bisher 1-mal' : 'Bisher ' + h.length + '-mal') + ' dran, zuletzt ' + day(l.t.start) + (l.ms > 3e4 ? ' in ' + min(l.ms) : '') : 'Hier noch nie verteilt') + '</span>'; } }
    if (e.dataset.k !== curT) { e.dataset.k = curT; e.innerHTML = curT; }
  }
  const quality = a => a <= 8 ? 'sehr gut' : a <= 15 ? 'gut' : a <= 30 ? 'mittel' : 'schwach';
  const houseLine = st => { const n = st.reduce((s, x) => s + x.hd, 0); return n >= 1 ? '<p><b>' + ca(n) + '</b> in den Straßen, die du verteilt hast</p>' : ''; };
  const SIDE = { z: 'beide Seiten im Zickzack', r: 'rechte Seite', l: 'linke Seite', e: 'eine Seite' };
  const legText = l => l.give ? esc(l.name) + ', ' + (l.back ? 'hin die eine Seite, zurück die andere' : SIDE[l.side]) : l.air ? 'Zur nächsten Straße, hier fehlt der Weg in der Karte' : l.name ? 'Ohne Verteilen über ' + esc(l.name) : 'Ohne Verteilen weiter';
  function tickNav() {
    const np = plans.find(p => p.id === live.plan), b = $('nav1'); if (!b || !np || !np.legs) return; const l = np.legs[live.nav.i], n = np.legs[live.nav.i + 1];
    b.innerHTML = l ? '<b>' + legText(l) + '</b><span>noch ' + Math.max(0, Math.round((l.m - live.nav.m) / 10) * 10) + ' m' + (n ? ', danach ' + legText(n) : ', dann fertig') + '</span>' : '<b>Route geschafft</b>';
  }
  function streetsOf(t) { // welche Straßen wurden in dieser Tour verteilt
    const ix = new C.Index(); ix.add('x', t.pts, C.analyse(t, set.kmh).runs);
    return streets.map(s => { const c = C.cover(s.pcs.map(p => Object.assign({}, p)), [ix]); return { name: s.name, sh: c.share, hd: c.hd }; }).filter(s => s.sh > 0).sort((a, b) => b.sh - a.sh);
  }
  // Aus Korrekturen lernen und die Grenze selbst nachstellen
  function learn() { if (!set.learn) return; const l = C.learn(real()); if (!l || Math.abs(l.kmh - set.kmh) < .2) return; set.kmh = l.kmh; tours.forEach(t => t._a = null); save('settings', set).catch(() => {}); say('Aus deinen Korrekturen gelernt: Verteilen gilt jetzt bis ' + l.kmh.toLocaleString('de-DE') + ' km/h', 6000); }
  async function finish(name) {
    const t = { id: 't' + Date.now(), name: name || 'Tour', start: live.start, end: live.start + elapsed() + live.pausedMs, dur: elapsed(), fixes: live.fixes.map(f => [f[0], f[1], f[2]]), pts: live.pts };
    try { await save('tour:' + t.id, t); } catch (e) { return; } // Aufzeichnung bleibt erhalten, wenn das Speichern scheitert
    tours.push(t); touch('tour:' + t.id); await endLive(); openTour = t.id; view = 'tours'; say('Tour gespeichert', 3000); learn(); rebuild(); fit(t.pts); render();
  }
  async function endLive() { if (stopSrc) try { await stopSrc(); } catch (e) { /* schon beendet */ } stopSrc = null; if (lock) lock.release().catch(() => {}); lock = null; if (sync && live) sync.endLive(); live = null; liveA = null; lastFix = null; ending = false; liveIx = new C.Index(); me.clearLayers(); await store.del('live').catch(() => {}); }

  // ---------- Straßen von OpenStreetMap ----------
  let big = 0; // Zeitpunkt der Rückfrage bei sehr vielen Straßen
  async function loadStreets(poly) {
    if (!Array.isArray(poly)) poly = null;
    if (!poly && map.getZoom() < 14) { say('Zoom näher heran, damit nur dein Gebiet geladen wird.', 5000); return; }
    const b = poly ? L.latLngBounds(poly) : map.getBounds(); if (poly && b.getNorthWest().distanceTo(b.getSouthEast()) > 15000) { say('Das Gebiet ist zu groß. Teil es in kleinere auf.', 6000); return; } say('Straßen werden geladen …'); $('load').disabled = true;
    try {
      const got = await window.Tiles.load(b.getSouth(), b.getWest(), b.getNorth(), b.getEast()), before = streets.length;
      C.setRef(b.getCenter().lat); const n = new Set(got.flatMap(c => c.w).filter(w => w.name && w.g.some(p => b.contains(p))).map(w => w.name)).size;
      if (!poly && n > 60 && Date.now() - big > 12000) { big = Date.now(); $('load').textContent = 'Ja, alle ' + n + ' laden'; say('Hier sind ' + n + ' Straßen. Zoom näher heran für weniger, oder tippe nochmal, um alle zu laden.', 12000); setTimeout(() => { $('load').textContent = 'Straßen laden'; }, 12000); $('load').disabled = false; return; }
      big = 0; $('load').textContent = 'Straßen laden'; hide = hide.filter(h => !b.contains(h[1])); await save('hide', hide); touch('hide');
      for (const c of got) { C.setRef(b.getCenter().lat); cells.set(c.k, c); await save('cell:' + c.k, c); touch('cell:' + c.k); }
      area = area.filter(x => poly || !(x[0] >= b.getSouth() && x[1] >= b.getWest() && x[2] <= b.getNorth() && x[3] <= b.getEast())).concat([[b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(x => +x.toFixed(6)).concat(poly ? [poly] : [])]);
      await save('area', area); touch('area'); regroup(); recount(); paint(); view = 'streets'; openStreet = null; render(); if (poly) fit(poly);
      say(streets.length > before ? streets.length + ' Straßen in deiner Liste, ' + ca(streets.reduce((s, x) => s + x.h, 0)) : streets.length ? 'Dein Gebiet ist auf dem neuesten Stand.' : 'Hier wurden keine Straßen gefunden.', 5000);
    } catch (e) { say('Straßen konnten nicht geladen werden: ' + (navigator.onLine ? e.message : 'kein Internet'), 9000); }
    $('load').disabled = false;
  }

  // ---------- Straßensuche ----------
  let found = []; const res = $('res'), closeSearch = () => { res.hidden = true; $('q').blur(); };
  function suggest() { // geladene Straßen sofort beim Tippen
    const q = $('q').value.trim(), hits = C.find(streets, q.replace(/\s+\d+\s*[a-z]?$/i, '')).slice(0, 6); found = [];
    if (!q) { res.hidden = true; mark.clearLayers(); return; }
    res.innerHTML = '<ul>' + hits.map(s => '<li><button type="button" class="item" data-s="' + s.id + '"><b>' + esc(s.name) + '</b><span class="n" style="color:' + tcol(s) + '">' + (s.c.times ? times(s.c.times) : began(s.c) ? Math.round(s.c.share * 100) + ' %' : 'offen') + '</span><span>' + (s.h ? ca(s.h) + ', ' + Math.round(s.h - s.c.hd) + ' offen' : '') + '</span></button></li>').join('') + '</ul>' + (D ? (hits.length ? '' : '<p>Keine Straße mit diesem Namen. Die Online-Suche geht nur in der App.</p>') : '<button type="button" class="item" data-online="1"><b>Online nach „' + esc(q) + '“ suchen</b></button>');
    res.hidden = false; res.scrollTop = 0;
  }
  async function searchOnline() {
    const q = $('q').value.trim(); if (!q) return;
    res.hidden = false; res.innerHTML = '<p>Suche …</p>';
    try {
      const b = map.getBounds(), u = new URLSearchParams({ q: q, format: 'jsonv2', limit: '6', 'accept-language': 'de', addressdetails: '1' });
      if (map.getZoom() > 9) u.set('viewbox', [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].map(x => x.toFixed(4)).join(',')); // Treffer in der Nähe zuerst
      const r = await fetch('https://nominatim.openstreetmap.org/search?' + u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('Fehler ' + r.status);
      const list = await r.json(); if ($('q').value.trim() !== q) return;
      const seen = new Set(); found = [];
      for (const x of list) { const a = x.address || {}, ort = [a.postcode, a.city || a.town || a.village || a.municipality].filter(Boolean).join(' '), name = x.name || a.road || x.display_name.split(',')[0], sub = [a.suburb || a.city_district, ort].filter(Boolean).join(', ') || x.display_name; if (!seen.has(name + sub)) { seen.add(name + sub); found.push({ name, sub, bb: x.boundingbox.map(Number), road: x.category === 'highway' }); } }
      res.innerHTML = found.length ? '<ul>' + found.map((f, i) => '<li><button type="button" class="item" data-f="' + i + '"><b>' + esc(f.name) + '</b><span></span><span>' + esc(f.sub) + '</span></button></li>').join('') + '</ul><p class="mute">Suche: © OpenStreetMap</p>' : '<p>Nichts gefunden. Versuch es mit dem Ort dazu, zum Beispiel „Gartenstraße Leipzig“.</p>';
    } catch (e) { res.innerHTML = '<p>' + (navigator.onLine ? 'Die Suche antwortet gerade nicht. Versuch es gleich nochmal.' : 'Kein Internet: Es werden nur geladene Straßen gefunden.') + '</p>'; }
  }
  $('q').addEventListener('input', suggest); $('q').addEventListener('focus', suggest);
  $('q').addEventListener('keydown', e => { if (e.key === 'Escape') closeSearch(); });
  $('sf').addEventListener('submit', e => { e.preventDefault(); const h = C.find(streets, $('q').value.replace(/\s+\d+\s*[a-z]?$/i, '')); if (D || h.length === 1) { if (h.length) { closeSearch(); focusStreet(h[0]); } } else searchOnline(); });
  res.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.online) { searchOnline(); return; }
    closeSearch();
    if (b.dataset.s) { focusStreet(streets.find(s => s.id == b.dataset.s)); return; }
    const f = found[b.dataset.f]; follow = false; mark.clearLayers();
    const mine = C.find(streets, f.name).find(s => s.pcs.some(p => p.p[0] >= f.bb[0] - .002 && p.p[0] <= f.bb[1] + .002 && p.p[1] >= f.bb[2] - .003 && p.p[1] <= f.bb[3] + .003)); if (mine) { focusStreet(mine); return; }
    map.fitBounds([[f.bb[0], f.bb[2]], [f.bb[1], f.bb[3]]], { padding: [40, 40], maxZoom: 17 });
    say(f.road ? f.name + ': Tippe auf „Straßen laden“, um sie in deine Liste zu holen.' : f.name, 7000);
  });
  map.on('click dragstart', () => { if (!res.hidden) closeSearch(); });

  // ---------- Beste Route ----------
  function pace() { // dein eigenes Verteiltempo aus den gespeicherten Touren
    let m = 0, ms = 0; for (const t of tours) for (const r of an(t).runs) if (r.give) { m += C.length(t.pts.slice(r.a, r.b + 1)); ms += t.pts[r.b][2] - t.pts[r.a][2]; }
    return ms > 12e5 ? Math.min(1.1, Math.max(.25, m / ms * 1000)) : R.GIVE;
  }
  async function calc() {
    if (!streets.length) { say('Lade zuerst die Straßen für dein Gebiet.', 5000); return; }
    const my = sug, all = my.src === '*', src = plans.find(p => p.id === my.src), b = all ? L.latLngBounds(streets.flatMap(s => s.pcs.map(p => p.p))) : src ? L.latLngBounds(src.pts) : map.getBounds(); let c = b.getCenter(), start = src ? src.pts[0] : [c.lat, c.lng], note = '';
    if (!D && my.from === 'me') {
      say('Suche deinen Standort …');
      const p = lastFix && live ? lastFix.p : await new Promise(ok => { let stop = null, done = false; const end = x => { if (done) return; done = true; clearTimeout(t); if (stop) stop(); ok(x); }, t = setTimeout(() => end(null), 12000); source(g => end([g.lat, g.lng]), () => end(null)).then(s => { stop = s; if (done) s(); }).catch(() => end(null)); });
      if (p && b.pad(1).contains(p)) start = p; else note = p ? 'Du bist weit weg vom Gebiet. Start ist ' + (src ? 'der Anfang deiner Route.' : 'die Kartenmitte.') : 'Kein Standort. Start ist ' + (src ? 'der Anfang deiner Route.' : 'die Kartenmitte.');
    }
    if (sug !== my) return; say(note, 5000);
    const none = new Set(); if (my.skip) for (const s of streets) if (s.none) for (const p of s.pcs) none.add(pk(p));
    const mine = new Set(streets.flatMap(s => s.pcs.map(pk)));
    my.start = start; my.G = R.graph(net); my.old = []; const own = src && pick(my.G, planLines(src), !src.legs);
    my.sel = new Set(my.G.edges.filter(e => { if (!e.name) return false; const m = e.pts[e.pts.length >> 1], p = C.pieces(e.pts); return (all ? true : own ? own.has(e.i) : b.contains(m) || b.contains(e.pts[0]) && b.contains(e.pts[e.pts.length - 1])) && p.length > 0 && mine.has(pk(p[0])) && !none.has(pk(p[0])) && C.cover(p, [index, liveIx, remIx], ids).share < .7; }).map(e => e.i));
    if (!my.sel.size) { say(src ? 'Auf dieser Route ist nichts mehr offen.' : 'Auf diesem Kartenausschnitt ist nichts mehr offen.', 6000); return; }
    const r = solveSug(my.h * 3600); if (!r) return;
    if (r.tooShort) { say('In dieser Zeit schaffst du nicht einmal die nächste Straße. Wähl mehr Zeit.', 6000); return; }
    my.sel = new Set(r.req); follow = false; show(r); fit(r.legs.flatMap(l => l.pts));
  }
  const solveSug = maxS => R.suggest(net, { start: sug.start, end: sug.end, need: e => sug.sel.has(e.i), houses: e => sideHouses(e.pts), sides: sug.sides, maxS: maxS || 0, loop: sug.loop, v: pace() });
  const show = r => { // dazu der Vergleich: dieselben Straßen einfach nach Liste
    sug.res = r; if (r.legs.length) { const g = r.legs.filter(l => l.give).sort((a, b) => a.name.localeCompare(b.name, 'de')); r.naive = g.length < 250 ? R.arrange(R.graph(net), g, sug.start, { loop: sug.loop, end: sug.end }).m : 0; } if (!sug.base && sug.id) sug.base = { n: r.streets.length, m: r.m, s: r.s, h: r.h }; paint(); render(); };
  function resolve() { const left = sug.res && sug.res.left; const r = solveSug(0) || { legs: [], m: 0, h: 0, s: 0, walkM: 0, streets: [], lines: [], req: [] }; r.left = left; show(r); } // nach jeder Änderung neu rechnen
  function tapRoute(p) {
    if (sug.move) { const e = sug.move === 'end'; if (e) sug.end = p; else sug.start = p; sug.move = false; resolve(); say(e ? 'Neues Ziel, Route neu berechnet' : 'Neuer Start, Route neu berechnet', 2500); return; }
    const q = C.xy(p), reach = Math.max(12, 24 * 40075016 * Math.cos(p[0] * Math.PI / 180) / 2 ** (map.getZoom() + 8)); let best = null, m = reach;
    for (const e of sug.G.edges) if (e.name) for (const x of C.pieces(e.pts)) { const d = Math.max(0, Math.abs((q[0] - x.x) * x.dir[1] - (q[1] - x.y) * x.dir[0])) + Math.max(0, Math.abs((q[0] - x.x) * x.dir[0] + (q[1] - x.y) * x.dir[1]) - x.m / 2); if (d < m) { m = d; best = e; } }
    if (!best) { say('Hier ist keine geladene Straße.', 2500); return; }
    const set1 = new Set([best.i]); // ganze Straße: zusammenhängende Abschnitte gleichen Namens
    if (sug.whole !== false) { const nodes = new Set([best.u, best.v]); for (const v of nodes) for (const i of sug.G.adj[v]) { const e = sug.G.edges[i]; if (e.name === best.name) { set1.add(i); nodes.add(e.u); nodes.add(e.v); } } }
    sug.old.push(new Set(sug.sel)); const off = sug.sel.has(best.i); for (const i of set1) if (off) sug.sel.delete(i); else sug.sel.add(i);
    resolve(); say(best.name + (off ? ' entfernt' : ' hinzugefügt') + ', Route neu berechnet', 2500);
  }
  // gespeicherte Route auf das aktuelle Straßennetz legen
  const planLines = p => p.lines || [p.pts];
  function pick(G, lines, drawn) { const tol = drawn ? 25 : 14, part = drawn ? .5 : .6; // von Hand gezeichnet: großzügiger zuordnen
    const ps = lines.flatMap(C.pieces), grid = new Map(), k = (x, y) => Math.floor(x / 25) + ',' + Math.floor(y / 25); for (const p of ps) { const q = k(p.x, p.y); if (!grid.has(q)) grid.set(q, []); grid.get(q).push(p); } const on = p => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const o of grid.get(k(p.x + i * 25, p.y + j * 25)) || []) if (Math.hypot(o.x - p.x, o.y - p.y) < tol && Math.abs(o.dir[0] * p.dir[0] + o.dir[1] * p.dir[1]) > .82) return true; return false; }; return new Set(G.edges.filter(e => { if (!e.name) return false; const q = C.pieces(e.pts); return q.length && q.filter(on).length > q.length * part; }).map(e => e.i)); }
  function editPlan(x) {
    const p = plans.find(p => p.id === x), G = R.graph(net), sel = pick(G, planLines(p), !p.legs);
    if (!sel.size) { say('Die Straßen dieser Route sind nicht mehr geladen. Lade sie auf der Karte neu.', 6000); return; }
    sug = { id: x, sides: p.sides || 'auto', h: 0, loop: p.loop !== false, from: 'map', start: p.start || p.pts[0], end: p.end || undefined, skip: false, G, sel, old: [] }; openPlan = null; follow = false; resolve(); fit(p.pts);
  }
  function packRoute(r) { const q = l => l.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]); return { h: Math.round(r.h), pts: q(r.legs.flatMap(l => l.pts)), lines: r.lines.map(q), legs: r.legs.map(l => ({ name: l.name, give: l.give, side: l.side, back: l.back, h: Math.round(l.h), m: Math.round(l.m), air: l.air, pts: q(l.pts) })) }; }
  const VKEYS = ['pts', 'lines', 'legs', 'h', 'm', 's', 'u', 'sides', 'loop', 'start', 'end'];
  function keepSug() {
    const r = sug.res, extra = Object.assign(packRoute(r), { sides: sug.sides, loop: sug.loop, start: sug.start, end: sug.end || null, m: Math.round(r.m), s: Math.round(r.s), u: Math.round(boxes(r.lines)) }); let p = sug.id && plans.find(p => p.id === sug.id);
    if (p) { const o = { t: now() }; for (const k of VKEYS) if (p[k] !== undefined) o[k] = p[k]; p.old = (p.old || []).concat(o).slice(-5); Object.assign(p, extra); delete p.pcs; if (live && live.plan === p.id) live.nav = { i: 0, m: 0, p: null }; }
    else plans.push(p = Object.assign({ id: 'p' + Date.now(), name: 'Vorschlag ' + r.streets.slice(0, 2).join(', '), since: now() }, extra));
    sug = null; openPlan = p.id; touch('plan:' + p.id); keepPlans(); say('Route gespeichert', 3000);
  }
  // Unterwegs: was noch offen ist, ab dem aktuellen Standort neu planen
  function replan() {
    const p = plans.find(p => p.id === live.plan); if (!p || !lastFix) { say('Warte noch auf GPS.', 3000); return; }
    const G = R.graph(net), sel = pick(G, p.lines), pi = planIds(p), open = new Set([...sel].filter(i => C.cover(C.pieces(G.edges[i].pts), [index, liveIx, remIx], pi, 24).share < .7));
    if (!open.size) { say(sel.size ? 'Alles auf dieser Route ist erledigt.' : 'Die Straßen dieser Route sind nicht geladen.', 4000); return; }
    const r = R.suggest(net, { start: lastFix.p, need: e => open.has(e.i), houses: e => sideHouses(e.pts), sides: p.sides || 'auto', loop: p.loop !== false, v: pace() }), x = packRoute(r);
    p.legs = x.legs; p.pts = x.pts; live.nav = { i: 0, m: 0, p: null }; touch('plan:' + p.id); keepPlans(); paintTop(); say('Ab hier neu berechnet: noch ' + km(r.m) + ' km', 4000);
  }

  // ---------- Live-Abgleich ----------
  function touch(k, gone) { const v = Math.max(Date.now(), Math.abs(sv[k] || 0) + 1); sv[k] = gone ? -v : v; store.set('sv', sv).catch(() => {}); if (sync) sync.reconcile(); }
  async function connect(code, fresh) {
    try {
      let dev = null; try { dev = localStorage.getItem('geraet'); if (!dev) localStorage.setItem('geraet', dev = 'g' + Math.random().toString(36).slice(2, 10)); } catch (e) { dev = 'g' + Math.random().toString(36).slice(2, 10); }
      for (const t of tours) sv['tour:' + t.id] = sv['tour:' + t.id] || 1; for (const p of plans) sv['plan:' + p.id] = sv['plan:' + p.id] || 1; for (const k of cells.keys()) sv['cell:' + k] = sv['cell:' + k] || 1; if (area.length) sv.area = sv.area || 1; if (hide.length) sv.hide = sv.hide || 1;
      const note = (k, v) => { sv[k] = v; return store.set('sv', sv); }, again = () => { clearTimeout(fixT); fixT = setTimeout(() => { regroup(); rebuild(); fillPlans(); if (!ending && !draw && !sug && document.activeElement.tagName !== 'INPUT') render(); }, 250); };
      const s = new window.Sync({
        url: window.SYNC_URL, code, device: dev, versions: sv,
        get: k => k === 'area' ? area : k === 'hide' ? hide : k.startsWith('cell:') ? cells.get(k.slice(5)) : k.startsWith('tour:') ? (x => x && clean(x))(tours.find(t => 'tour:' + t.id === k)) : (x => x && clean(x))(plans.find(p => 'plan:' + p.id === k)),
        put: async (k, v, ver) => {
          if (k === 'area') { area = v || []; if (area[0]) C.setRef(area[0][0]); await save('area', area); await note(k, ver); }
          else if (k === 'hide') { hide = v || []; await save('hide', hide); await note(k, ver); }
          else if (k.startsWith('cell:')) { cells.set(v.k, v); await save(k, v); await note(k, ver); }
          else if (k.startsWith('tour:')) { if (v.pts[0]) C.setRef(v.pts[0][0]); tours = tours.filter(t => t.id !== v.id).concat(v); await save(k, v); await note(k, ver); }
          else if (k.startsWith('plan:')) { plans = plans.filter(p => p.id !== v.id).concat(v); await save('plans', plans.map(clean)); await note(k, ver); if (live && live.plan === v.id) { live.nav = { i: 0, m: 0, p: null }; say('Deine Route wurde auf dem anderen Gerät geändert.', 7000); } }
          again();
        },
        del: async (k, ver) => { if (k.startsWith('tour:')) { tours = tours.filter(t => 'tour:' + t.id !== k); await store.del(k); if (openTour && 'tour:' + openTour === k) openTour = null; } else if (k.startsWith('cell:')) { cells.delete(k.slice(5)); await store.del(k); } else { plans = plans.filter(p => 'plan:' + p.id !== k); await save('plans', plans.map(clean)); } await note(k, ver); again(); },
        live: list => {
          const had = rem.length; rem = list.filter(r => Date.now() - r.head.t < 432e5).map(r => Object.assign(r, { runs: r.pts.length ? C.analyse({ pts: r.pts, fixes: r.head.fixes }, r.head.kmh).runs : [] }));
          remIx = new C.Index(); for (const r of rem) if (r.pts.length) { C.setRef(r.pts[0][0]); remIx.add(r.dev, r.pts, r.runs); }
          recount(); paint(); if (!live && !had && rem.length) { view = 'dash'; A.watch(); } if ((view === 'track' || view === 'dash') && !live) render();
        },
        status: (t, ok) => { syncMsg = t; syncOk = ok; const e = $('sy'); if (e) e.textContent = t; }
      });
      if (native) { const H = window.Capacitor.registerPlugin('CapacitorHttp'); s.http = q => document.visibilityState === 'hidden' ? H.request(q) : fetch(q.url, { method: q.method, body: q.data, signal: AbortSignal.timeout(20000) }).then(async r => ({ status: r.status, data: await r.json() })); }
      await s.init();
      if (fresh) await s.create(); else if (fresh === false && !await s.exists()) { say('Diesen Code gibt es nicht. Prüf, ob du dich vertippt hast.', 6000); return; }
      if (sync) sync.stop(); sync = s; syncMsg = 'Verbinde …'; set.code = code.toUpperCase(); await save('settings', set); s.start(); if (fresh !== undefined) { say(fresh ? 'Code erstellt' : 'Geräte verbunden', 3000); render(); }
    } catch (e) { if (fresh === undefined) { setTimeout(() => connect(code), 15000); } else say('Verbinden hat nicht geklappt: ' + (navigator.onLine ? e.message : 'kein Internet'), 7000); }
  }
  document.addEventListener('visibilitychange', () => { if (sync && document.visibilityState === 'visible') sync.listen(); });

  // ---------- Sicherung ----------
  async function share(name, txt, type) {
    try {
      const f = () => new File([txt], name, { type });
      if (native) await window.Capacitor.registerPlugin('Backup').share({ name, data: txt });
      else if (/iP(hone|ad|od)/.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [f()] })) await navigator.share({ files: [f()] });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    } catch (e) { if (e.name !== 'AbortError' && !/cancel/i.test(e.message || '')) say('Speichern fehlgeschlagen: ' + e.message, 6000); }
  }
  const iso = t => new Date(t || Date.now()).toLocaleDateString('sv');
  const exportAll = () => share('flyer-tracker-' + iso() + '.json', JSON.stringify({ app: 'flyer-tracker', v: 2, tours: tours.map(clean), plans: plans.map(clean), cells: [...cells.values()], area, hide, set: Object.assign({}, set, { code: undefined }) }), 'application/json');
  const r1 = (x, n) => Math.round(x * 10 ** n) / 10 ** n;
  const csvTours = () => share('flyer-touren-' + iso() + '.csv', S.csv([['Datum', 'Start', 'Ende', 'Name', 'Gesamt (min)', 'Bewegung (min)', 'Pause (min)', 'Verteilt (min)', 'Kilometer', 'km/h', 'Straßen']].concat(real().sort((a, b) => a.start - b.start).map(t => { const q = timing(t), a = an(t); return [new Date(t.start).toLocaleDateString('de-DE'), hm(t.start), hm(t.end), t.name, r1(q.all / 6e4, 1), r1(q.move / 6e4, 1), r1(q.pause / 6e4, 1), r1(a.giveMs / 6e4, 1), r1(a.m / 1000, 3), r1(q.v, 1), streetsOf(t).filter(s => s.sh > .1).map(s => s.name).join(', ')]; }))), 'text/csv');
  const csvStreets = () => share('flyer-strassen-' + iso() + '.csv', S.csv([['Straße', 'Mal verteilt', 'Erledigt (%)', 'Länge (m)', 'Hausnummern', 'Häuser offen', 'Briefkästen geschätzt', 'Zuletzt', 'Letzte Dauer (min)']].concat(streets.slice().sort((a, b) => a.name.localeCompare(b.name, 'de')).map(s => { const h = past(s), l = h[h.length - 1]; return [s.name, s.c.times, Math.round(s.c.share * 100), Math.round(s.c.total), Math.round(s.h), Math.round(s.h - s.c.hd), Math.round(s.u), l ? new Date(l.t.start).toLocaleDateString('de-DE') : '', l ? r1(l.ms / 6e4, 1) : '']; }))), 'text/csv');
  // GPX mit Uhrzeiten wird eine Tour, ohne Uhrzeiten eine geplante Route
  async function importGpx(f) {
    try {
      const g = S.parseGpx(await f.text()); C.setRef(g.pts[0][0]);
      if (g.pts.length > 10 && g.pts.every(p => p[2])) {
        const fl = new C.Filter(), pts = []; for (const p of g.pts) { if (p[3]) fl.pause(); const q = fl.add(p[0], p[1], p[2], 8); if (q) { if (p[4] !== null) q[5] = p[4]; pts.push(q); } } if (pts.length < 2) throw new Error('Die Uhrzeiten in der Datei passen nicht');
        const a = pts[0][2], b = pts[pts.length - 1][2], t = { id: 't' + a + '-gpx', name: g.name, start: a, end: b, dur: b - a, fixes: [], pts }; await save('tour:' + t.id, t); tours = tours.filter(x => x.id !== t.id).concat(t); touch('tour:' + t.id); openTour = t.id; view = 'tours'; rebuild(); fit(pts); render(); say('Tour eingelesen', 3000);
      } else { const p = { id: 'p' + Date.now(), name: g.name, pts: g.pts.map(p => [p[0], p[1]]), since: now() }; plans.push(p); touch('plan:' + p.id); openPlan = p.id; view = 'plans'; keepPlans(); fit(p.pts); say('Route eingelesen', 3000); }
    } catch (e) { say('Einlesen fehlgeschlagen: ' + e.message, 6000); }
  }
  async function importAll(f) {
    try {
      const d = JSON.parse(await f.text()); if (d.app !== 'flyer-tracker' || !Array.isArray(d.tours)) throw new Error('Das ist keine Sicherung dieser App');
      const mer = (a, b) => [...new Map([...a, ...(b || [])].map(x => [x.id, x])).values()];
      tours = mer(tours, d.tours); plans = mer(plans, d.plans); for (const c of d.cells || []) { cells.set(c.k, c); await save('cell:' + c.k, c); touch('cell:' + c.k); } if (d.area) { area = area.concat(d.area.filter(x => !area.some(y => y + '' === x + ''))); await save('area', area); touch('area'); } if (d.hide) { hide = hide.concat(d.hide); await save('hide', hide); touch('hide'); }
      for (const t of d.tours) { await save('tour:' + t.id, clean(t)); touch('tour:' + t.id); } for (const p of d.plans || []) touch('plan:' + p.id); await save('plans', plans.map(clean));
      const p = tours[0] && tours[0].pts[0] || area[0]; if (p) C.setRef(p[0]);
      regroup(); rebuild(); render(); say('Sicherung eingelesen', 3000);
    } catch (e) { say('Einlesen fehlgeschlagen: ' + e.message, 6000); }
  }

  // ---------- Oberfläche ----------
  const key = '<p class="key">' + [[COL[0], 'noch nie'], [PART, 'angefangen'], [COL[1], '1×'], [COL[2], '2×'], [COL[3], '3×'], [COL[4], '4× und mehr']].map(([c, t]) => '<span><i style="background:' + c + '"></i>' + t + '</span>').join('') + '<span>gepunktet: nur gelaufen</span></p>';
  const btn = (a, t, c, x) => '<button type="button" class="' + (c || '') + '" data-a="' + a + '"' + (x !== undefined ? ' data-x="' + esc(x) + '"' : '') + '>' + t + '</button>';
  const del = (a, x) => btn(a, armed === a + x ? 'Wirklich löschen?' : 'Löschen', 'danger', x);
  const stats = (l, c) => '<dl class="stats ' + (c || '') + '">' + l.map(([a, b, i]) => '<div><dt>' + b + '</dt><dd' + (i ? ' id="' + i + '"' : '') + '>' + a + '</dd></div>').join('') + '</dl>';
  const gpsOf = t => { const a = t.pts.map(p => p[3]).sort((x, y) => x - y)[t.pts.length >> 1]; return a === undefined ? 'unbekannt' : quality(a) + ', meist ±' + a + ' m'; };
  const tourStreets = t => { const l = [...visits(t)].filter(([, v]) => v.give > 3e4).sort((a, b) => b[1].give - a[1].give); return l.length ? '<h3>Zeit je Straße</h3><div style="overflow-x:auto"><table><tr><th>Straße</th><th>verteilt</th><th>nur gelaufen</th></tr>' + l.map(([s, v]) => '<tr><td>' + esc(s.name) + '</td><td>' + min(v.give) + '</td><td>' + min(v.walk) + '</td></tr>').join('') + '</table></div>' : ''; };
  // Erkannte Abschnitte mit Sicherheit; kurze, unwichtige Laufstücke bleiben eingeklappt
  const runList = (pts, runs, fixes) => { const l = runs.map((r, i) => ({ r, i, j: C.judge(pts, r, set.kmh, fixes) })).filter(x => x.r.give || x.j.s > 45), low = l.filter(x => x.j.conf < .68).length; return (low ? '<p>' + (low === 1 ? 'Bei einem Abschnitt ist' : 'Bei ' + low + ' Abschnitten ist') + ' die App unsicher. Bitte kurz prüfen.</p>' : '') + '<p class="mute">Falsch erkannt? Tippe auf den Knopf, um es zu ändern.</p><ul>' + l.map(({ r, i, j }) => { const s = streetAt(C.xy(pts[(r.a + r.b) >> 1]), 35); return '<li class="row" style="padding:8px 0;flex-wrap:nowrap"><span class="grow">' + (s ? '<b>' + esc(s.name) + '</b><br>' : '') + hm(pts[r.a][2]) + ' bis ' + hm(pts[r.b][2]) + ', ' + km(j.m) + ' km<br><span class="conf' + (j.conf < .68 ? ' low' : '') + '">' + (j.hand ? 'von dir festgelegt' : Math.round(j.conf * 100) + ' % sicher') + ', ' + j.v.toFixed(1).replace('.', ',') + ' km/h, ' + j.stops + (j.stops === 1 ? ' Stopp' : ' Stopps') + '</span></span>' + btn('flip', r.give ? 'Verteilt' : 'Nur gelaufen', r.give ? 'go' : '', i) + '</li>'; }).join('') + '</ul>'; };
  // Vergleich: gegen „einfach nach Liste“ und gegen die gespeicherte Fassung
  const diff = (a, b, f) => { const d = b - a; return Math.abs(d) < 1e-9 || f(Math.abs(d)) === f(0) ? 'gleich' : (d > 0 ? '+' : '−') + f(Math.abs(d)); };
  const better = r => { const b = sug.base, sv = r.naive ? r.naive - r.m : 0; return (sv > 50 ? '<p class="mute">' + km(sv) + ' km kürzer, als dieselben Straßen in alphabetischer Reihenfolge abzulaufen (' + km(r.naive) + ' km). ' + r.legs.filter(l => l.give).length + ' Verteil-Abschnitte.</p>' : '') + (r.hand ? '<p>Reihenfolge von dir geändert. Nach der nächsten Änderung an den Straßen rechnet die App wieder die beste aus.</p>' : '') + (b && (b.n !== r.streets.length || Math.abs(b.m - r.m) > 5) ? '<div class="card"><h3>Gegenüber der gespeicherten Route</h3>' + stats([[diff(b.n, r.streets.length, String), 'Straßen'], [diff(b.m, r.m, km), 'km'], [diff(b.s * 1000, r.s * 1000, min), 'Zeit'], [diff(Math.round(b.h), Math.round(r.h), String), 'Häuser']], 'four') + '</div>' : ''); };
  const legList = (l, edit) => '<ol class="legs">' + l.map(x => '<li' + (x.give ? '' : ' class="mute"') + '>' + (edit && x.give ? (i => btn('mv', '<span aria-hidden="true">↓</span>', 'mv" aria-label="Später', i + ',1') + btn('mv', '<span aria-hidden="true">↑</span>', 'mv" aria-label="Früher', i + ',-1'))(l.filter(y => y.give).indexOf(x)) : '') + legText(x) + ', ' + Math.round(x.m / 10) * 10 + ' m' + (x.give && x.h >= .5 ? ', ' + ca(x.h) : '') + '</li>').join('') + '</ol>';
  const sel = (id, l, o, v) => '<label for="' + id + '" class="lab">' + l + '</label><select id="' + id + '" class="wide">' + o.map(([a, b]) => '<option value="' + a + '"' + (String(v) === String(a) ? ' selected' : '') + '>' + b + '</option>').join('') + '</select>';
  const sidesSel = () => sel('s-sides', 'Straßenseiten', [['auto', 'Automatisch'], ['sep', 'Erst eine Seite, dann die andere'], ['zig', 'Im Zickzack über die Straße']], sug.sides);
  const V = {
    track() {
      const far = remCard();
      if (ending) { const sa = streetsOf(live), st = sa.filter(s => s.sh > .25), a = liveA; return '<h2>Tour beenden</h2>' + stats([[km(a.m), 'Kilometer'], [min(elapsed()), 'Gesamtzeit'], [min(a.giveMs), 'davon verteilt']]) + houseLine(sa) + '<h3>Stimmt das so?</h3>' + runList(live.pts, a.runs, live.fixes) + (st.length ? '<p>Verteilt: ' + st.map(s => esc(s.name) + ' ' + Math.round(s.sh * 100) + ' %').join(', ') + '</p>' : '') + '<label for="nm">Name der Tour</label><input type="text" id="nm" maxlength="80" value="' + esc(st.length ? st.slice(0, 2).map(s => s.name).join(' und ') : 'Tour ' + day(live.start)) + '"><div class="row" style="margin-top:10px">' + btn('save', 'Speichern', 'go grow') + btn('back', 'Weiterlaufen') + btn('drop', armed === 'drop' ? 'Wirklich verwerfen?' : 'Verwerfen', 'danger') + '</div>'; }
      if (live) return '<div id="state" class="state"><span id="st1"></span><span id="st2"></span></div>' + (plans.some(p => p.id === live.plan && p.legs) ? '<div class="row navrow"><div id="nav1" class="grow"></div>' + btn('nprev', '<span aria-hidden="true">‹</span>', 'sq" aria-label="Voriger Abschnitt') + btn('nnext', '<span aria-hidden="true">›</span>', 'sq" aria-label="Nächster Abschnitt') + '</div><div class="row" style="margin:-4px 0 12px">' + btn('nplan', 'Ab hier neu berechnen', 'grow') + '</div>' : '') + '<div id="t-at" class="at"></div>' + stats([['', 'Kilometer', 't-km'], ['', 'Laufzeit', 't-time'], ['', 'davon verteilt', 't-give']]) + stats([['', 'Bewegung', 't-move'], ['', 'Pause', 't-pause'], ['', 'km/h im Schnitt', 't-v'], ['', 'Straßen', 't-str'], ['', 'Häuser ca.', 't-h']], 'sm') + '<div class="seg">' + [['auto', 'Automatisch'], ['give', 'Verteilen'], ['walk', 'Nur laufen']].map(([m, t]) => '<button type="button" data-a="mode" data-x="' + m + '" aria-pressed="' + (live.mode === m) + '">' + t + '</button>').join('') + '</div><div class="row">' + btn('pause', live.paused ? 'Fortsetzen' : 'Pausieren', 'grow') + btn('pocket', 'Hosentasche') + btn('end', 'Runde beenden', 'go grow') + '</div>';
      const P = plans.filter(p => p.legs);
      return far + '<h2>Bereit für die nächste Tour</h2><p>Die App erkennt selbst, ob du verteilst oder nur läufst.</p>' + btn('start', 'Tour starten', 'go big') + (P.length ? '<h3>Oder mit Route</h3><ul>' + P.map(p => '<li class="row" style="padding:8px 0"><span class="grow"><b>' + esc(p.name) + '</b><br><span class="mute">' + km(p.m || p.c.total) + ' km, ' + Math.round(p.c.share * 100) + ' % erledigt</span></span>' + btn('pstart', 'Losgehen', '', p.id) + '</li>').join('') + '</ul>' : '') + (native ? '' : '<p class="mute" style="margin-top:14px">Lass den Bildschirm beim Laufen an, am besten im Hosentaschen-Modus. Ist das Handy gesperrt, steht das GPS.</p>');
    },
    streets() {
      if (!streets.length) return '<h2>Noch keine Straßen geladen</h2><p>Umrande dein Gebiet auf der Karte, oder zoom darauf und tippe auf „Straßen laden“.</p>' + (D ? '' : btn('anew', 'Gebiet umranden', 'go big'));
      if (openStreet) return streetView(openStreet);
      const l = streets.filter(s => filter === 'all' || s.c.share < .9).sort((a, b) => a.c.share - b.c.share || a.name.localeCompare(b.name, 'de')), tot = streets.reduce((s, x) => s + x.c.total, 0), dn = streets.reduce((s, x) => s + x.c.done, 0);
      return '<h2>' + Math.round(dn / tot * 100) + ' % vom Gebiet erledigt</h2><p>Noch <b>' + ca(openH()) + '</b> offen von ' + ca(streets.reduce((s, x) => s + x.h, 0)).slice(4) + (streets.some(s => s.est) ? '. Hier fehlen Hausnummern in der Karte, die Zahl ist nur grob geschätzt.' : '') + '</p>' + key + '<div class="row"><select id="filter" class="grow" aria-label="Anzeige"><option value="all">Alle Straßen</option><option value="open"' + (filter === 'open' ? ' selected' : '') + '>Nur offene</option></select><select id="since" class="grow" aria-label="Zeitraum">' + [[0, 'Alle Touren'], [30, 'Letzte 30 Tage'], [90, 'Letzte 90 Tage'], [365, 'Letztes Jahr']].map(([d, t]) => '<option value="' + d + '"' + (set.since === d ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></div>' + (D ? '' : '<div class="row">' + btn('anew', 'Gebiet umranden', 'grow') + '</div>') + (!D && plans.length && streets.some(s => !s.plan) ? '<div class="row">' + btn('onlyplan', armed === 'onlyplan' ? 'Wirklich? ' + streets.filter(s => !s.plan).length + ' Straßen entfernen' : 'Nur Straßen meiner Routen behalten', 'grow') + '</div>' : '') + '<ul>' + l.map(s => { const x = s.plan || D ? '' : '<button type="button" class="x" data-a="shide" data-x="' + s.id + '" aria-label="' + esc(s.name) + ' entfernen">✕</button>', last = Math.max(0, ...[...s.c.seen].map(id => id === 'live' ? now() : (tours.find(t => t.id === id) || {}).start || 0)); return '<li class="' + (x ? 'hasx' : '') + '">' + x + '<button type="button" class="item" data-a="street" data-x="' + s.id + '"><b>' + esc(s.name) + '</b><span class="n" style="color:' + tcol(s) + '">' + (s.c.times ? times(s.c.times) : began(s.c) ? 'angefangen' : 'offen') + '</span><span>' + (s.none ? 'Keine Häuser bekannt' : ca(s.h)) + (last ? ', zuletzt ' + day(last) : ', noch nie verteilt') + '</span><span class="n" style="font-weight:400;font-size:14px">' + Math.round(s.c.share * 100) + ' %</span><div class="bar"><i style="width:' + s.c.share * 100 + '%"></i></div></button></li>'; }).join('') + '</ul><div class="row">' + (D ? '' : btn('clear', armed === 'clear' ? 'Wirklich leeren?' : 'Straßenliste leeren', 'danger')) + '</div>';
    },
    plans() {
      if (draw && draw.area) return '<h2>Gebiet umranden</h2><p>Tippe auf der Karte auf die Ecken deines Gebiets. Danach holt die App alle Straßen und Häuser darin.</p><div class="row"><button type="button" class="go grow" data-a="asave"' + (draw.pts.length < 3 ? ' disabled' : '') + '>Straßen laden</button>' + btn('pundo', 'Zurück') + btn('pcancel', 'Abbrechen') + '</div>';
      if (draw) { let m = 0; draw.pts.forEach((p, i) => { if (i) m += C.dist(draw.pts[i - 1], p); }); return '<h2>Route zeichnen: ' + km(m) + ' km</h2><p>Tippe auf der Karte die Straßen entlang, an jeder Ecke und Kurve einmal.</p><label for="pn">Name der Route</label><input type="text" id="pn" maxlength="80" value="' + esc(draw.name) + '"><div class="row" style="margin-top:10px"><button type="button" class="go grow" data-a="psave"' + (draw.pts.length < 2 ? ' disabled' : '') + '>Speichern</button>' + btn('pundo', 'Zurück') + btn('pcancel', 'Abbrechen') + '</div>'; }
      if (sug && sug.res) { const r = sug.res, n = r.streets.length; return '<h2>' + (sug.id ? 'Route: ' : 'Vorschlag: ') + n + (n === 1 ? ' Straße' : ' Straßen') + '</h2>' + stats([[km(r.m), 'Kilometer'], [min(r.s * 1000), 'geschätzt'], [km(r.walkM), 'km ohne Verteilen']]) + (r.h >= 1 ? '<p><b>' + ca(r.h) + '</b>, geschätzt <b>' + Math.round(boxes(r.lines)).toLocaleString('de-DE') + ' Briefkästen</b>. So viele Flyer solltest du einpacken, am besten mit etwas Reserve.</p>' : '') + better(r) + (r.left && !sug.id && sug.h ? '<p>In ' + sug.h + ' h passen nicht alle offenen Straßen. Der Rest bleibt für die nächste Tour.</p>' : '') + '<div class="row">' + '<button type="button" class="go grow" data-a="sgo"' + (n ? '' : ' disabled') + '>Speichern</button>' + '<button type="button" data-a="sundo"' + (sug.old.length ? '' : ' disabled') + '>Rückgängig</button>' + btn('sclose', sug.id ? 'Abbrechen' : 'Verwerfen') + '</div><h3>Bearbeiten</h3><p>' + (sug.move ? '<b>Tippe auf der Karte auf ' + (sug.move === 'end' ? 'das Ziel.' : 'den neuen Startpunkt.') + '</b>' : 'Tippe auf der Karte eine Straße an, um sie hinzuzufügen oder zu entfernen. Die beste Route wird sofort neu berechnet.') + '</p><div class="seg two"><button type="button" data-a="swhole" data-x="1" aria-pressed="' + (sug.whole !== false) + '">Ganze Straße</button><button type="button" data-a="swhole" data-x="0" aria-pressed="' + (sug.whole === false) + '">Nur Abschnitt</button></div>' + sidesSel() + (sug.end ? '' : '<label class="opt">Am Ende zurück zum Start<input type="checkbox" id="s-loop"' + (sug.loop ? ' checked' : '') + '></label>') + '<div class="row">' + btn('smove', 'Start verschieben') + btn('emove', sug.end ? 'Ziel entfernen' : 'Ziel festlegen') + btn('sskip', 'Erledigte auslassen') + '</div><h3>Ablauf</h3>' + legList(r.legs, true); }
      if (sug) { return '<h2>Beste Route vorschlagen</h2>' + sel('s-src', 'Welche Straßen', [['', 'Alle offenen auf dem Kartenausschnitt'], ['*', 'Alle offenen in meiner Liste']].concat(plans.map(p => [p.id, 'Meine Route: ' + esc(p.name)])), sug.src || '') + (sug.src ? '' : '<p class="mute">Schieb die Karte auf dein Gebiet. Eingeplant wird, was du gerade siehst.</p>') + sidesSel() + sel('s-h', 'Zeit', [[1, '1 Stunde'], [2, '2 Stunden'], [3, '3 Stunden'], [4, '4 Stunden'], [0, 'Ohne Limit']], sug.h) + (D ? '' : sel('s-from', 'Start', [['me', 'Mein Standort'], ['map', sug.src ? 'Anfang der Route' : 'Kartenmitte']], sug.from)) + '<label class="opt">Am Ende zurück zum Start<input type="checkbox" id="s-loop"' + (sug.loop ? ' checked' : '') + '></label>' + (streets.some(s => s.none) ? '<label class="opt">Straßen ohne bekannte Häuser auslassen<input type="checkbox" id="s-skip"' + (sug.skip ? ' checked' : '') + '></label>' : '') + '<div class="row">' + btn('scalc', 'Route berechnen', 'go grow') + btn('sclose', 'Abbrechen') + '</div>'; }
      return '<h2>Geplante Routen</h2>' + (plans.length ? '<ul>' + plans.map(p => '<li><button type="button" class="item" data-a="plan" data-x="' + p.id + '"><b>' + esc(p.name) + '</b><span class="n">' + Math.round(p.c.share * 100) + ' %</span><span>' + km(p.c.total) + ' km, noch ' + km(p.c.total - p.c.done) + ' km offen' + (p.h ? ', ' + ca(p.h) : '') + (p.u ? ', ' + fly(p.u) : '') + (p.s ? ', etwa ' + min(p.s * 1000) : '') + '</span><span>seit ' + day(p.since) + '</span><div class="bar"><i style="width:' + p.c.share * 100 + '%"></i></div></button><div class="row" style="padding-bottom:10px">' + (p.legs ? btn('pstart', 'Losgehen', 'go', p.id) : btn('pbest', 'Beste Route daraus', 'go', p.id)) + btn('pedit', 'Bearbeiten', '', p.id) + btn('preset', 'Neu beginnen', '', p.id) + del('pdel', p.id) + '</div>' + (openPlan === p.id ? (p.old && p.old.length ? '<h3>Frühere Fassungen</h3>' + p.old.map((v, i) => '<div class="row"><span class="grow">bis ' + day(v.t) + ', ' + hm(v.t) + (v.m ? '<br><span class="mute">' + km(v.m) + ' km, ' + ca(v.h || 0) + '</span>' : '') + '</span>' + btn('vback', 'Zurückholen', '', p.id + ',' + i) + '</div>').reverse().join('') : '') + (p.legs ? '<h3>Ablauf</h3>' + legList(p.legs) : '') : '') + '</li>').join('') + '</ul>' : '<p>Zeichne eine Route auf die Karte. Beim Laufen wird sie Stück für Stück grün.</p>') + '<div class="row">' + btn('sopen', 'Beste Route vorschlagen', 'go big') + btn('pnew', 'Selbst zeichnen', 'big') + (D ? '' : '<label class="file big" style="justify-content:center">GPX-Datei einlesen<input type="file" id="gpxin" accept=".gpx,application/gpx+xml,text/xml"></label>') + '</div>';
    },
    map() { const n = [0, 0, 0, 0, 0, 0]; for (const s of streets) n[s.c.times ? Math.min(4, s.c.times) + 1 : began(s.c) ? 1 : 0]++; return '<div class="small-only row" style="margin-bottom:10px"><b class="grow">Karte</b>' + btn('go', 'Zurück', '', 'menu') + '</div>' + key + (streets.length ? '<div class="wide-only" style="flex-direction:column">' + freq(n) + '</div><p class="mute">Tippe auf eine Straße für ihre Geschichte. Ab einer nahen Zoomstufe siehst du einzelne Häuser.</p>' : '<p>Noch keine Straßen geladen.</p>'); },
    menu() { return '<h2>Mehr</h2><ul>' + [['map', 'Große Karte', 'Alle Straßen und Häuser in Farbe'], ['tours', 'Historie', real().length + ' gespeicherte Touren'], ['stats', 'Statistik', 'Kilometer, Zeiten, Häuser'], ['more', 'Einstellungen', 'Geräte verbinden, Erkennung, Sicherung, Export']].map(([v, t, x]) => '<li><button type="button" class="item" data-a="go" data-x="' + v + '"><b>' + t + '</b><span class="n">›</span><span>' + x + '</span></button></li>').join('') + '</ul>'; },
    dash() {
      const tot = streets.reduce((a, x) => a + x.c.total, 0), dn = streets.reduce((a, x) => a + x.c.done, 0), pc = tot ? Math.round(dn / tot * 100) : 0, w = summary('week'), T = real().sort((a, b) => b.start - a.start), np = plans.filter(p => p.c && p.c.share < .95).sort((a, b) => b.c.share - a.c.share)[0], op = streets.filter(s => s.c.share < .9).length;
      return remCard() + (live ? '<div class="card"><h3>Tour läuft</h3><p>' + km(liveA ? liveA.m : 0) + ' km bisher.</p>' + btn('go', 'Zur Tour', 'go big', 'track') + '</div>' : '') +
        (streets.length ? '<div class="card hero"><div class="ring" style="--p:' + pc + '%">' + pc + ' %</div><div><h2 style="margin-bottom:4px">' + (op ? op + ' von ' + streets.length + ' Straßen offen' : 'Alles erledigt') + '</h2><p class="mute">Noch ' + ca(openH()) + ', ' + fly(streets.reduce((n, x) => n + x.pcs.reduce((y, p) => y + (p.n ? 0 : p.u || 0), 0), 0)) + ' (geschätzt)</p></div></div>' : '<div class="card"><h2>Fang mit deinem Gebiet an</h2><p>Umrande auf der Karte, wo du verteilst. Die App holt sich dann Straßen und Häuser.</p>' + (D ? '' : btn('anew', 'Gebiet umranden', 'go big')) + '</div>') +
        (D ? '<p class="mute">Vorschau mit erfundenem Ort und simuliertem GPS, etwa 35-mal schneller als echt.</p>' : iosTab ? '<div class="card"><h3>Erst installieren</h3><p>Tippe in Safari auf Teilen und dann auf „Zum Home-Bildschirm“. Sonst kann Safari deine Touren nach ein paar Tagen löschen.</p></div>' : '') +
        (live ? '' : btn('start', 'Tour starten', 'go big')) + '<div style="height:12px"></div>' +
        (live || !streets.length ? '' : '<div class="card"><h3>Als Nächstes sinnvoll</h3>' + (np ? '<p><b>' + esc(np.name) + '</b>: noch ' + km(np.c.total - np.c.done) + ' km offen</p><div class="row">' + (np.legs ? btn('pstart', 'Losgehen', 'grow', np.id) : btn('pbest', 'Beste Route daraus', 'grow', np.id)) + '</div>' : op ? '<p>Lass dir eine Route durch die offenen Straßen berechnen.</p><div class="row">' + btn('sopen2', 'Beste Route vorschlagen', 'grow') + '</div>' : '<p>Dein Gebiet ist fertig. Für die nächste Runde kannst du unter „Straßen“ den Zeitraum einschränken.</p>') + '</div>') +
        '<div class="card"><h3>Diese Woche</h3>' + stats([[km(w.m), 'Kilometer'], [min(w.give), 'verteilt'], [w.n, w.n === 1 ? 'Tour' : 'Touren'], [Math.round(w.h), 'Häuser ca.']], 'four') + '</div>' +
        (T.length ? '<div class="card"><h3>Letzte Touren</h3><ul>' + T.slice(0, 3).map(tourItem).join('') + '</ul></div>' : '');
    },
    stats() {
      const a = summary(period), P = [['today', 'Heute'], ['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr'], ['all', 'Alles']], b = S.buckets(period, Date.now(), real().map(t => ({ t: t.start, m: an(t).m, ms: an(t).giveMs })));
      const bars = (k, f, name) => { const mx = Math.max(...b.map(x => x[k])); return mx ? '<h3>' + name + (period === 'year' || period === 'all' ? ' je Monat' : ' je Tag') + '</h3><p class="mute" style="margin:0">Höchster Wert: ' + f(mx) + '</p><div class="chart" role="group" aria-label="' + name + '">' + b.map(x => '<div tabindex="0" data-tip="' + esc(f(x[k]) + ', ' + x.long) + '" aria-label="' + esc(x.long + ': ' + f(x[k])) + '"><i style="height:' + (x[k] ? Math.max(2, x[k] / mx * 78) : 0) + '%"></i></div>').join('') + '</div><div class="xax" aria-hidden="true">' + b.map((x, i) => '<span>' + (b.length > 14 && i % 5 && i ? '' : x.label) + '</span>').join('') + '</div>' : ''; };
      return '<h2>Statistik</h2><div class="chips" role="group" aria-label="Zeitraum">' + P.map(([k, t]) => '<button type="button" data-a="period" data-x="' + k + '" aria-pressed="' + (period === k) + '">' + t + '</button>').join('') + '</div>' +
        '<div class="card">' + stats([[km(a.m), 'Kilometer'], [min(a.give), 'verteilt'], [a.n, a.n === 1 ? 'Tour' : 'Touren']]) + '</div><div class="card">' + stats([[a.streets, 'Straßen'], [a.pieces, 'Abschnitte (je 20 m)'], [a.repeat, 'mehrfach verteilt'], [Math.round(a.h), 'Häuser ca.'], [Math.round(a.fly), 'Flyer geschätzt'], [streets.filter(s => s.c.share < .9).length, 'Straßen noch offen'], [a.move ? (a.m / a.move * 3600).toFixed(1).replace('.', ',') : '–', 'km/h im Schnitt'], [a.giveM > 50 ? min(a.give / a.giveM * 1000) : '–', 'je km Verteilen'], [min(a.move), 'Bewegung']], 'sm') + '</div>' +
        (b.length && a.n ? '<div class="card">' + bars('m', x => km(x) + ' km', 'Kilometer') + bars('ms', min, 'Verteilzeit') + '<details><summary>Als Tabelle</summary><div style="overflow-x:auto"><table><tr><th>Zeit</th><th>Touren</th><th>km</th><th>verteilt</th></tr>' + b.filter(x => x.n).map(x => '<tr><td>' + x.long + '</td><td>' + x.n + '</td><td>' + km(x.m) + '</td><td>' + min(x.ms) + '</td></tr>').join('') + '</table></div></details></div>' : a.n ? '' : '<p>In diesem Zeitraum gibt es noch keine Tour.</p>') +
        (streets.length ? '<div class="card"><h3>Straßen nach Häufigkeit in diesem Zeitraum</h3>' + freq(a.freq) + '</div>' : '') + '<p class="mute">Häuser kommen aus der Karte. Flyer sind aus Gebäudegröße und Stockwerken geschätzt.</p>' + (D ? '' : btn('csv', 'Touren als CSV') + ' ' + btn('csvs', 'Straßen als CSV'));
    },
    tours() {
      const t = openTour && tours.find(t => t.id === openTour);
      if (t) { const a = an(t), q = timing(t); return btn('tback', 'Alle Touren') + '<div style="height:12px"></div><label for="tn">Name</label><input type="text" id="tn" maxlength="80" value="' + esc(t.name) + '"><p class="mute" style="margin-top:6px">' + day(t.start) + ', ' + hm(t.start) + ' bis ' + hm(t.end) + '</p>' + stats([[km(a.m), 'Kilometer'], [min(q.all), 'Gesamtzeit'], [min(a.giveMs), 'davon verteilt']]) + stats([[min(q.move), 'Bewegung'], [min(q.pause), 'Pause'], [q.v.toFixed(1).replace('.', ','), 'km/h im Schnitt']], 'sm') + houseLine(streetsOf(t)) + tourStreets(t) + '<p class="mute">GPS-Qualität: ' + gpsOf(t) + '</p>' + '<h3>Abschnitte</h3>' + runList(t.pts, a.runs, t.fixes) + '<div class="row">' + btn('gpx', 'Als GPX speichern', '', t.id) + del('tdel', t.id) + '</div>'; }
      const T = real(); if (!T.length) return '<h2>Noch keine Touren</h2><p>Gespeicherte Touren stehen hier mit Kilometern und Zeit.</p>';
      return '<h2>' + T.length + (T.length === 1 ? ' Tour, ' : ' Touren, ') + km(T.reduce((s, t) => s + an(t).m, 0)) + ' km</h2><ul>' + T.sort((a, b) => b.start - a.start).map(t => '<li><button type="button" class="item" data-a="tour" data-x="' + t.id + '"><b>' + esc(t.name) + '</b><span class="n">' + km(an(t).m) + ' km</span><span>' + day(t.start) + '</span><span>' + min(t.dur) + ', davon ' + min(an(t).giveMs) + ' verteilt</span></button></li>').join('') + '</ul>';
    },
    more() {
      return '<h2>Einstellungen</h2><label for="kmh"><b>Verteilen erkennen bis <span id="kv">' + set.kmh.toLocaleString('de-DE') + '</span> km/h</b></label><input type="range" id="kmh" min="2" max="5" step="0.1" value="' + set.kmh + '"><p class="mute">Kommst du langsamer voran, weil du an Häusern hältst, zählt es als verteilt. Wird dein Rückweg mitgezählt, stell den Wert niedriger. Fehlen verteilte Straßen, stell ihn höher.</p><label class="opt">Aus meinen Korrekturen lernen<input type="checkbox" id="learn"' + (set.learn ? ' checked' : '') + '></label><p class="mute">Ab drei Korrekturen passt die App die Grenze selbst an dein Tempo an.</p><label class="opt">Helle Karte, besser bei Sonne<input type="checkbox" id="light"' + (set.light ? ' checked' : '') + '></label><label class="opt">Laufspuren auf der Karte zeigen<input type="checkbox" id="tracks"' + (set.tracks ? ' checked' : '') + '></label><p class="mute">Gezählt wird pro Tour: Beide Straßenseiten in einer Tour sind 1×. Läufst du die Straße in einer neuen Tour wieder ab, sind es 2×.</p>' + syncBox() + '<h3>Sicherung</h3>' + (D ? '<p class="mute">In der Vorschau nicht verfügbar. In der App kannst du alle Touren als Datei sichern und wieder einlesen.</p>' : '<p class="mute">' + (sync ? 'Deine Daten sind auch auf den verbundenen Geräten. Was du löschst, verschwindet aber überall.' : 'Alles liegt nur auf diesem Gerät.') + ' Sichere es ab und zu als Datei.</p><div class="row">' + btn('export', 'Sichern') + '<label class="file">Einlesen<input type="file" id="imp" accept=".json,application/json"></label></div><h3>Export</h3><div class="row">' + btn('csv', 'Touren als CSV') + btn('csvs', 'Straßen als CSV') + '<label class="file">GPX einlesen<input type="file" id="gpxin" accept=".gpx,application/gpx+xml,text/xml"></label></div><p class="mute">Einzelne Touren speicherst du in der Historie als GPX.</p>');
    }
  };
  const tourItem = t => '<li><button type="button" class="item" data-a="tour" data-x="' + t.id + '"><b>' + esc(t.name) + '</b><span class="n">' + km(an(t).m) + ' km</span><span>' + day(t.start) + '</span><span>' + min(t.dur) + ', davon ' + min(an(t).giveMs) + ' verteilt</span></button></li>';
  const freq = n => { const mx = Math.max(1, ...n), N = ['noch nie', 'angefangen', '1×', '2×', '3×', '4× und mehr'], K = [COL[0], PART, COL[1], COL[2], COL[3], COL[4]]; return n.map((x, i) => '<div class="hb"><span>' + N[i] + '</span><i style="width:' + x / mx * 100 + '%;background:' + K[i] + '"></i><b>' + x + '</b></div>').join(''); };
  // Zahlen für einen Zeitraum, unabhängig vom Filter der Karte
  function summary(k) {
    const from = S.since(k, Date.now()), T = real().filter(t => t.start >= from), id = new Set(tours.filter(t => t.start >= from).map(t => t.id)), o = { n: T.length, m: 0, give: 0, giveM: 0, move: 0, streets: 0, pieces: 0, h: 0, fly: 0, repeat: 0, freq: [0, 0, 0, 0, 0, 0] };
    for (const t of T) { const a = an(t); o.m += a.m; o.give += a.giveMs; o.move += timing(t).move; for (const r of a.runs) if (r.give) o.giveM += C.length(t.pts.slice(r.a, r.b + 1)); }
    for (const s of streets) { const p = s.pcs.map(x => Object.assign({}, x)), c = id.size ? C.cover(p, [index], id) : { times: 0, done: 0, share: 0 }; o.freq[c.times ? Math.min(4, c.times) + 1 : began(c) ? 1 : 0]++; if (c.share >= .1) o.streets++; if (c.times > 1) o.repeat++; for (const x of p) if (id.size && x.n) { o.pieces++; o.h += (x.hr || 0) + (x.hl || 0); o.fly += (x.u || 0) * x.n; } }
    return o;
  }
  function streetView(s) {
    const h = past(s), l = h[h.length - 1], rt = s.pcs.reduce((n, p) => n + (p.hr || 0), 0), ty = ['Art unbekannt', 'Wohnhäuser', 'Mehrfamilienhäuser', 'Gewerbe und Sonstiges'], av = h.filter(x => x.ms > 3e4 && x.m > 30), tot = s.h;
    return btn('sback', 'Alle Straßen') + '<div style="height:12px"></div><h2>' + esc(s.name) + '</h2><p><b style="color:' + tcol(s) + '">' + (s.c.times ? times(s.c.times) : began(s.c) ? 'Angefangen' : 'Noch offen') + '</b>, ' + Math.round(s.c.share * 100) + ' % der Länge erledigt</p><div class="bar" style="margin-bottom:14px"><i style="width:' + s.c.share * 100 + '%"></i></div>' +
      '<div class="card">' + stats([[l ? day(l.t.start).replace(/ \d{4}$/, '') : '–', 'zuletzt'], [l && l.ms > 3e4 ? min(l.ms) : '–', 'letzte Dauer'], [Math.round(s.c.total) + ' m', 'Länge']], 'sm') + '</div>' +
      '<div class="card"><h3>Häuser</h3>' + (s.none ? '<p>In der Karte stehen hier keine Hausnummern.</p>' : stats([[Math.round(tot), s.est ? 'Häuser geschätzt' : 'Hausnummern'], [Math.round(Math.max(0, tot - s.c.hd)), 'noch offen'], [Math.round(s.u), 'Briefkästen ca.']], 'sm') + (s.est ? '' : '<p>' + Math.round(rt) + ' auf der einen und ' + Math.round(tot - rt) + ' auf der anderen Seite.</p><p class="mute">' + s.ty.map((n, i) => n ? n + ' ' + ty[i] : '').filter(Boolean).reverse().join(', ') + '. Gebäudeart und Briefkästen sind aus Größe und Höhe geschätzt.</p>')) + '</div>' +
      '<div class="card"><h3>Bisherige Male</h3>' + (h.length ? '<ul>' + h.map((x, i) => '<li class="row" style="padding:8px 0"><span class="grow"><b>' + (i + 1) + '. Mal</b>, ' + day(x.t.start) + '<br><span class="mute">' + (x.t.mark ? 'von Hand bestätigt' : min(x.ms) + ' verteilt, ' + Math.round(x.share * 100) + ' % der Straße' + (x.walk > 6e4 ? ', dazu ' + min(x.walk) + ' nur gelaufen' : '')) + '</span></span>' + (x.t.mark ? btn('unmark', armed === 'unmark' + x.t.id ? 'Wirklich?' : 'Entfernen', 'danger', x.t.id) : btn('tour', 'Ansehen', '', x.t.id)) + '</li>').reverse().join('') + '</ul>' + (av.length > 1 ? '<p class="mute">Im Schnitt ' + min(av.reduce((n, x) => n + x.ms, 0) / av.length) + ', zuletzt ' + (av[av.length - 1].ms < av[0].ms ? 'schneller' : 'nicht schneller') + ' als beim ersten Mal.</p>' : '') : '<p>Hier warst du noch nicht verteilen.</p>') + btn('mark', armed === 'mark' ? 'Ja, ganze Straße verteilt' : 'Von Hand als verteilt eintragen', 'big') + '</div>';
  }
  function remCard() {
    const r = rem[0]; if (!r || live) return ''; const e = r.pts[r.pts.length - 1], s = e ? streetAt(C.xy(e), 35) : null, old = Date.now() - r.head.t > 60000, g = r.runs.length && r.runs[r.runs.length - 1].give, f = r.pts.slice(-25), dt = f.length > 1 ? f[f.length - 1][2] - f[0][2] : 0, n = streets.filter(x => x.c.seen.has(r.dev)).length, p = plans.find(p => p.id === r.head.plan);
    return '<div class="card"><h3>' + (r.head.paused ? 'Anderes Gerät: pausiert' : 'Live vom anderen Gerät') + '</h3><p>' + (old ? 'Zuletzt vor ' + min(Date.now() - r.head.t) : (g ? 'Verteilt gerade' : 'Läuft nur') + (s ? ' in <b>' + esc(s.name) + '</b>' : '')) + '</p>' + stats([[km(r.head.m), 'Kilometer'], [min(r.head.ms), 'Zeit'], [min(r.head.giveMs), 'davon verteilt'], [dt && !old ? (C.length(f) / dt * 3600).toFixed(1).replace('.', ',') : '–', 'km/h gerade'], [n, n === 1 ? 'Straße' : 'Straßen'], [p && p.c ? Math.round(p.c.share * 100) + ' %' : '–', 'der Route']], 'sm') + '<div style="height:12px"></div>' + btn('watch', 'Auf der Karte zeigen') + '</div>';
  }
  const syncBox = () => '<h3>PC und Handy verbinden</h3>' + (D ? '<p class="mute">In der Vorschau nicht verfügbar.</p>' : !window.SYNC_URL ? '<p class="mute">Der Live-Abgleich ist noch nicht eingerichtet.</p>' : sync ? '<p><b id="sy">' + esc(syncMsg) + '</b></p><p>Dein Code für weitere Geräte:</p><p class="code">' + esc(set.code) + '</p><p class="mute">Gib ihn auf dem anderen Gerät in den Einstellungen ein. Wer den Code hat, sieht deine Touren und wo du gerade läufst.</p><div class="row">' + btn('unpair', armed === 'unpair' ? 'Wirklich trennen?' : 'Dieses Gerät trennen', 'danger') + '</div>' : '<p>Touren, Straßen und Routen erscheinen dann auf beiden Geräten, und am PC siehst du live, wo du läufst.</p><div class="row">' + btn('pair', 'Neuen Code erstellen', 'go big') + '</div><label for="code" style="display:block;margin-top:12px">Oder Code vom anderen Gerät</label><div class="row" style="margin-top:0"><input type="text" id="code" class="grow" style="width:auto" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH-JKLM-NPQR">' + btn('join', 'Verbinden') + '</div>');
  function render() {
    const p = $('panel'), y = p.scrollTop, vk = view + (openTour || '') + (openStreet ? openStreet.id : ''), same = p.dataset.v === vk; p.innerHTML = draw ? V.plans() : V[view](); p.dataset.v = vk; p.scrollTop = same ? y : 0;
    document.querySelectorAll('#nav button').forEach(b => b.dataset.v === view || b.dataset.v === 'menu' && ['map', 'tours', 'stats', 'more'].includes(view) && !matchMedia('(min-width:900px)').matches ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    if (live && view === 'track' && !ending) tick();
  }
  const arm = k => { if (armed === k) { armed = null; return true; } armed = k; render(); setTimeout(() => { if (armed === k) { armed = null; if (!ending) render(); } }, 4000); return false; };
  const A = {
    start: () => begin(), pocket: () => { pocket.hidden = false; }, pause, mode, end: () => { if (!live.pts.length) { if (arm('empty')) endLive().then(render); else say('Noch kein GPS-Punkt. Nochmal tippen zum Abbrechen.', 4000); return; } if (!live.paused) pause(); liveA = C.analyse(live, set.kmh); ending = true; render(); },
    back: () => { ending = false; pause(); }, save: () => finish($('nm').value.trim()), drop: () => { if (arm('drop')) endLive().then(() => { recount(); paint(); render(); }); },
    onlyplan: () => { if (!arm('onlyplan')) return; const n = streets.length; area = []; hide = []; save('area', area).catch(() => {}); save('hide', hide).catch(() => {}); touch('area'); touch('hide'); mark.clearLayers(); regroup(); recount(); paint(); render(); say((n - streets.length) + ' Straßen entfernt, ' + streets.length + ' behalten', 4000); },
    shide: x => { const s = streets.find(s => s.id == x); hide.push([s.name, s.pcs[s.pcs.length >> 1].p]); save('hide', hide).catch(() => {}); touch('hide'); mark.clearLayers(); regroup(); recount(); paint(); render(); say(s.name + ' entfernt', 2500); },
    clear: () => { if (!arm('clear')) return; for (const k of cells.keys()) { store.del('cell:' + k); touch('cell:' + k, true); } cells.clear(); hide = []; save('hide', hide).catch(() => {}); touch('hide'); area = []; save('area', area).catch(() => {}); touch('area'); regroup(); fillPlans(); recount(); paint(); render(); },
    watch: () => { const p = rem[0] && rem[0].pts; if (p && p.length) map.setView([p[p.length - 1][0], p[p.length - 1][1]], 17); },
    street: x => focusStreet(streets.find(s => s.id == x)), tour: x => { view = 'tours'; openTour = x; follow = false; paint(); fit(tours.find(t => t.id === x).pts); render(); }, tback: () => { openTour = null; paint(); render(); },
    tdel: x => { if (!arm('tdel' + x)) return; store.del('tour:' + x); touch('tour:' + x, true); tours = tours.filter(t => t.id !== x); openTour = null; rebuild(); render(); },
    flip: i => {
      if (ending) { const r = liveA.runs[i]; live.fixes.push([live.pts[r.a][2], live.pts[r.b][2], r.give ? 0 : 1]); liveA = C.analyse(live, set.kmh); liveIx = new C.Index(); liveIx.add('live', live.pts, liveA.runs); saveLive(); recount(); paint(); render(); return; }
      const t = tours.find(t => t.id === openTour), r = an(t).runs[i]; (t.fixes = t.fixes || []).push([t.pts[r.a][2], t.pts[r.b][2], r.give ? 0 : 1]); t._a = null; save('tour:' + t.id, clean(t)); touch('tour:' + t.id); learn(); rebuild(); render();
    },
    pnew: () => { draw = { name: 'Route ' + (plans.length + 1), pts: [] }; follow = false; render(); }, pundo: () => { draw.pts.pop(); paintTop(); render(); }, pcancel: () => { draw = null; paintTop(); render(); },
    psave: () => { let p = draw.id && plans.find(p => p.id === draw.id); const name = $('pn').value.trim() || draw.name; if (p) { Object.assign(p, { name, pts: draw.pts }); delete p.pcs; } else plans.push(p = { id: 'p' + Date.now(), name, pts: draw.pts, since: now() }); draw = null; touch('plan:' + p.id); openPlan = p.id; keepPlans(); }, plan: x => { follow = false; openPlan = openPlan === x ? null : x; if (openPlan) fit(plans.find(p => p.id === x).pts); paint(); render(); },
    pstart: x => { if (live) say('Es läuft schon eine Tour.', 3000); else begin(false, x); }, nnext: () => { const n = plans.find(p => p.id === live.plan).legs.length; live.nav = { i: Math.min(n, live.nav.i + 1), m: 0, p: null }; paintTop(); tickNav(); }, nprev: () => { live.nav = { i: Math.max(0, live.nav.i - 1), m: 0, p: null }; paintTop(); tickNav(); },
    sopen: () => { sug = { sides: 'auto', h: 2, loop: true, from: 'me', skip: true }; openPlan = null; paint(); render(); }, sclose: () => { sug = null; paint(); render(); }, sundo: () => { sug.sel = sug.old.pop(); resolve(); }, swhole: x => { sug.whole = x === '1'; render(); }, smove: () => { sug.move = sug.move ? false : 'start'; render(); }, emove: () => { if (sug.end) { sug.end = undefined; sug.move = false; resolve(); } else { sug.move = 'end'; render(); } },
    sskip: () => { const before = sug.sel.size, n = new Set([...sug.sel].filter(i => C.cover(C.pieces(sug.G.edges[i].pts), [index, liveIx, remIx], ids).share < .7)); if (n.size === before) { say('Auf dieser Route ist noch nichts erledigt.', 3000); return; } sug.old.push(new Set(sug.sel)); sug.sel = n; resolve(); say((before - n.size) + ' erledigte Abschnitte ausgelassen', 3000); },
    mv: x => { const [i, d] = x.split(',').map(Number), g = sug.res.legs.filter(l => l.give); if (i + d < 0 || i + d >= g.length) return; [g[i], g[i + d]] = [g[i + d], g[i]]; const r = R.arrange(R.graph(net), g, sug.start, { loop: sug.loop, end: sug.end }); const old = sug.res; sug.res = Object.assign({}, old, { legs: r.legs, m: r.m, walkM: r.walkM, s: old.s + (r.walkM - old.walkM) / R.WALK, hand: true }); paint(); render(); },
    vback: x => { const [id, i] = x.split(','), p = plans.find(p => p.id === id), v = p.old[+i], o = { t: now() }; for (const k of VKEYS) { if (p[k] !== undefined) o[k] = p[k]; if (v[k] === undefined) delete p[k]; else p[k] = v[k]; } p.old = p.old.filter(y => y !== v).concat(o).slice(-5); delete p.pcs; if (live && live.plan === id) live.nav = { i: 0, m: 0, p: null }; touch('plan:' + id); keepPlans(); say('Frühere Fassung wiederhergestellt', 3000); }, nplan: replan,
    pbest: x => { view = 'plans'; if (!net.length) { say('Die Straßen zur Route werden noch geladen …', 4000); fillPlans(); } else editPlan(x); },
    pedit: x => { const p = plans.find(p => p.id === x); if (p.legs) editPlan(x); else { draw = { id: x, name: p.name, pts: p.pts.slice() }; openPlan = null; follow = false; fit(p.pts); paintTop(); render(); } }, scalc: calc, sgo: keepSug,
    pair: () => { const c = window.Sync.newCode(); connect(c, true); }, join: () => { const c = $('code').value; if (!window.Sync.valid(c)) say('Der Code hat 16 Zeichen.', 4000); else connect(c, false); }, unpair: () => { if (arm('unpair')) { sync.stop(); sync = null; set.code = null; rem = []; save('settings', set).catch(() => {}); recount(); paint(); render(); } },
    preset: x => { plans.find(p => p.id === x).since = now(); touch('plan:' + x); keepPlans(); say('Die Route beginnt wieder bei 0 %', 3000); }, pdel: x => { if (arm('pdel' + x)) { plans = plans.filter(p => p.id !== x); touch('plan:' + x, true); keepPlans(); } }, export: exportAll, csv: csvTours, csvs: csvStreets, gpx: x => { const t = tours.find(t => t.id === x); share('tour-' + iso(t.start) + '.gpx', S.gpx(t), 'application/gpx+xml'); },
    go: x => { view = x; openTour = openStreet = null; recount(); paint(); render(); }, period: x => { period = x; render(); }, sback: () => { openStreet = null; mark.clearLayers(); render(); }, sopen2: () => { view = 'plans'; A.sopen(); },
    mark: () => { if (!arm('mark')) return; const s = openStreet, t = now(), m = { id: 'm' + t, name: s.name, start: t, end: t, dur: 0, pts: [], mark: { name: s.name, g: s.ways.map(w => w.g) } }; save('tour:' + m.id, m); tours.push(m); touch('tour:' + m.id); rebuild(); render(); say(s.name + ' als verteilt eingetragen', 3000); },
    unmark: x => { if (!arm('unmark' + x)) return; store.del('tour:' + x); touch('tour:' + x, true); tours = tours.filter(t => t.id !== x); rebuild(); render(); },
    anew: () => { draw = { area: true, name: '', pts: [] }; openStreet = null; follow = false; mark.clearLayers(); paintTop(); render(); }, asave: () => { const l = draw.pts.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]); draw = null; paintTop(); render(); loadStreets(l); }
  };
  // Straßen unter den Routen automatisch laden
  let filling = false;
  async function fillPlans() {
    if (D || filling) return; const have = new Set(cells.keys()), pts = plans.flatMap(p => planLines(p).flatMap(C.pieces).flatMap(q => [q.p, q.q])), miss = window.Tiles.along(pts).filter(t => !have.has(t.join('-'))).concat([...cells.values()].filter(c => c.v !== 2).map(c => c.k.split('-').map(Number))).slice(0, 40); if (!miss.length) return;
    filling = true;
    try { for (const c of await window.Tiles.fetchTiles(miss)) { cells.set(c.k, c); await save('cell:' + c.k, c); touch('cell:' + c.k); } regroup(); recount(); paint(); if (!draw && !ending && !(sug && !sug.res) && document.activeElement.tagName !== 'INPUT') render(); }
    catch (e) { if (navigator.onLine === false || plans.length) say('Kartendaten kommen nach, sobald Internet da ist.', 5000); }
    filling = false;
  }
  addEventListener('online', () => fillPlans());
  function keepPlans() { save('plans', plans.map(clean)).catch(() => {}); regroup(); fillPlans(); recount(); paint(); render(); }
  $('panel').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b.dataset.x); });
  $('panel').addEventListener('input', e => { if (e.target.id === 'pn') draw.name = e.target.value; if (e.target.id === 'kmh') $('kv').textContent = (+e.target.value).toLocaleString('de-DE'); });
  $('panel').addEventListener('change', e => {
    const i = e.target.id, v = e.target.value;
    if (i === 's-src') { sug.src = v; sug.from = v ? 'map' : 'me'; sug.h = v ? 0 : 2; if (v === '*') fit(streets.flatMap(s => s.pcs.map(p => p.p))); else if (v) fit(plans.find(p => p.id === v).pts); render(); return; }
    if (i.startsWith('s-')) { sug[i.slice(2)] = i === 's-loop' || i === 's-skip' ? e.target.checked : i === 's-h' ? +v : v; if (sug.res) resolve(); }
    if (i === 'filter') { filter = v; render(); }
    if (i === 'since') { set.since = +v; recount(); paint(); render(); }
    if (i === 'learn') { set.learn = e.target.checked; learn(); rebuild(); render(); }
    if (i === 'light') { set.light = e.target.checked; document.body.classList.toggle('lm', set.light); paint(); }
    if (i === 'gpxin' && e.target.files[0]) importGpx(e.target.files[0]);
    if (i === 'tracks') { set.tracks = e.target.checked; paint(); }
    if (i === 'kmh') { set.kmh = +v; tours.forEach(t => t._a = null); rebuild(); }
    if (i === 'tn') { const t = tours.find(t => t.id === openTour); t.name = v.trim() || t.name; save('tour:' + t.id, clean(t)); touch('tour:' + t.id); }
    if (i === 'imp' && e.target.files[0]) importAll(e.target.files[0]);
    if (['since', 'tracks', 'kmh', 'learn', 'light'].includes(i)) save('settings', set).catch(() => {});
  });
  $('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (draw) { say('Speichere zuerst oder brich ab.', 3000); return; } view = b.dataset.v; openTour = null; openStreet = null; mark.clearLayers(); openPlan = null; if (view !== 'plans') sug = null; recount(); paint(); render(); });
  $('load').addEventListener('click', () => loadStreets());
  $('locate').addEventListener('click', async () => {
    follow = true; if (live && lastFix) { map.setView(lastFix.p, Math.max(17, map.getZoom())); return; }
    if (D) { map.setView(D.center, 16); return; }
    say('Suche deinen Standort …'); let stop, done = false;
    const end = () => { done = true; if (stop) stop(); };
    stop = await source(g => { if (done || live) return; end(); say(''); C.setRef(g.lat); lastFix = { p: [g.lat, g.lng], acc: g.acc }; map.setView(lastFix.p, 17); paintMe(); }, m => { end(); say(m === 'denied' ? 'Standort ist nicht erlaubt. Erlaube ihn in den Einstellungen deines Handys.' : m, 7000); });
    if (done) stop();
  });
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('map'));

  async function boot() {
    let old = null;
    if (D) {
      C.setRef(50); cells.set('d', { k: 'd', w: D.ways, h: D.addr.map(a => a.slice(1)) }); $('load').hidden = true; map.setView(D.center, 16); map.fitBounds(L.latLngBounds(D.ways.flatMap(w => w.g)), { paddingTopLeft: [14, 110], paddingBottomRight: [14, 14] });
      for (const p of D.past) { const t0 = Date.now() - p.days * 864e5, f = new C.Filter(), pts = []; for (const g of D.walk(p.legs, t0)) { const q = f.add(g.lat, g.lng, g.t, g.acc); if (q) pts.push(q); } const e = pts[pts.length - 1][2]; tours.push({ id: 'd' + p.days, name: p.name, start: t0, end: e, dur: e - t0, pts }); }
      const g = n => D.ways.find(w => w.name === n).g; plans.push({ id: 'p1', name: 'Südrunde', since: Date.now() - 6 * 864e5, pts: [...g('Lindenstraße'), ...g('Am Mühlbach').slice(3), ...g('Schulstraße').slice().reverse()] });
    } else {
      try { await store.open(); for (const [k, v] of await store.all()) { if (k.startsWith('tour:')) tours.push(v); else if (k === 'plans') plans = v; else if (k.startsWith('cell:')) cells.set(v.k, v); else if (k === 'area') area = v; else if (k === 'hide') hide = v; else if (k === 'settings') Object.assign(set, v); else if (k === 'sv') sv = v; else if (k === 'live') old = v; } }
      catch (e) { say('Der Speicher ist gesperrt (privates Surfen?). Touren gehen beim Schließen verloren.'); }
      const p = tours[0] && tours[0].pts[0] || area[0] || set.view; if (p) C.setRef(p[0]);
      if (set.view) map.setView([set.view[0], set.view[1]], set.view[2]);
      if (!native && 'serviceWorker' in navigator) {
        const had = !!navigator.serviceWorker.controller; let fresh = false;
        const swap = () => { if (fresh && !live && !draw && !sug && document.activeElement.tagName !== 'INPUT') location.reload(); }; // neue Version laden, aber nie mitten in einer Tour
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { fresh = true; swap(); setInterval(swap, 5000); } });
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && r) r.update().catch(() => {}); })).catch(() => {});
      }
    }
    document.body.classList.toggle('lm', !!set.light); regroup(); rebuild(); fillPlans(); if (set.code && window.SYNC_URL && !D) connect(set.code);
    if (old && old.pts && old.pts.length) { // App wurde mitten in der Tour beendet
      live = old; live.nav = live.nav || { i: 0, m: 0, p: null }; C.setRef(old.pts[0][0]); if (!live.paused) { live.paused = true; live.pauseAt = old.pts[old.pts.length - 1][2]; }
      await begin(true); say('Deine letzte Tour ist noch da. Tippe auf „Fortsetzen“ oder „Runde beenden“.', 9000);
    } else render();
  }
  boot();
})();
