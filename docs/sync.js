// Live-Abgleich über Firebase (REST + EventSource), Ende-zu-Ende verschlüsselt mit einem Schlüssel aus dem Kopplungs-Code.
(function (root) {
  'use strict';
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', enc = new TextEncoder(), dec = new TextDecoder();
  const norm = c => c.toUpperCase().replace(/O/g, '0').replace(/[^A-Z0-9]/g, '');
  const newCode = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => ABC[x & 31]).join('').replace(/(.{4})(?=.)/g, '$1-');
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const pipe = async (u, S) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(S)).arrayBuffer());

  class Sync {
    // o: url, code, device, versions {key: ms, negativ = gelöscht}, get(key), put(key, wert), del(key), live(karte), status(text, ok)
    constructor(o) { Object.assign(this, o); this.url = o.url.replace(/\/+$/, ''); this.idx = {}; this.ready = false; this.busy = false; this.again = false; this.tree = {}; this.cache = new Map(); this.sent = 0; this.seq = 0; this.fresh = false; }
    async init() {
      const h = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(norm(this.code) + t)));
      this.room = [...await h('|raum')].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 40);
      this.key = await crypto.subtle.importKey('raw', await h('|schluessel'), 'AES-GCM', false, ['encrypt', 'decrypt']); return this;
    }
    async seal(v) { let u = enc.encode(JSON.stringify(v)), z = 0; if (u.length > 500 && root.CompressionStream) { u = await pipe(u, new CompressionStream('gzip')); z = 1; } const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, u)), r = new Uint8Array(13 + c.length); r[0] = z; r.set(iv, 1); r.set(c, 13); return b64(r); }
    async open(s) { const r = un64(s); let u = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.subarray(1, 13) }, this.key, r.subarray(13))); if (r[0]) u = await pipe(u, new DecompressionStream('gzip')); return JSON.parse(dec.decode(u)); }
    path(p) { return this.url + '/rooms/' + this.room + '/' + p + '.json'; }
    async req(method, p, body) {
      if (this.http) { const r = await this.http({ method, url: this.path(p), headers: { 'Content-Type': 'application/json' }, data: body === undefined ? undefined : JSON.stringify(body) }); if (r.status >= 400) throw new Error('Fehler ' + r.status); return r.data; }
      const r = await fetch(this.path(p), { method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('Fehler ' + r.status); return r.json();
    }
    async exists() { return (await this.req('GET', 'idx/_')) !== null; }
    create() { return this.req('PUT', 'idx/_', 1); }

    start() { this.stopped = false; this.listen(); this.timer = setInterval(() => { if (Date.now() - this.beat > 75000) this.listen(); }, 15000); }
    stop() { this.stopped = true; clearInterval(this.timer); clearTimeout(this.retry); for (const e of this.es || []) e.close(); this.es = []; }
    listen() {
      for (const e of this.es || []) e.close(); clearTimeout(this.retry); this.beat = Date.now(); if (this.stopped) return;
      this.es = [['idx', (p, d) => { if (p === '/') this.idx = d || {}; else if (d === null) delete this.idx[p.slice(1)]; else this.idx[p.slice(1)] = d; this.ready = true; this.status('Verbunden', true); this.reconcile(); }], ['live', (p, d) => this.onLive(p, d)]].map(([n, f]) => {
        const es = new EventSource(this.path(n)), on = e => { this.beat = Date.now(); const m = JSON.parse(e.data); if (e.type === 'patch') for (const k in m.data) f((m.path === '/' ? '' : m.path) + '/' + k, m.data[k]); else f(m.path, m.data); };
        es.addEventListener('put', on); es.addEventListener('patch', on); es.addEventListener('keep-alive', () => { this.beat = Date.now(); });
        es.onerror = () => { if (this.stopped) return; this.ready = false; this.status('Keine Verbindung, wird nachgeholt', false); if (es.readyState === 2) { clearTimeout(this.retry); this.retry = setTimeout(() => this.listen(), 5000); } };
        return es;
      });
    }
    // Neueste Fassung gewinnt, in beide Richtungen
    async reconcile() {
      if (!this.ready || this.stopped) return; if (this.busy) { this.again = true; return; } this.busy = true;
      try {
        do {
          this.again = false;
          for (const k of new Set([...Object.keys(this.idx), ...Object.keys(this.versions)])) {
            if (k === '_' || this.stopped) continue; const r = this.idx[k] || 0, l = this.versions[k] || 0;
            if (Math.abs(r) > Math.abs(l)) {
              if (r < 0) await this.del(k, r); else { const c = await this.req('GET', 'items/' + k); if (c === null) continue; await this.put(k, await this.open(c), r); }
            } else if (Math.abs(l) > Math.abs(r)) {
              if (l < 0) await this.req('DELETE', 'items/' + k); else { const v = await this.get(k); if (v === undefined) continue; await this.req('PUT', 'items/' + k, await this.seal(v)); }
              await this.req('PUT', 'idx/' + k, l); this.idx[k] = l;
            }
          }
        } while (this.again);
      } catch (e) { this.status('Abgleich wartet: ' + e.message, false); clearTimeout(this.later); this.later = setTimeout(() => this.reconcile(), 10000); }
      this.busy = false;
    }

    // Laufende Tour senden: nur die neuen Punkte
    async sendLive(pts, head) {
      if (this.stopped || this.sending) return; this.sending = true;
      try {
        if (!this.fresh) { await this.req('DELETE', 'live/' + this.device); this.fresh = true; this.sent = this.seq = 0; }
        const n = pts.length; if (n > this.sent) { await this.req('PUT', 'live/' + this.device + '/p/' + String(this.seq).padStart(6, '0'), await this.seal(pts.slice(this.sent, n).map(p => [+p[0].toFixed(6), +p[1].toFixed(6), p[2], p[3], p[4]]))); this.sent = n; this.seq++; }
        await this.req('PUT', 'live/' + this.device + '/h', await this.seal(head));
      } catch (e) { /* beim nächsten Mal wieder */ }
      this.sending = false;
    }
    async endLive() { for (let i = 0; i < 40 && this.sending; i++) await new Promise(r => setTimeout(r, 100)); this.fresh = false; try { await this.req('DELETE', 'live/' + this.device); } catch (e) { /* veraltet nach kurzer Zeit von selbst */ } }
    onLive(p, d) {
      const k = p.split('/').filter(Boolean); if (!k.length) this.tree = d || {}; else { let t = this.tree; for (const x of k.slice(0, -1)) t = t[x] = t[x] || {}; if (d === null) delete t[k[k.length - 1]]; else t[k[k.length - 1]] = d; }
      this.chain = (this.chain || Promise.resolve()).then(() => this.emit()).catch(() => {});
    }
    async emit() {
      const out = [], get = async s => { if (!this.cache.has(s)) this.cache.set(s, await this.open(s)); return this.cache.get(s); };
      for (const [dev, t] of Object.entries(this.tree)) { if (dev === this.device || !t || !t.h) continue; const pts = []; for (const c of Object.entries(t.p || {}).sort((a, b) => a[0] < b[0] ? -1 : 1)) pts.push(...await get(c[1])); out.push({ dev, head: await this.open(t.h), pts }); }
      if (!out.length) this.cache.clear(); this.live(out);
    }
  }
  root.Sync = Sync; Sync.newCode = newCode; Sync.valid = c => norm(c).length === 16;
})(typeof self !== 'undefined' ? self : this);
