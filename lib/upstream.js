// Upstream Detector: traceroute dari MikroTik -> IP publik tiap hop -> ASN, whois, lokasi, tetangga BGP.
// Sumber data: RIPEstat Data API (https://stat.ripe.net), tanpa API key. Tanpa dependency luar.
'use strict';
const https = require('https');
const { RouterOS } = require('./routeros');

const TARGETS = [
  { ip: '8.8.8.8', name: 'Google DNS' },
  { ip: '1.1.1.1', name: 'Cloudflare DNS' },
  { ip: '193.0.6.139', name: 'Eropa (RIPE NCC, Belanda)' },
  { ip: '128.223.51.103', name: 'Amerika (RouteViews, Oregon)' },
];
const MAX_AS = 14, MAX_PEER = 8;
// titik perkiraan (ibu kota) bila lokasi IP tidak diketahui
const CC = { ID: [-6.2, 106.8], SG: [1.35, 103.8], MY: [3.1, 101.7], TH: [13.8, 100.5], VN: [21, 105.8], PH: [14.6, 121], BN: [4.9, 114.9], KH: [11.6, 104.9], LA: [18, 102.6], MM: [16.8, 96.2], TL: [-8.6, 125.6], HK: [22.3, 114.2], TW: [25, 121.5], CN: [39.9, 116.4], JP: [35.7, 139.7], KR: [37.6, 127], MN: [47.9, 106.9], IN: [28.6, 77.2], PK: [33.7, 73.1], BD: [23.8, 90.4], LK: [6.9, 79.9], NP: [27.7, 85.3], AU: [-33.9, 151.2], NZ: [-36.8, 174.8], PG: [-9.4, 147.2], FJ: [-18.1, 178.4], GU: [13.5, 144.8], AE: [25.2, 55.3], SA: [24.7, 46.7], QA: [25.3, 51.5], OM: [23.6, 58.4], KW: [29.4, 48], BH: [26.2, 50.6], IL: [32.1, 34.8], TR: [41, 29], IR: [35.7, 51.4], KZ: [43.2, 76.9], RU: [55.8, 37.6], UA: [50.5, 30.5], PL: [52.2, 21], DE: [50.1, 8.7], NL: [52.4, 4.9], BE: [50.8, 4.4], LU: [49.6, 6.1], FR: [48.9, 2.4], GB: [51.5, -0.1], IE: [53.3, -6.3], ES: [40.4, -3.7], PT: [38.7, -9.1], IT: [41.9, 12.5], CH: [47.4, 8.5], AT: [48.2, 16.4], CZ: [50.1, 14.4], SK: [48.1, 17.1], HU: [47.5, 19], RO: [44.4, 26.1], BG: [42.7, 23.3], GR: [38, 23.7], CY: [35.2, 33.4], SE: [59.3, 18.1], NO: [59.9, 10.8], DK: [55.7, 12.6], FI: [60.2, 24.9], EE: [59.4, 24.8], LV: [56.9, 24.1], LT: [54.7, 25.3], IS: [64.1, -21.9], US: [38.9, -77], CA: [43.7, -79.4], MX: [19.4, -99.1], BR: [-23.5, -46.6], AR: [-34.6, -58.4], CL: [-33.4, -70.7], CO: [4.7, -74.1], PE: [-12, -77], PA: [9, -79.5], ZA: [-26.2, 28], EG: [30, 31.2], KE: [-1.3, 36.8], NG: [6.5, 3.4], MU: [-20.2, 57.5], DJ: [11.6, 43.1], SC: [-4.6, 55.5] };

const oct = (ip) => String(ip).split('.').map(Number);
function isPublic(ip) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip || '')) return false;
  const [a, b, c] = oct(ip); if (oct(ip).some((n) => n > 255)) return false;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113));
}

// ---------- RIPEstat (maks 5 permintaan bersamaan; batas layanan 8) ----------
let busy = 0; const queue = []; const cache = new Map();
function httpJson(call, q) {
  return new Promise((ok, no) => {
    const url = 'https://stat.ripe.net/data/' + call + '/data.json?' + new URLSearchParams({ ...q, sourceapp: 'nms-monitor-network' });
    const req = https.get(url, { timeout: 20000, headers: { 'User-Agent': 'nms-monitor-network' } }, (r) => {
      if (r.statusCode !== 200) { r.resume(); return no(new Error('RIPEstat HTTP ' + r.statusCode)); }
      const a = []; let n = 0;
      r.on('data', (c) => { n += c.length; if (n > 6e6) req.destroy(new Error('Jawaban terlalu besar')); else a.push(c); });
      r.on('end', () => { try { ok(JSON.parse(Buffer.concat(a).toString('utf8')).data || {}); } catch (e) { no(new Error('Jawaban RIPEstat tidak valid')); } });
      r.on('error', no);
    });
    req.on('timeout', () => req.destroy(new Error('RIPEstat waktu habis'))); req.on('error', no);
  });
}
let fetcher = httpJson;
async function ripe(call, q, ttl = 24 * 3600e3) {
  const key = call + JSON.stringify(q), c = cache.get(key);
  if (c && c.exp > Date.now()) return c.v;
  while (busy >= 5) await new Promise((r) => queue.push(r));
  busy++;
  try { const v = await fetcher(call, q); if (ttl) { if (cache.size > 1500) cache.clear(); cache.set(key, { v, exp: Date.now() + ttl }); } return v; }
  finally { busy--; const n = queue.shift(); if (n) n(); }
}
const soft = (p, d) => p.catch(() => d);

// ---------- traceroute ----------
function msOf(s) { // "12.3", "0.4ms", "1s20ms"
  if (s === undefined || s === '') return null; s = String(s); if (/timeout/i.test(s)) return null;
  if (/^[\d.]+$/.test(s)) return +s;
  let t = 0, hit = false; s.replace(/([\d.]+)(ms|us|s)/g, (m, n, u) => { hit = true; t += +n * (u === 's' ? 1000 : u === 'us' ? 0.001 : 1); }); return hit ? +t.toFixed(1) : null;
}
// RouterOS mengirim ulang tabel berkali-kali (.section); pakai tabel terakhir yang paling lengkap
function parseTrace(re) {
  const sec = new Map(); for (const r of re) { const k = r['.section'] || '0'; if (!sec.has(k)) sec.set(k, []); sec.get(k).push(r); }
  let best = [], bn = -1; for (const rows of sec.values()) { const n = rows.filter((r) => r.address).length; if (n >= bn) { best = rows; bn = n; } }
  const hops = best.map((r, i) => ({ n: i + 1, ip: String(r.address || '').split('%')[0], ms: msOf(r.avg || r.last || r.time || r.time1) }));
  while (hops.length && !hops[hops.length - 1].ip) hops.pop();
  return hops;
}

function who(data) {
  const all = [].concat(...(data.records || []), ...(data.irr_records || [])).filter((x) => x && x.key);
  const get = (...ks) => { for (const k of ks) { const f = all.find((x) => String(x.key).toLowerCase() === k && x.value); if (f) return String(f.value).trim(); } return ''; };
  const many = (k, max) => [...new Set(all.filter((x) => String(x.key).toLowerCase() === k && x.value).map((x) => String(x.value).trim()))].slice(0, max).join(', ');
  const cc = get('country').toUpperCase().slice(0, 2);
  return { asname: get('as-name', 'asname'), org: get('org-name', 'orgname', 'owner') || many('descr', 1), cc: /^[A-Z]{2}$/.test(cc) ? cc : '', address: (many('address', 5) || [get('city'), get('stateprov')].filter(Boolean).join(', ')).slice(0, 220), descr: many('descr', 4).slice(0, 220), reg: get('source', 'ref').slice(0, 60), created: get('created', 'regdate').slice(0, 10) };
}
async function asInfo(asn) {
  const [o, w] = await Promise.all([soft(ripe('as-overview', { resource: 'AS' + asn }), {}), soft(ripe('whois', { resource: 'AS' + asn }), {})]);
  const i = who(w); return { asn, holder: String(o.holder || i.asname || i.org || 'AS' + asn), ...i };
}
async function geoOf(ip) {
  const d = await soft(ripe('maxmind-geo-lite', { resource: ip }), {});
  const l = (((d.located_resources || [])[0] || {}).locations || [])[0];
  return l && isFinite(l.latitude) && (l.latitude || l.longitude) ? { lat: +l.latitude, lon: +l.longitude, city: l.city || '', cc: l.country && l.country !== '?' ? l.country : '' } : null;
}
async function peersOf(asn) {
  const d = await soft(ripe('asn-neighbours', { resource: 'AS' + asn }), null); if (!d) return null;
  const n = d.neighbour_counts || {}, list = (d.neighbours || []).slice().sort((a, b) => (b.power || 0) - (a.power || 0));
  return { up: n.left || 0, down: n.right || 0, total: n.unique || list.length, left: list.filter((x) => x.type === 'left').map((x) => +x.asn), right: list.filter((x) => x.type === 'right').map((x) => +x.asn) };
}

async function fromRouter(cfg, stage) {
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try {
    stage('Menghubungi MikroTik…'); await api.connect();
    let ip = '', src = '';
    const cloud = await soft(api.print('/ip/cloud/print', [], 6000), []);
    if (cloud[0] && isPublic(cloud[0]['public-address'])) { ip = cloud[0]['public-address']; src = 'MikroTik (IP Cloud)'; }
    if (!ip) for (const a of await soft(api.print('/ip/address/print', ['=.proplist=address,disabled'], 8000), [])) { const x = String(a.address || '').split('/')[0]; if (a.disabled !== 'true' && isPublic(x)) { ip = x; src = 'alamat di MikroTik'; break; } }
    stage('Traceroute dari MikroTik ke ' + TARGETS.length + ' tujuan (± 30 detik)…');
    let err = '';
    const paths = await Promise.all(TARGETS.map(async (t) => {
      const r = await api.cmd('/tool/traceroute', ['=address=' + t.ip, '=count=1', '=max-hops=20', '=use-dns=no'], 45000, true).catch((e) => { err = e.message; return { re: [] }; });
      return { ...t, hops: parseTrace(r.re) };
    }));
    if (!paths.some((p) => p.hops.some((x) => isPublic(x.ip)))) throw new Error(err ? 'Traceroute ditolak MikroTik: ' + err + '. Pastikan user API punya izin "test".' : 'Traceroute tidak menemukan IP publik. Mungkin ICMP diblokir.');
    return { ip, src, paths };
  } finally { api.close(); }
}

async function analyze(raw, stage) {
  let { ip, src } = raw; const paths = raw.paths;
  stage('Mencari pemilik tiap IP (ASN)…');
  if (!ip) { const m = await soft(ripe('whats-my-ip', {}, 0), {}); if (isPublic(m.ip)) { ip = m.ip; src = 'internet STB'; } }
  const ips = [...new Set([ip, ...paths.flatMap((p) => p.hops.map((x) => x.ip))].filter(isPublic))];
  const net = new Map(); let fails = 0;
  await Promise.all(ips.map(async (x) => { try { const d = await ripe('network-info', { resource: x }); net.set(x, { asn: +((d.asns || [])[0]) || 0, prefix: d.prefix || '' }); } catch (e) { fails++; } }));
  if (!net.size) throw new Error('STB tidak bisa menghubungi RIPEstat (stat.ripe.net). Cek internet STB.');
  const geo = new Map(); await Promise.all(ips.map(async (x) => geo.set(x, await geoOf(x))));

  let own = (net.get(ip) || {}).asn || 0, ownGuess = false;
  if (!own) { for (const p of paths) { const f = p.hops.find((x) => (net.get(x.ip) || {}).asn); if (f) { own = net.get(f.ip).asn; ownGuess = true; break; } } }
  const nodes = new Map(); const rank = { own: 0, upstream: 1, transit: 2, dest: 3 };
  const put = (asn, role, x) => { let n = nodes.get(asn); if (!n) nodes.set(asn, n = { asn, role, ips: [] }); if (rank[role] < rank[n.role]) n.role = role; if (x && !n.ips.includes(x)) n.ips.push(x); };
  if (own) put(own, 'own', net.has(ip) && net.get(ip).asn === own ? ip : null);
  const edges = new Map();
  for (const p of paths) {
    for (const x of p.hops) { const i = net.get(x.ip) || {}; x.asn = i.asn || 0; x.prefix = i.prefix || ''; x.priv = !!x.ip && !isPublic(x.ip); }
    const tgt = (net.get(p.ip) || {}).asn || 0; const chain = own ? [own] : [];
    for (const x of p.hops) if (x.asn && chain[chain.length - 1] !== x.asn && !(x.asn === own)) chain.push(x.asn);
    p.chain = chain; p.reached = p.hops.some((x) => x.ip === p.ip);
    chain.forEach((a, i) => {
      if (i || !own) { const last = i === chain.length - 1 && (a === tgt || p.reached); put(a, last ? 'dest' : i === (own ? 1 : 0) ? 'upstream' : 'transit'); }
      if (i) edges.set(chain[i - 1] + '>' + a, [chain[i - 1], a]);
    });
    for (const x of p.hops) if (x.asn) put(x.asn, nodes.has(x.asn) ? nodes.get(x.asn).role : 'transit', x.ip);
  }
  const list = [...nodes.values()].sort((a, b) => rank[a.role] - rank[b.role]).slice(0, MAX_AS);

  stage('Membaca whois ' + list.length + ' jaringan…');
  await Promise.all(list.map(async (n) => {
    Object.assign(n, await asInfo(n.asn)); n.direct = edges.has(own + '>' + n.asn);
    const g = n.ips.map((x) => geo.get(x)).find(Boolean);
    if (g) n.loc = { ...g, by: 'ip' }; else if (CC[n.cc]) n.loc = { lat: CC[n.cc][0], lon: CC[n.cc][1], city: '', cc: n.cc, by: 'negara' };
  }));
  stage('Mengambil teman BGP…');
  const bgp = []; const names = new Map(list.map((n) => [n.asn, n]));
  for (const n of list.filter((x) => x.role === 'own' || x.role === 'upstream').slice(0, 4)) {
    const p = await peersOf(n.asn); if (!p) continue;
    const pick = [...p.left.slice(0, MAX_PEER).map((a) => [a, 'left']), ...p.right.slice(0, n.role === 'own' ? MAX_PEER : 3).map((a) => [a, 'right'])];
    const peers = await Promise.all(pick.map(async ([a, side]) => { if (!names.has(a)) names.set(a, await asInfo(a)); const i = names.get(a); return { asn: a, side, holder: i.holder, cc: i.cc, loc: i.loc || (CC[i.cc] ? { lat: CC[i.cc][0], lon: CC[i.cc][1], cc: i.cc, by: 'negara' } : null) }; }));
    bgp.push({ asn: n.asn, up: p.up, down: p.down, total: p.total, peers });
  }
  return { at: Date.now(), ip, src, own, ownGuess, prefix: (net.get(ip) || {}).prefix || '', nodes: list, edges: [...edges.values()].filter(([a, b]) => list.some((n) => n.asn === a) && list.some((n) => n.asn === b)), paths, bgp, partial: fails > 0 };
}

// contoh untuk router demo: ASN & IP khusus dokumentasi (RFC 5398 / 5737), bukan jaringan nyata
function demoResult() {
  const N = (asn, role, holder, cc, city, lat, lon) => ({ asn, role, holder, org: holder, asname: 'CONTOH-' + asn, cc, address: city, descr: 'Data contoh', reg: '', created: '', ips: [], direct: role === 'upstream', loc: { lat, lon, city, cc, by: 'ip' } });
  const nodes = [N(64500, 'own', 'ISP Contoh Nusantara', 'ID', 'Jakarta', -6.2, 106.8), N(64501, 'upstream', 'Upstream Contoh A', 'ID', 'Surabaya', -7.25, 112.75), N(64502, 'upstream', 'Upstream Contoh B', 'SG', 'Singapore', 1.35, 103.8), N(64503, 'transit', 'Transit Contoh Pasifik', 'JP', 'Tokyo', 35.7, 139.7), N(64504, 'transit', 'Transit Contoh Eropa', 'DE', 'Frankfurt', 50.1, 8.7), N(64505, 'dest', 'Tujuan Contoh Eropa', 'NL', 'Amsterdam', 52.4, 4.9), N(64506, 'dest', 'Tujuan Contoh Amerika', 'US', 'Oregon', 44, -123)];
  const P = (name, ip, chain) => ({ name, ip, chain, reached: true, hops: [{ n: 1, ip: '192.168.1.1', ms: 0.5, asn: 0, priv: true }, ...chain.map((a, i) => ({ n: i + 2, ip: '203.0.113.' + (10 + i), ms: +(4 + i * i * 21.3).toFixed(1), asn: a, prefix: '203.0.113.0/24', priv: false }))] });
  const peer = (asn, side, holder, cc) => ({ asn, side, holder, cc, loc: { lat: CC[cc][0], lon: CC[cc][1], cc, by: 'negara' } });
  return { at: Date.now(), demo: true, ip: '203.0.113.10', src: 'contoh', own: 64500, prefix: '203.0.113.0/24', nodes, edges: [[64500, 64501], [64500, 64502], [64501, 64504], [64504, 64505], [64502, 64503], [64503, 64506]], paths: [P('Eropa (contoh)', '203.0.113.50', [64500, 64501, 64504, 64505]), P('Amerika (contoh)', '203.0.113.60', [64500, 64502, 64503, 64506])], bgp: [{ asn: 64500, up: 3, down: 1, total: 4, peers: [peer(64501, 'left', 'Upstream Contoh A', 'ID'), peer(64502, 'left', 'Upstream Contoh B', 'SG'), peer(64507, 'left', 'Peer Contoh Hong Kong', 'HK'), peer(64508, 'right', 'Pelanggan BGP Contoh', 'MY')] }] };
}
const detect = async (cfg, stage) => cfg.demo ? demoResult() : analyze(await fromRouter(cfg, stage), stage);
module.exports = { detect, analyze, parseTrace, isPublic, who, _setFetcher: (f) => { fetcher = f; cache.clear(); } };
