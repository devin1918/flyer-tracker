// Zeiträume, Diagrammdaten und Dateiformate (GPX, CSV), ohne Oberfläche
(function (root) {
  'use strict';
  const day0 = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
  // Beginn des Zeitraums: heute, diese Woche (ab Montag), dieser Monat, dieses Jahr, alles
  function since(k, now) { const d = day0(now); if (k === 'week') d.setDate(d.getDate() - (d.getDay() + 6) % 7); else if (k === 'month') d.setDate(1); else if (k === 'year') d.setMonth(0, 1); else if (k === 'all') return 0; return +d; }
  // Balken: je Tag (Woche, Monat) oder je Monat (Jahr, alles)
  function buckets(k, now, items) {
    const out = [], from = new Date(since(k, now)), end = new Date(now);
    if (k === 'today') return [];
    if (k === 'week' || k === 'month') { const n = k === 'week' ? 7 : new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate(); for (let i = 0; i < n; i++) { const d = new Date(from); d.setDate(d.getDate() + i); out.push({ t: +d, label: k === 'week' ? d.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2) : String(d.getDate()), long: d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }) }); } }
    else { let d = k === 'year' ? from : new Date(Math.max(+new Date(end.getFullYear() - 1, end.getMonth() + 1, 1), 0)); const last = k === 'year' ? 12 : 12; d = new Date(d.getFullYear(), d.getMonth(), 1); for (let i = 0; i < last; i++) { const e = new Date(d.getFullYear(), d.getMonth() + i, 1); out.push({ t: +e, label: e.toLocaleDateString('de-DE', { month: 'short' }).slice(0, 3), long: e.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) }); } }
    out.forEach((b, i) => { const e = i + 1 < out.length ? out[i + 1].t : Infinity; b.m = b.ms = b.n = 0; for (const x of items) if (x.t >= b.t && x.t < e) { b.m += x.m; b.ms += x.ms; b.n++; } });
    return out;
  }
  const xml = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  function gpx(t) {
    let s = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Flyer-Tracker" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>' + xml(t.name) + '</name><trkseg>\n';
    t.pts.forEach((p, i) => { if (p[4] && i) s += '</trkseg><trkseg>\n'; s += '<trkpt lat="' + p[0].toFixed(6) + '" lon="' + p[1].toFixed(6) + '">' + (p[5] !== undefined && p[5] !== null ? '<ele>' + p[5] + '</ele>' : '') + '<time>' + new Date(p[2]).toISOString() + '</time></trkpt>\n'; });
    return s + '</trkseg></trk>\n</gpx>\n';
  }
  // Liefert {name, pts:[lat,lng,zeit|null,lücke,höhe]}
  function parseGpx(txt) {
    const un = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim(), pts = [];
    if (!/<gpx[\s>]/i.test(txt)) throw new Error('Das ist keine GPX-Datei');
    const take = (s, tag) => { const re = new RegExp('<' + tag + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + tag + '>)', 'g'); let m, first = true; while ((m = re.exec(s))) { const la = /\blat\s*=\s*["']([-\d.]+)/.exec(m[1]), lo = /\blon\s*=\s*["']([-\d.]+)/.exec(m[1]); if (!la || !lo) continue; const t = /<time>([^<]+)/.exec(m[2] || ''), e = /<ele>([-\d.]+)/.exec(m[2] || ''), a = +la[1], b = +lo[1], ms = t ? Date.parse(t[1]) : NaN; if (!(Math.abs(a) <= 90 && Math.abs(b) <= 180)) continue; pts.push([a, b, isNaN(ms) ? null : ms, first && pts.length ? 1 : 0, e ? +e[1] : null]); first = false; } };
    const segs = txt.match(/<trkseg\b[\s\S]*?<\/trkseg>/g); if (segs) segs.forEach(s => take(s, 'trkpt')); if (!pts.length) take(txt, 'rtept'); if (pts.length < 2) throw new Error('In der Datei ist keine Strecke');
    const n = /<(?:trk|rte|metadata)\b[^>]*>\s*<name>([\s\S]*?)<\/name>/.exec(txt); return { name: n ? un(n[1]).slice(0, 80) : 'GPX-Route', pts };
  }
  // Semikolon und BOM, damit Excel auf Deutsch die Datei direkt richtig öffnet; Formeln am Zellanfang entschärfen
  const csv = rows => '\ufeff' + rows.map(r => r.map(c => { let s = typeof c === 'number' ? String(c).replace('.', ',') : String(c); if (typeof c !== 'number' && /^[=+\-@\t]/.test(s)) s = "'" + s; return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';')).join('\r\n') + '\r\n';
  const api = { since, buckets, gpx, parseGpx, csv };
  if (typeof module !== 'undefined') module.exports = api; else root.Stats = api;
})(typeof self !== 'undefined' ? self : this);
