// Update online: cek versi terbaru di website resmi, download lewat HTTPS, cocokkan sha256, baru dipasang (atas klik admin).
'use strict';
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const vm = require('vm');
const Module = require('module');
const { readZip } = require('./updater');
const BASE = (process.env.NMS_UPDATE_URL || 'https://nmsmonitor.my.id').replace(/\/+$/, '');

const num = (v) => String(v || '').replace(/^v/, '').split('.').map((x) => +x || 0);
const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

function get(path, max, timeout) {
  return new Promise((ok, no) => {
    const u = new URL(BASE + path); const lokal = ['127.0.0.1', 'localhost'].includes(u.hostname);
    if (u.protocol !== 'https:' && !lokal) return no(new Error('Alamat update harus HTTPS'));
    const req = (u.protocol === 'https:' ? https : http).get(u, { timeout, headers: { 'User-Agent': 'nms-monitor-network', Accept: '*/*' } }, (r) => {
      if (r.statusCode !== 200) { r.resume(); return no(new Error(r.statusCode === 404 ? 'Website belum menyediakan update otomatis' : 'Website menjawab HTTP ' + r.statusCode)); }
      const a = []; let n = 0; r.on('data', (c) => { n += c.length; if (n > max) req.destroy(new Error('File terlalu besar')); else a.push(c); });
      r.on('end', () => r.complete ? ok(Buffer.concat(a)) : no(new Error('Download terputus'))); r.on('error', no);
    });
    const all = setTimeout(() => req.destroy(new Error('Waktu habis')), timeout * 6); req.on('close', () => clearTimeout(all));
    req.on('timeout', () => req.destroy(new Error('Waktu habis'))); req.on('error', (e) => no(new Error(/ENOTFOUND|EAI_AGAIN|ECONN|ENETUNREACH/.test(e.code) ? 'Website tidak bisa dihubungi. Cek internet STB.' : /CERT|SSL|TLS/i.test(e.code + e.message) ? 'HTTPS website bermasalah: ' + e.message : e.message)));
  });
}

let cache = { at: 0, v: null, err: '' };
async function check(current, force) {
  if (force ? Date.now() - cache.at > 5000 : Date.now() - cache.at > (cache.err ? 300e3 : 1800e3)) {
    try {
      let j; try { j = JSON.parse((await get('/upgrade.json', 65536, 12000)).toString('utf8')); } catch (e) { throw e instanceof SyntaxError ? new Error('Website belum menyediakan update otomatis') : e; }
      if (!/^\d+\.\d+\.\d+$/.test(j.version || '') || !/^[0-9a-f]{64}$/.test(j.sha256 || '')) throw new Error('Data update di website tidak valid');
      cache = { at: Date.now(), err: '', v: { version: j.version, sha256: j.sha256, size: +j.size || 0, date: +j.date || 0, notes: String(j.notes || '').slice(0, 4000) } };
    } catch (e) { cache = { at: Date.now(), err: e.message, v: cache.v }; }
  }
  const v = cache.v;
  return { current, site: BASE, error: cache.err, latest: v ? v.version : '', available: !!(v && newer(v.version, current)), size: v ? v.size : 0, date: v ? v.date : 0, notes: v ? v.notes : '' };
}
// pastikan isi ZIP utuh: versi sesuai & semua kode bisa dibaca
function verify(buf, version) {
  const files = readZip(buf).filter((e) => !e.dir); const s = files.find((f) => f.name === 'server.js'); if (!s) throw new Error('Isi update tidak valid');
  const m = s.data.toString('utf8').match(/^const APP_VERSION = '([\d.]+)'/m); if (!m || m[1] !== version) throw new Error('Versi di dalam file tidak sesuai');
  for (const f of files) if (/^(server|lib\/[\w-]+)\.js$/.test(f.name)) new vm.Script(Module.wrap(f.data.toString('utf8').replace(/^#!.*/, '')), { filename: f.name });
}
async function download(current) {
  const c = await check(current, true); if (c.error) throw new Error(c.error); if (!c.available) throw new Error('Aplikasi sudah versi terbaru');
  const want = cache.v; const buf = await get('/download/update', 60 * 1024 * 1024, 60000);
  if (crypto.createHash('sha256').update(buf).digest('hex') !== want.sha256) throw new Error('File update tidak cocok dengan data website. Coba lagi beberapa menit lagi.');
  verify(buf, want.version); return { buf, version: want.version };
}
module.exports = { check, download, newer, BASE };
