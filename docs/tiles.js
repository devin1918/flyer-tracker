// Straßen, Wege und Hausnummern aus OpenFreeMap-Vektorkacheln (OpenStreetMap-Daten), Zoomstufe 14, ca. 1,5 x 1,5 km je Kachel
(function (root) {
  'use strict';
  function decode(u,want){let p=0;const V=()=>{let r=0,s=1,b;do{b=u[p++];r+=(b&127)*s;s*=128}while(b>127);return r},D=new TextDecoder(),out={};
  const msg=(end,f)=>{while(p<end){const k=V(),t=k&7;if(t===2){const l=V(),e=p+l;f(k>>3,e,l);p=e}else if(t===0)f(k>>3,null,V());else if(t===5)p+=4;else p+=8}};
  msg(u.length,(f,e)=>{if(f!==3)return;const L={name:'',keys:[],vals:[],ft:[],extent:4096};msg(e,(f,e,l)=>{if(f===1)L.name=D.decode(u.subarray(p,e));else if(f===3)L.keys.push(D.decode(u.subarray(p,e)));else if(f===4){let v=null;msg(e,(f,e,x)=>{v=f===1?D.decode(u.subarray(p,e)):x});L.vals.push(v)}else if(f===5)L.extent=l;else if(f===2)L.ft.push([p,e])});
  if(!want.includes(L.name))return;out[L.name]={extent:L.extent,ft:L.ft.map(([a,e])=>{p=a;let tags=[],g=[],type=0;msg(e,(f,e,x)=>{if(f===2)while(p<e)tags.push(V());else if(f===3)type=x;else if(f===4)while(p<e)g.push(V())});const t={};for(let i=0;i<tags.length;i+=2)t[L.keys[tags[i]]]=L.vals[tags[i+1]];const lines=[];let x=0,y=0,c=null;for(let i=0;i<g.length;){const cmd=g[i]&7;let n=g[i++]>>3;if(cmd===7)continue;while(n--){const z=v=>v%2?-(v+1)/2:v/2;x+=z(g[i++]);y+=z(g[i++]);if(cmd===1)lines.push(c=[]);c.push([x,y])}}return{t,type,lines}})}});return out}
  const Z = 14, N = 2 ** Z, EXT = 4096;
  const ll = (x, y) => [+(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / N))) * 180 / Math.PI).toFixed(6), +(x / N * 360 - 180).toFixed(6)];
  const tile = (lat, lng) => [(lng + 180) / 360 * N, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N];
  function tiles(s, w, n, e) { const a = tile(n, w), b = tile(s, e), out = []; for (let x = Math.floor(a[0]); x <= Math.floor(b[0]); x++) for (let y = Math.floor(a[1]); y <= Math.floor(b[1]); y++) out.push([x, y]); return out; }
  // Linien am Kachelrand abschneiden, Nachbarkacheln überlappen sonst
  function clip(line) {
    const out = []; let cur = null;
    for (let i = 1; i < line.length; i++) {
      const [x0, y0] = line[i - 1], [x1, y1] = line[i], dx = x1 - x0, dy = y1 - y0; let a = 0, b = 1, ok = dx || dy;
      for (const [p, q] of [[-dx, x0], [dx, EXT - x0], [-dy, y0], [dy, EXT - y0]]) { if (!p) { if (q < 0) ok = false; } else { const r = q / p; if (p < 0) a = Math.max(a, r); else b = Math.min(b, r); } }
      if (!ok || a >= b) { cur = null; continue; }
      const A = [x0 + dx * a, y0 + dy * a], B = [x0 + dx * b, y0 + dy * b]; if (!cur || a > 0) out.push(cur = [A]); cur.push(B); if (b < 1) cur = null;
    }
    return out;
  }
  const ROAD = /^(primary|secondary|tertiary|minor|service)$/, WAY = /^(primary|secondary|tertiary|minor|service|track|path)$/;
  function parse(buf, tx, ty) {
    const t = decode(new Uint8Array(buf), ['transportation', 'transportation_name', 'housenumber', 'building', 'landuse']), w = [], h = [], seg = new Set(), key = (a, b) => a + '' < b + '' ? a + '|' + b : b + '|' + a;
    const put = (line, name, hw) => { for (const c of clip(line)) w.push({ name, hw, g: c.map(p => ll(tx + p[0] / EXT, ty + p[1] / EXT)) }); };
    for (const f of t.transportation_name ? t.transportation_name.ft : []) {
      const c = f.t.class, road = ROAD.test(c) || f.t.subclass === 'pedestrian'; if (!f.t.name || !road) continue;
      for (const l of f.lines) { for (let i = 1; i < l.length; i++) seg.add(key(l[i - 1], l[i])); put(l, f.t.name, c); }
    }
    for (const f of t.transportation ? t.transportation.ft : []) { // namenlose Verbindungswege, nur zum Durchlaufen
      if (f.type !== 2 || !WAY.test(f.t.class) || f.t.access === 'no') continue;
      for (const l of f.lines) { let cur = null; for (let i = 1; i < l.length; i++) { if (seg.has(key(l[i - 1], l[i]))) { if (cur) put(cur, '', f.t.class); cur = null; continue; } if (!cur) cur = [l[i - 1]]; cur.push(l[i]); } if (cur) put(cur, '', f.t.class); }
    }
    for (const f of t.housenumber ? t.housenumber.ft : []) for (const l of f.lines) for (const [x, y] of l) if (x >= 0 && y >= 0 && x < EXT && y < EXT) h.push([...ll(tx + x / EXT, ty + y / EXT), '', String(f.t.housenumber)]);
    return { w, h: kinds(t, h, tx, ty), v: 2 };
  }
  // Gebäudeart und Zahl der Briefkästen schätzen: aus Grundfläche je Hausnummer, Höhe und Gewerbegebieten. Echte Briefkastenzahlen stehen nicht in der Karte.
  // Art: 0 unbekannt, 1 Wohnhaus, 2 Mehrfamilienhaus, 3 Gewerbe und Sonstiges
  function kinds(t, h, tx, ty) {
    if (!h.length) return h; const k = 40075016 * Math.cos(h[0][0] * Math.PI / 180) / N / EXT, grid = new Map(), C = 128, biz = [];
    const hit = (p, l) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > p[1]) !== (l[j][1] > p[1]) && p[0] < (l[j][0] - l[i][0]) * (p[1] - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; return c; };
    for (const f of t.landuse ? t.landuse.ft : []) if (f.type === 3 && /^(commercial|industrial|retail|school|hospital)$/.test(f.t.class)) biz.push(...f.lines);
    for (const f of t.building ? t.building.ft : []) for (const l of f.lines) {
      let a = 0; for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; a += p[0] * q[1] - q[0] * p[1]; } a = a / 2 * k * k; if (a < 15) continue; // Innenhöfe zählen andersherum
      const b = { l, a, n: 0, lv: f.t.render_height > 12 ? Math.round(f.t.render_height / 7.4) : 0 }, xs = l.map(p => p[0]), ys = l.map(p => p[1]);
      for (let x = Math.floor(Math.min(...xs) / C); x <= Math.floor(Math.max(...xs) / C); x++) for (let y = Math.floor(Math.min(...ys) / C); y <= Math.floor(Math.max(...ys) / C); y++) { const g = x + ',' + y; if (!grid.has(g)) grid.set(g, []); grid.get(g).push(b); }
    }
    const at = h.map(a => { const q = tile(a[0], a[1]), p = [(q[0] - tx) * EXT, (q[1] - ty) * EXT], b = (grid.get(Math.floor(p[0] / C) + ',' + Math.floor(p[1] / C)) || []).find(b => hit(p, b.l)); if (b) b.n++; return [p, b]; });
    return h.map((a, i) => { const [p, b] = at[i]; let ty = 0, u = 1; if (b) { const s = b.a / b.n; if (s > 450 || biz.some(l => hit(p, l))) ty = 3; else if (s > 240 || b.lv > 2 && s > 110) { ty = 2; u = Math.max(2, Math.min(30, Math.round(s * .75 * (b.lv || 2) / 75))); } else ty = 1; } return [...a, ty, u]; });
  }
  const along = pts => [...new Map(pts.map(p => tile(p[0], p[1]).map(Math.floor)).map(t => [t + '', t])).values()];
  const load = (s, w, n, e) => fetchTiles(tiles(s, w, n, e));
  async function fetchTiles(list) {
    const get = async u => { for (let i = 0; ; i++) try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('Fehler ' + r.status); return r; } catch (x) { if (i === 2) throw x; await new Promise(r => setTimeout(r, 800)); } };
    const url = (await (await get('https://tiles.openfreemap.org/planet')).json()).tiles[0];
    return Promise.all(list.map(async ([x, y]) => ({ k: x + '-' + y, ...parse(await (await get(url.replace('{z}', Z).replace('{x}', x).replace('{y}', y))).arrayBuffer(), x, y) })));
  }
  const api = { load, fetchTiles, along, tiles, parse, clip };
  if (typeof module !== 'undefined') module.exports = api; else root.Tiles = api;
})(typeof self !== 'undefined' ? self : this);
