// Graphing trafik interface MikroTik (gaya MRTG): baca counter byte tiap 30 detik, simpan rata-rata.
//   d = 24 jam (per 5 menit), w = 7 hari (per 30 menit), m = 30 hari (per 2 jam)
'use strict';
const fs = require('fs');
const { RouterOS } = require('./routeros');
const RES = { d: { step: 300e3, keep: 86400e3 }, w: { step: 1800e3, keep: 7 * 86400e3 }, m: { step: 7200e3, keep: 30 * 86400e3 } };
const EVERY = 30e3;

function makeGraph({ file, getSel, getRouter }) {
  let db = {}; try { db = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) {}
  const last = new Map(), live = new Map(), conns = new Map(); let dirty = false, busy = false;
  const key = (s) => s.routerId + '|' + s.name;
  const save = () => { if (!dirty) return; dirty = false; try { fs.writeFileSync(file + '.tmp', JSON.stringify(db)); fs.renameSync(file + '.tmp', file); } catch (e) { dirty = true; } };

  // tambah pemakaian (byte) selama ms milidetik ke tiap resolusi
  function add(k, t, rx, tx, ms) {
    const e = db[k] || (db[k] = { d: [], w: [], m: [], a: {} });
    for (const r in RES) {
      const b = Math.floor(t / RES[r].step) * RES[r].step; let a = e.a[r];
      if (!a || a.b !== b) { if (a && a.ms) e[r].push([a.b, Math.round(a.rx * 8000 / a.ms), Math.round(a.tx * 8000 / a.ms)]); a = e.a[r] = { b, rx: 0, tx: 0, ms: 0 }; const cut = t - RES[r].keep - RES[r].step; while (e[r].length && e[r][0][0] < cut) e[r].shift(); }
      a.rx += rx; a.tx += tx; a.ms += ms;
    }
    dirty = true;
  }
  function sample(k, t, rx, tx, up) {
    const p = last.get(k); last.set(k, { t, rx, tx });
    if (!p) { live.set(k, { t, up }); return; }
    const ms = t - p.t, dr = rx - p.rx, dt = tx - p.tx;
    if (ms <= 0 || ms > 300e3 || dr < 0 || dt < 0) { live.set(k, { t, up }); return; } // router reboot / counter reset / lama putus
    live.set(k, { t, up, rx: Math.round(dr * 8000 / ms), tx: Math.round(dt * 8000 / ms) }); add(k, t, dr, dt, ms);
  }
  async function readRouter(r, names) {
    let api = conns.get(r.id);
    const sig = [r.host, r.port, r.user, r.password, r.ssl].join('|');
    if (api && (!api.connected || api.sig !== sig)) { api.close(); api = null; }
    if (!api) { api = new RouterOS({ host: r.host, port: r.port, user: r.user, password: r.password, ssl: r.ssl }); api.sig = sig; await api.connect(); conns.set(r.id, api); }
    try {
      const rows = await api.print('/interface/print', ['=.proplist=name,running,rx-byte,tx-byte'], 12000); const t = Date.now();
      for (const n of names) { const x = rows.find((y) => y.name === n); if (x) sample(r.id + '|' + n, t, +x['rx-byte'] || 0, +x['tx-byte'] || 0, x.running === 'true'); else live.set(r.id + '|' + n, { t, err: 'Interface tidak ditemukan' }); }
    } catch (e) { api.close(); conns.delete(r.id); throw e; }
  }
  async function tick() {
    if (busy) return; busy = true;
    try {
      const by = {}; for (const s of getSel()) (by[s.routerId] = by[s.routerId] || []).push(s.name);
      for (const [id, a] of conns) if (!by[id]) { a.close(); conns.delete(id); }
      await Promise.all(Object.keys(by).map(async (id) => {
        const r = getRouter(id); if (!r || r.demo) return;
        try { await readRouter(r, by[id]); } catch (e) { for (const n of by[id]) live.set(id + '|' + n, { t: Date.now(), err: e.message }); }
      }));
    } finally { busy = false; }
  }
  // interface yang tidak dipilih lagi: riwayatnya dibuang setelah 30 hari tanpa data
  function prune() { const cut = Date.now() - RES.m.keep; for (const k in db) if (((db[k].a.m || {}).b || 0) < cut) { delete db[k]; dirty = true; } }

  function demo(k, range) {
    const { step, keep } = RES[range], now = Date.now(), out = []; let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 997;
    for (let t = Math.floor((now - keep) / step) * step; t <= now - step; t += step) { const d = new Date(t), x = d.getHours() + d.getMinutes() / 60; const day = 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin((x - 6) / 24 * Math.PI * 1.25)), 1.4); const n = Math.abs(Math.sin(t / step * 12.9898 + h) * 43758.5453) % 1; const v = (180 + h % 160) * day * (0.86 + n * 0.28) * 1e6; out.push([t, Math.round(v), Math.round(v * (0.13 + n * 0.05))]); }
    return out;
  }
  function get(s, range) {
    const R = RES[range], k = key(s), r = getRouter(s.routerId);
    if (r && r.demo) { const pts = demo(k, range), z = pts[pts.length - 1]; return { ...s, pts, live: { t: Date.now(), up: true, rx: z[1], tx: z[2] }, demo: true }; }
    const e = db[k], cut = Date.now() - R.keep; const pts = e ? e[range].filter((p) => p[0] >= cut) : [];
    const a = e && e.a[range]; if (a && a.ms && a.b >= cut) pts.push([a.b, Math.round(a.rx * 8000 / a.ms), Math.round(a.tx * 8000 / a.ms)]);
    return { ...s, pts, live: live.get(k) || null };
  }
  const start = () => { setInterval(tick, EVERY); setTimeout(tick, 4000); setInterval(save, 300e3); setInterval(prune, 3600e3); process.on('exit', save); };
  return { start, tick, get, save, _sample: sample, RES };
}
module.exports = { makeGraph };
