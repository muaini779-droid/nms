// Remote ONU: buka web router/ONU pelanggan lewat subdomain (mis. Cloudflare Tunnel) tanpa IP publik.
// Alur: aplikasi minta tiket (harus login) -> browser buka https://remote.domain/__nms/open?t=TIKET
// -> cookie sesi -> semua permintaan di subdomain itu diteruskan ke 1 IP pelanggan. Tanpa dependency luar.
'use strict';
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const crypto = require('crypto');

const COOKIE = 'nms_remote';
const TICKET_MS = 60 * 1000;            // tiket sekali pakai, 1 menit
const IDLE_MS = 2 * 3600 * 1000;        // sesi mati kalau 2 jam tidak dipakai
const MAX_REWRITE = 8 * 1024 * 1024;
const MAX_CHUNKED = 40 * 1024 * 1024;
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
// clear-site-data WAJIB dibuang: bisa menghapus login NMS yang satu domain
const DROP_RES = new Set(['strict-transport-security', 'alt-svc', 'clear-site-data', 'public-key-pins', 'cache-control', 'expires', 'pragma', 'etag', 'last-modified', 'set-cookie', 'location', 'content-length']);
const DROP_REQ = /^(cf-|x-forwarded-|x-real-ip$|cdn-loop$|forwarded$|true-client-ip$|if-none-match$|if-modified-since$|accept-encoding$|cookie$|host$|content-length$|sec-fetch-|upgrade-insecure-requests$)/;
// perangkat lama: sertifikat sendiri & TLS jadul
const TLS_LAMA = { rejectUnauthorized: false, minVersion: 'TLSv1', ciphers: 'DEFAULT@SECLEVEL=0', servername: '', secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT };
const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseUrl(s) {
  s = String(s || '').trim(); if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); if (!u.hostname || u.username) return null; return { origin: u.origin, host: u.host.toLowerCase(), hostname: u.hostname.toLowerCase(), secure: u.protocol === 'https:' }; } catch (e) { return null; }
}
function page(res, code, title, text, extra) {
  const b = Buffer.from(`<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)}</title></head><body style="font-family:sans-serif;background:#0b1020;color:#e8ecf8;margin:0;padding:32px 20px;line-height:1.55"><h2 style="margin:0 0 12px">${h(title)}</h2><p>${h(text)}</p>${extra || ''}</body></html>`);
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store, no-transform' });
  res.end(b);
}

// getUrl(): alamat subdomain; isValid(owner): sesi login NMS pemilik masih berlaku & masih punya izin
function makeRemote({ getUrl, isValid }) {
  const tickets = new Map(), sess = new Map();
  const sweep = () => { const n = Date.now(); for (const [k, v] of tickets) if (v.exp < n) tickets.delete(k); for (const [k, v] of sess) if (v.last + IDLE_MS < n) sess.delete(k); };
  setInterval(sweep, 60000).unref();

  function isRemoteHost(req) { const u = parseUrl(getUrl()); return !!u && String(req.headers.host || '').toLowerCase() === u.host; }

  function ticket(target, owner) {
    const u = parseUrl(getUrl()); if (!u) throw new Error('Domain remote belum diisi');
    sweep(); const t = crypto.randomBytes(24).toString('hex');
    tickets.set(t, { target: { ...target }, owner, exp: Date.now() + TICKET_MS });
    return u.origin + '/__nms/open?t=' + t;
  }

  const cookies = (req) => String(req.headers.cookie || '').split(/;\s*/).filter(Boolean);
  function find(req) {
    const c = cookies(req).find((x) => x.startsWith(COOKIE + '=')); if (!c) return null;
    const s = sess.get(c.slice(COOKIE.length + 1)); if (!s) return null;
    if (s.last + IDLE_MS < Date.now() || !isValid(s.owner)) return null;
    s.last = Date.now(); return s;
  }

  function open(req, res, pub) {
    const t = new URL(req.url, 'http://x').searchParams.get('t') || '';
    const k = tickets.get(t); tickets.delete(t);
    if (!k || k.exp < Date.now() || !isValid(k.owner)) return page(res, 403, 'Tautan sudah tidak berlaku', 'Kembali ke aplikasi NMS, lalu tekan Buka Router lagi.');
    const id = crypto.randomBytes(24).toString('hex');
    sess.set(id, { target: k.target, owner: k.owner, last: Date.now() });
    // bersihkan cookie ONU sebelumnya supaya login pelanggan lain tidak terbawa
    const set = cookies(req).map((c) => c.split('=')[0].trim()).filter((n) => n && n !== COOKIE).map((n) => `${n}=; Path=/; Max-Age=0`);
    set.push(`${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax${pub.secure ? '; Secure' : ''}`);
    res.writeHead(302, { Location: '/', 'Set-Cookie': set, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end();
  }

  function fixLocation(loc, tg) {
    if (!/^(https?:)?\/\//i.test(loc)) return loc;
    let u; try { u = new URL(loc, (tg.https ? 'https://' : 'http://') + tg.ip); } catch (e) { return '/'; }
    // ONU pindah http <-> https / port lain: ikuti, tapi tetap di IP pelanggan yang sama
    if (u.hostname === tg.ip) { tg.https = u.protocol === 'https:'; tg.port = +u.port || (tg.https ? 443 : 80); }
    return (u.pathname + u.search + u.hash).replace(/^\/{2,}/, '/');
  }

  function readAll(stream, max) {
    return new Promise((ok, no) => { const a = []; let n = 0; stream.on('data', (c) => { n += c.length; if (n > max) { no(new Error('Data terlalu besar')); stream.destroy(); } else a.push(c); }); stream.on('end', () => ok(Buffer.concat(a))); stream.on('error', no); stream.on('aborted', () => no(new Error('Koneksi terputus'))); });
  }

  async function forward(req, res, s, pub) {
    const tg = s.target;
    const def = tg.port === (tg.https ? 443 : 80);
    const host = tg.ip + (def ? '' : ':' + tg.port), origin = (tg.https ? 'https://' : 'http://') + host;
    const headers = { Host: host };
    for (const [k, v] of Object.entries(req.headers)) {
      if (HOP.has(k) || DROP_REQ.test(k)) continue;
      headers[k] = (k === 'origin' || k === 'referer') ? String(v).split(pub.origin).join(origin) : v;
    }
    const ck = cookies(req).filter((c) => !c.startsWith(COOKIE + '=')); if (ck.length) headers.cookie = ck.join('; ');
    headers['accept-encoding'] = 'identity';
    // web ONU lama banyak yang tidak paham chunked: selalu kirim Content-Length
    let body = null;
    if (req.headers['content-length'] !== undefined) headers['content-length'] = req.headers['content-length'];
    else if (req.headers['transfer-encoding']) { body = await readAll(req, MAX_CHUNKED); headers['content-length'] = body.length; }

    const opt = { host: tg.ip, port: tg.port, method: req.method, path: req.url, headers, agent: false, insecureHTTPParser: true, timeout: 60000 };
    if (tg.https) Object.assign(opt, TLS_LAMA);
    let failed = false;
    const fail = (why) => {
      if (failed) return; failed = true;
      if (res.headersSent) return res.destroy();
      page(res, 502, 'Router pelanggan tidak bisa dibuka', `STB tidak mendapat jawaban dari ${origin} (${why}).`, '<p>Kemungkinan: pelanggan offline, akses web dari sisi WAN di ONU mati, port salah, atau STB belum punya rute ke IP itu.</p><p><a href="/" style="color:#5ef2c0">Coba lagi</a></p>');
    };
    const up = (tg.https ? https : http).request(opt, async (r) => {
      try {
        const out = {};
        for (const [k, v] of Object.entries(r.headers)) if (!HOP.has(k) && !DROP_RES.has(k)) out[k] = v;
        // URL sama dipakai semua ONU: jangan sampai file ONU lain tersimpan di cache HP / Cloudflare
        out['cache-control'] = 'no-store, no-transform';
        if (r.headers.location) out.location = fixLocation(r.headers.location, tg);
        const sc = (r.headers['set-cookie'] || []).filter((c) => !c.trim().startsWith(COOKIE + '=')).map((c) => c.replace(/;\s*domain=[^;]*/ig, ''));
        if (sc.length) out['set-cookie'] = sc;
        const type = String(r.headers['content-type'] || '');
        const len = +r.headers['content-length'] || 0;
        const noBody = req.method === 'HEAD' || r.statusCode === 204 || r.statusCode === 304;
        if (!noBody && len <= MAX_REWRITE && (/html|javascript|css|json|xml/i.test(type) || (!type && /(\/|\.html?|\.js|\.asp|\.cgi|\.gch|\.lua)(\?|$)/i.test(req.url)))) {
          let b = await readAll(r, MAX_REWRITE * 2);
          const enc = String(r.headers['content-encoding'] || '').toLowerCase();
          const o = { maxOutputLength: MAX_REWRITE * 4 }; let plain = !enc || enc === 'identity';
          if (/gzip/.test(enc)) { b = zlib.gunzipSync(b, o); plain = true; } else if (enc === 'deflate') { try { b = zlib.inflateSync(b, o); } catch (e) { b = zlib.inflateRawSync(b, o); } plain = true; }
          if (plain) {
            delete out['content-encoding'];
            const t = b.toString('latin1'); // latin1 = byte asli tidak berubah
            if (t.includes(tg.ip)) b = Buffer.from(t.replace(new RegExp('wss?://' + reEsc(tg.ip) + '(?::\\d+)?(?![\\d.])', 'gi'), pub.origin.replace(/^http/, 'ws')).replace(new RegExp('https?://' + reEsc(tg.ip) + '(?::\\d+)?(?![\\d.])', 'gi'), pub.origin), 'latin1');
          }
          out['content-length'] = b.length;
          res.writeHead(r.statusCode, out); return res.end(b);
        }
        if (r.headers['content-length'] !== undefined) out['content-length'] = r.headers['content-length'];
        res.writeHead(r.statusCode, out);
        if (noBody) { r.resume(); return res.end(); }
        r.on('error', () => res.destroy()); r.on('aborted', () => res.destroy()); r.pipe(res);
      } catch (e) { r.destroy(); fail(e.message); }
    });
    up.on('timeout', () => up.destroy(new Error('waktu habis')));
    up.on('error', (e) => fail(e.code || e.message));
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    if (body) up.end(body); else req.pipe(up);
  }

  // WebSocket: dipakai NAS, CCTV, Proxmox, CasaOS
  function upgrade(req, sock, head) {
    const pub = parseUrl(getUrl()), s = find(req);
    if (!s || !req.url.startsWith('/') || (req.headers.origin && req.headers.origin !== pub.origin)) return sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    const tg = s.target, host = tg.ip + (tg.port === (tg.https ? 443 : 80) ? '' : ':' + tg.port), headers = { Host: host };
    for (const [k, v] of Object.entries(req.headers)) if (!DROP_REQ.test(k) && !/^(keep-alive|proxy-)/.test(k)) headers[k] = v;
    if (headers.origin) headers.origin = (tg.https ? 'https://' : 'http://') + host;
    const ck = cookies(req).filter((c) => !c.startsWith(COOKIE + '=')); if (ck.length) headers.cookie = ck.join('; ');
    const up = (tg.https ? https : http).request({ host: tg.ip, port: tg.port, method: 'GET', path: req.url, headers, agent: false, timeout: 20000, ...(tg.https ? TLS_LAMA : {}) });
    const bye = () => { up.destroy(); sock.destroy(); };
    up.on('error', bye); up.on('timeout', bye); sock.on('close', () => up.destroy());
    up.on('response', (r) => { r.resume(); sock.end('HTTP/1.1 ' + (r.statusCode || 502) + ' Ditolak\r\nConnection: close\r\n\r\n'); });
    up.on('upgrade', (r, us, uh) => {
      us.setTimeout(0); sock.setTimeout(0); us.on('error', bye); sock.on('error', bye); us.on('close', bye);
      const h2 = []; for (let i = 0; i < r.rawHeaders.length; i += 2) if (!/^(set-cookie|strict-transport-security|clear-site-data)$/i.test(r.rawHeaders[i])) h2.push(r.rawHeaders[i] + ': ' + r.rawHeaders[i + 1]);
      sock.write('HTTP/1.1 101 Switching Protocols\r\n' + h2.join('\r\n') + '\r\n\r\n'); if (uh.length) sock.write(uh); if (head.length) us.write(head);
      const alive = setInterval(() => { if (!isValid(s.owner)) bye(); else s.last = Date.now(); }, 30000); us.on('close', () => clearInterval(alive));
      us.pipe(sock); sock.pipe(us);
    });
    up.end();
  }

  async function handle(req, res) {
    const pub = parseUrl(getUrl());
    try {
      if (!req.url.startsWith('/')) return page(res, 400, 'Permintaan tidak valid', '');
      if (req.url.startsWith('/__nms/open')) return open(req, res, pub);
      const s = find(req);
      if (!s) return page(res, 403, 'Belum ada router yang dibuka', 'Buka aplikasi NMS, pilih pelanggan, lalu tekan Buka Router.');
      await forward(req, res, s, pub);
    } catch (e) { if (!res.headersSent) page(res, 502, 'Gagal membuka router', e.message); else res.destroy(); }
  }
  return { isRemoteHost, ticket, handle, upgrade };
}
module.exports = { makeRemote, parseUrl };
