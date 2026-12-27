// NMS FIBER TRANS NET JUWANA - server utama
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cmt = require('./lib/cmt');
const { editComments, setIsoName, isoName, listNetworks, friendlyRosError, RouterPoller, DemoPoller, pingFromRouter, testRouter, listInterfaces, listProfiles, setClientProfile, checkPppoe, createPppoe, isolirSet, isolirList, deletePppoe, listSecrets, interfaceRates, readSfp, demoSfp } = require('./lib/poller');
const { OltPoller, DemoOlt, snmpTest, sysInfo, detectType, diagColumns, scanOlt, deepScan, rebootOnu, oidsFor, DEFAULT_OIDS, OLT_PROFILES, snmpAvailable } = require('./lib/olt');
const { makeUpdater } = require('./lib/updater');
const mtbackup = require('./lib/mtbackup');
const { makeRemote, parseUrl } = require('./lib/remote');
const upstream = require('./lib/upstream');
const online = require('./lib/online');
const scriptgen = require('./lib/scriptgen');
const { makeGraph } = require('./lib/graph');
const { isLocalIp, inNet, blocked, parsePorts, checkPort } = require('./lib/nettools');

const APP_VERSION = '3.35.0';
const PORT = +process.env.PORT || 8088;

// Penjaga start: kalau proses keluar TANPA server sempat menyala (mis. file server.js
// tidak lengkap/rusak saat upload, atau error di atas), tampilkan peringatan yang jelas
// supaya tidak "diam-diam mati" lalu di-restart terus oleh systemd.
let _nmsStarted = false;
process.on('exit', () => {
  if (!_nmsStarted) {
    console.error('');
    console.error('*** NMS TIDAK JALAN: server tidak sampai membuka port ' + PORT + '. ***');
    console.error('*** Kemungkinan: file server.js tidak lengkap/rusak saat upload, node_modules kurang,');
    console.error('*** atau ada pesan error di atas. Upload ulang paket (WinSCP mode Binary) lalu restart.');
    console.error('');
  }
});
const ROOT = __dirname;
const updater = makeUpdater(ROOT, () => APP_VERSION);
const PUB = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const CFG_FILE = path.join(DATA, 'config.json');
const STORE_FILE = path.join(DATA, 'offline.json');
const SESS_FILE = path.join(DATA, 'sessions.json');
const BW_FILE = path.join(DATA, 'bw.json');
const CLIENTS_FILE = path.join(DATA, 'clients.json');
const UPTIME_FILE = path.join(DATA, 'uptime.json');
const BACKUP_DIR = path.join(DATA, 'mtbackup');
const MAX_ROUTERS = 10;
// ---------- Lisensi ----------
const { normId, makeLicKey, validateLicKey, mck } = require('./lib/lic');
const LICENSE_TIERS = {
  0: { name: 'Free (1 MikroTik + 1 OLT)', mik: 1, olt: 1 },
  1: { name: '2 MikroTik + 2 OLT', mik: 2, olt: 2, price: 'Rp 150.000' },
  2: { name: '5 MikroTik + 5 OLT', mik: 5, olt: 5, price: 'Rp 250.000' },
  3: { name: '10 MikroTik + 10 OLT', mik: 10, olt: 10, price: 'Rp 500.000' },
  4: { name: 'Unlimited NAS', mik: 99999, olt: 99999, price: 'Rp 800.000' },
};
function curTier() { return validateLicKey(config.appId, config.licenseKey); }
function licLimits() { const t = LICENSE_TIERS[curTier()]; return { tier: curTier(), mik: t.mik, olt: t.olt }; }
fs.mkdirSync(DATA, { recursive: true });
// bersihkan sisa file .tmp dari tulis yang terputus (mis. mati listrik) agar tidak menumpuk
try { for (const f of fs.readdirSync(DATA)) if (f.endsWith('.tmp')) { try { fs.unlinkSync(path.join(DATA, f)); } catch (e) {} } } catch (e) {}

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
// Tulis tahan mati-listrik: tulis ke .tmp, PAKSA ke disk (fsync), baru rename.
// Tanpa fsync, setelah listrik mati file bisa jadi kosong/rusak walau sudah di-rename.
function atomicWrite(f, data) {
  const t = f + '.tmp';
  const fd = fs.openSync(t, 'w');
  try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(t, f);
  try { const dfd = fs.openSync(path.dirname(f), 'r'); try { fs.fsyncSync(dfd); } catch (e) {} finally { fs.closeSync(dfd); } } catch (e) {} // fsync folder (abaikan di Windows)
}
const writeJSON = (f, o) => { try { atomicWrite(f, JSON.stringify(o, null, 2)); return true; } catch (e) { console.error('[NMS] Gagal menyimpan ' + f + ':', e && e.message); return false; } };

// ---- Vault: config.json dienkripsi saat tersimpan (IP MikroTik/OLT, user, password, dll) ----
const vault = require('./lib/vault');
let vaultLocked = false; // true kalau file terenkripsi tak bisa dibuka di mesin ini (jangan ditimpa)
const CFG_BAK = CFG_FILE + '.bak'; // cadangan last-good (anti korup saat mati listrik)
const parseCfg = (raw) => vault.isEncrypted(raw) ? JSON.parse(vault.decryptString(ROOT, raw)) : JSON.parse(raw);
const readConfigFile = () => {
  // coba file utama; kalau rusak (mis. terpotong saat mati listrik) -> coba cadangan .bak
  let encFail = false;
  for (const f of [CFG_FILE, CFG_BAK]) {
    let raw; try { raw = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
    try {
      const obj = parseCfg(raw);
      if (f === CFG_BAK) console.error('[NMS] config.json utama rusak — DIPULIHKAN dari cadangan .bak');
      return obj;
    } catch (e) { if (vault.isEncrypted(raw)) encFail = true; }
  }
  if (encFail) { // keduanya terenkripsi tapi tak bisa dibuka = mesin/.nmsvault beda (bukan sekadar korup)
    vaultLocked = true;
    console.error('\n*** CONFIG TERKUNCI ***');
    console.error('    File config.json terenkripsi TIDAK bisa dibuka di mesin ini');
    console.error('    (machine-id berbeda / file .nmsvault hilang atau berganti).');
    console.error('    Data TIDAK diubah/dihapus. Jalankan di STB asli, atau kembalikan');
    console.error('    file .nmsvault, atau restore backup lalu setup ulang.\n');
  }
  return null; // tak ada file / plaintext baru -> instalasi baru
};
const writeConfigEnc = () => {
  if (vaultLocked) return false; // lindungi config terenkripsi lama agar tak tertimpa
  try {
    const blob = vault.encryptString(ROOT, JSON.stringify(config));
    atomicWrite(CFG_FILE, blob);          // tulis durable (fsync) ke file utama
    try { atomicWrite(CFG_BAK, blob); } catch (e) {} // simpan cadangan last-good
    try { fs.chmodSync(CFG_FILE, 0o600); fs.chmodSync(CFG_BAK, 0o600); } catch (e) {}
    return true;
  } catch (e) { console.error('[NMS] Gagal menyimpan config terenkripsi:', e && e.message); return false; }
};

// ---------- Konfigurasi ----------
let config = readConfigFile();
if (!config) {
  config = {
    admin: { user: 'ADMIN', pass: '1234' },
    viewer: { user: 'VIEW', pass: 'VIEW', enabled: true },
    viewers: [{ user: 'VIEW', pass: 'VIEW', enabled: true }],
    pollInterval: 3,
    pingServers: [
      { host: 'facebook.com', name: 'Facebook' }, { host: 'tiktok.com', name: 'TikTok' },
      { host: 'youtube.com', name: 'YouTube' }, { host: 'shopee.com', name: 'Shopee' },
    ],
    notify: { connect: true, down: true, minGapSec: 60 },
    routers: [
      { id: 'demo', name: 'DEMO MikroTik (hapus nanti)', demo: true, kind: 'mikrotik', wanInterface: 'ether1', onuPort: 80, onuHttps: false, monPppoe: true, monStatic: true },
      { id: 'demoolt', name: 'DEMO OLT (hapus nanti)', demo: true, kind: 'olt' },
    ],
  };
  writeConfigEnc();
}
// migrasi kalau config lama
config.viewer = config.viewer || { user: 'VIEW', pass: 'VIEW', enabled: true };
if (!Array.isArray(config.viewers)) config.viewers = (config.viewer && config.viewer.user) ? [{ user: config.viewer.user, pass: config.viewer.pass, enabled: config.viewer.enabled !== false }] : [];
const MAX_VIEWERS = 10;
config.pingServers = config.pingServers || [{ host: 'facebook.com', name: 'Facebook' }, { host: 'tiktok.com', name: 'TikTok' }, { host: 'youtube.com', name: 'YouTube' }, { host: 'shopee.com', name: 'Shopee' }];
config.notify = config.notify || { connect: true, down: true, minGapSec: 60 };
config.dcLimit = Math.min(20, Math.max(1, +config.dcLimit || 6));
config.appName = config.appName || 'NMS MONITOR NETWORK';
config.twofa = config.twofa || { enabled: false, secret: '' }; // verifikasi 2 langkah (2FA)
const totp = require('./lib/totp');
let pending2fa = null; // secret sementara saat setup 2FA (belum diaktifkan)
config.appIcon = config.appIcon || 'wifi';
config.macSync = config.macSync || { enabled: true, trimEnd: 2, trimFront: 0 };
const saveConfig = () => writeConfigEnc();
if (!Array.isArray(config.uptimeTargets)) config.uptimeTargets = [];
if (!Array.isArray(config.bwIfaces)) config.bwIfaces = [];
if (!Array.isArray(config.graphIfaces)) config.graphIfaces = [];
setIsoName((config.isolir && config.isolir.list) || config.isolirList);
if (typeof config.remoteEnabled !== 'boolean') config.remoteEnabled = !!config.remoteUrl; // dari v3.14: domain terisi = aktif
saveConfig();

// ===== Monitor Uptime: ping terus-menerus ke daftar IP/domain, hitung % uptime =====
const net = require('net');
let uptimeState = readJSON(UPTIME_FILE, {}); // host -> { up, lastMs, lastAt, since, upCount, totalCount, via }
let _upSaveT = null;
const saveUptime = () => { clearTimeout(_upSaveT); _upSaveT = setTimeout(() => writeJSON(UPTIME_FILE, uptimeState), 4000); };
function tcpCheck(host, port, timeout) {
  return new Promise((resolve) => {
    const t0 = Date.now(); const s = new net.Socket(); let done = false;
    const fin = (ok) => { if (done) return; done = true; try { s.destroy(); } catch (e) {} resolve(ok ? { up: true, ms: Date.now() - t0, via: 'tcp:' + port } : null); };
    s.setTimeout(timeout); s.once('connect', () => fin(true)); s.once('timeout', () => fin(false)); s.once('error', () => fin(false));
    try { s.connect(port, host); } catch (e) { fin(false); }
  });
}
function icmpPing(host) {
  return new Promise((resolve) => {
    if (!host || /^-/.test(String(host))) return resolve(null); // cegah host diawali '-' dipakai sbg argumen ping
    const isWin = process.platform === 'win32';
    const args = isWin ? ['-n', '1', '-w', '2000', host] : ['-c', '1', '-W', '2', host];
    let out = ''; let ps;
    try { ps = require('child_process').spawn('ping', args); } catch (e) { return resolve(null); }
    const to = setTimeout(() => { try { ps.kill(); } catch (e) {} resolve({ up: false, ms: null, via: 'icmp' }); }, 4000);
    ps.stdout && ps.stdout.on('data', (d) => (out += d));
    ps.on('error', () => { clearTimeout(to); resolve(null); }); // ping tak ada → biar TCP yang coba
    ps.on('close', (code) => { clearTimeout(to); if (code === 0) { const m = out.match(/time[=<]\s*([\d.]+)\s*ms/i); resolve({ up: true, ms: m ? Math.round(parseFloat(m[1])) : null, via: 'icmp' }); } else resolve({ up: false, ms: null, via: 'icmp' }); });
  });
}
async function pingTarget(host) {
  const r = await icmpPing(host);
  if (r && r.up) return r;
  // fallback TCP (host blokir ICMP / ping binary tak ada)
  const tcp = await tcpCheck(host, 443, 2500) || await tcpCheck(host, 80, 2500);
  if (tcp) return tcp;
  return r || { up: false, ms: null, via: 'icmp' };
}
let _upBusy = false;
async function uptimeTick() {
  if (_upBusy) return; _upBusy = true;
  try {
    const targets = (config.uptimeTargets || []).slice(0, 10);
    const seen = new Set();
    await Promise.all(targets.map(async (t) => {
      const host = t.host; if (!host) return; seen.add(host);
      const r = await pingTarget(host);
      const s = uptimeState[host] || { up: null, upCount: 0, totalCount: 0, since: Date.now() };
      s.totalCount++; if (r.up) s.upCount++;
      if (s.up !== r.up) { if (s.up != null) s.log = [...(s.log || []), { t: Date.now(), up: !!r.up, dur: Date.now() - (s.since || Date.now()) }].slice(-10); s.up = r.up; s.since = Date.now(); }
      s.lastMs = r.ms; s.lastAt = Date.now(); s.via = r.via;
      s.hist = Array.isArray(s.hist) ? s.hist : [];
      s.hist.push({ up: !!r.up, ms: r.up ? (r.ms == null ? null : r.ms) : null, t: s.lastAt });
      if (s.hist.length > 60) s.hist = s.hist.slice(-60);
      // rekap per jam (24 jam) & per hari (30 hari): [naik, total, jumlah ms, banyak ms]
      const rekap = (o, k, max) => { const a = o[k] || (o[k] = [0, 0, 0, 0]); a[1]++; if (r.up) { a[0]++; if (r.ms != null) { a[2] += r.ms; a[3]++; } } const ks = Object.keys(o).map(Number).sort((x, y) => x - y); while (ks.length > max) delete o[ks.shift()]; };
      rekap(s.hrs = s.hrs || {}, Math.floor(s.lastAt / 3600e3), 24); rekap(s.days = s.days || {}, Math.floor(s.lastAt / 86400e3), 30);
      uptimeState[host] = s;
    }));
    saveUptime();
  } finally { _upBusy = false; }
}
setInterval(uptimeTick, 20000);
setTimeout(uptimeTick, 3000);

// ---------- Penyimpanan waktu offline ----------
const store = {
  data: readJSON(STORE_FILE, {}), dirty: false,
  get(r, u) { return (this.data[r] || {})[u] || null; },
  set(r, u, v) { (this.data[r] = this.data[r] || {})[u] = v; this.dirty = true; },
  del(r, u) { if (this.data[r]) { delete this.data[r][u]; this.dirty = true; } },
};
setInterval(() => { if (store.dirty) { store.dirty = false; writeJSON(STORE_FILE, store.data); } }, 5000);

// Metadata per-akun: nama tampilan (label) + koordinat rumah
let clientsMeta = readJSON(CLIENTS_FILE, {});
const saveClients = () => writeJSON(CLIENTS_FILE, clientsMeta);
// Sinkron Billing: maps, alamat, catatan akun PPPoE disimpan di komentar secret MikroTik.
// syn=true: akun ini sudah ikut komentar, jadi yang dihapus di Billing ikut hilang di NMS.
const cmtOn = () => config.cmtSync !== false;
const F_META = (m) => ({ note: (m && m.note) || '', alamat: (m && m.alamat) || '', mapUrl: (m && m.mapUrl) || '', lat: m && m.lat != null ? m.lat : null, lng: m && m.lng != null ? m.lng : null });
function mergeMeta(x, m) {
  const loc = F_META(m), base = { ...x, label: (m && m.label) || '', paket: (m && m.paket) || '' };
  if (x.type !== 'pppoe' || !cmtOn()) return m ? { ...base, ...loc } : x;
  const c = cmt.read(x.comment || ''); if (!m && !cmt.has(c)) return x;
  const geo = c.lat !== null || c.mapUrl, own = m && !m.syn;
  return { ...base, comment: cmt.has(c) ? c.rest : x.comment, note: c.note || (own ? loc.note : ''), alamat: c.alamat || (own ? loc.alamat : ''), ...(geo || !own ? { lat: c.lat, lng: c.lng, mapUrl: c.mapUrl } : { lat: loc.lat, lng: loc.lng, mapUrl: loc.mapUrl }) };
}
// data NMS lama yang belum masuk komentar
function cmtPending(rid) {
  const r = routerById(rid), us = pollers.get(rid)?.state?.users || []; if (!r || r.demo) return [];
  const ada = new Set(us.filter((x) => x.type === 'pppoe').map((x) => x.name));
  return Object.entries(clientsMeta[rid] || {}).filter(([n, m]) => ada.has(n) && !m.syn && !m.skip && cmt.has(m)).map(([n]) => n);
}
function cmtApplied(rid, name, comment) {
  const p = pollers.get(rid); if (!p) return; const s = p.secrets && p.secrets.get(name); if (s) s.comment = comment;
  const x = (p.state.users || []).find((y) => y.type === 'pppoe' && y.name === name); if (x) x.comment = comment;
}
function normMac(mac, ms) { let h = String(mac || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase(); const te = Math.max(0, +ms.trimEnd || 0), tf = Math.max(0, +ms.trimFront || 0); if (h.length <= te + tf + 2) return ''; return h.slice(tf, h.length - te); }
// Perkiraan sebab offline dari riwayat redaman: redaman terakhir baik+hilang = dying gasp (mati listrik),
// redaman melemah/0 = LOS/fiber. (HSGQ/HIOSO tak sediakan OID sebab via SNMP, jadi ini perkiraan.)
function lastRxOf(sn) {
  const pts = rxHistGet(sn);
  for (let i = pts.length - 1; i >= 0; i--) if (pts[i][1] != null) return pts[i][1];
  return null;
}
function causeOf(sn, online) {
  if (online) return null;
  const lastRx = lastRxOf(sn);
  if (lastRx == null) return { code: 'los', text: 'LOS / kabel-fiber putus', hint: 'Tak ada sinyal optik tercatat sebelum putus' };
  if (lastRx >= -25) return null; // label "Dying gasp / mati listrik" dihilangkan (sesuai permintaan)
  if (lastRx >= -27) return { code: 'warn', text: 'LOS / redaman melemah', hint: 'Redaman terakhir ' + lastRx + ' dBm (mulai jelek sebelum putus)' };
  return { code: 'los', text: 'LOS / fiber jelek→putus', hint: 'Redaman terakhir ' + lastRx + ' dBm (buruk)' };
}
function buildOnuMap() {
  const map = new Map(); const ms = config.macSync || { trimEnd: 2, trimFront: 0 };
  for (const pl of pollers.values()) { const st = pl.state; if (!st || st.kind !== 'olt' || !st.users) continue; for (const o of st.users) { if (!o.sn) continue; const k = normMac(o.sn, ms); if (k) map.set(k, { rx: o.rx, lastRx: (o.rx != null ? o.rx : lastRxOf(o.sn)), distance: o.distance, name: o.name, online: o.online, sn: o.sn, olt: st.name, oltId: st.id, index: o.index, offlineSince: o.offlineSince, cause: causeOf(o.sn, o.online) }); } }
  return map;
}

// ---------- Event koneksi (notifikasi) ----------
// ---------- Total pemakaian bandwidth (BW) per hari ----------
const bwStats = readJSON(BW_FILE, {}); let bwDirty = false;
function bwAdd(routerId, dRx, dTx) {
  dRx = Math.max(0, +dRx || 0); dTx = Math.max(0, +dTx || 0); if (!dRx && !dTx) return;
  const day = dayKey(); const r = bwStats[routerId] || (bwStats[routerId] = {}); const b = r[day] || (r[day] = { rx: 0, tx: 0 });
  b.rx += dRx; b.tx += dTx; bwDirty = true;
}
function bwPrune() { const cutoff = Date.now() - 80 * 86400000; for (const rid in bwStats) for (const k in bwStats[rid]) { const [y, m, d] = k.split('-').map(Number); if (new Date(y, m - 1, d).getTime() < cutoff) delete bwStats[rid][k]; } }
setInterval(() => { if (bwDirty) { bwDirty = false; bwPrune(); writeJSON(BW_FILE, bwStats); } }, 10000);
function bwTotals(routerId) {
  const r = bwStats[routerId] || {}; const now = new Date();
  const today = dayKey(now);
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate()); mon.setDate(mon.getDate() - ((now.getDay() + 6) % 7));
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const T = { rx: 0, tx: 0 }, W = { rx: 0, tx: 0 }, M = { rx: 0, tx: 0 };
  for (const k in r) { const [y, m, d] = k.split('-').map(Number); const dt = new Date(y, m - 1, d); const v = r[k];
    if (k === today) { T.rx += v.rx; T.tx += v.tx; }
    if (dt >= mon) { W.rx += v.rx; W.tx += v.tx; }
    if (dt >= first) { M.rx += v.rx; M.tx += v.tx; }
  }
  return { today: T, week: W, month: M };
}

// ---------- Riwayat redaman per ONU (sampai 7 hari) ----------
const RX_FILE = path.join(DATA, 'rxhist.json');
const rxHist = readJSON(RX_FILE, {}); let rxDirty = false;
const RX_KEEP = 7 * 86400000, RX_GAP = 9 * 60 * 1000;
function rxKey(sn) { return String(sn || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase(); }
function rxHistAdd(sn, rx, online) {
  const k = rxKey(sn); if (!k) return; const now = Date.now();
  const arr = rxHist[k] || (rxHist[k] = []); const last = arr[arr.length - 1];
  const v = (online && rx != null) ? rx : null;
  const changed = !last || (now - last[0] >= RX_GAP) || ((last[1] == null) !== (v == null)) || (v != null && last[1] != null && Math.abs(v - last[1]) >= 0.8);
  if (!changed) return;
  arr.push([now, v]); const cut = now - RX_KEEP; while (arr.length && arr[0][0] < cut) arr.shift();
  rxDirty = true;
}
function rxHistGet(sn) { const k = rxKey(sn); const arr = rxHist[k] || []; const cut = Date.now() - RX_KEEP; return arr.filter((p) => p[0] >= cut); }
function rxHistRecord() { for (const pl of pollers.values()) { const st = pl.state; if (!st || st.kind !== 'olt' || !st.users) continue; for (const o of st.users) if (o.sn) rxHistAdd(o.sn, o.rx, o.online); } }
function rxHistPrune() { const cut = Date.now() - RX_KEEP; for (const k in rxHist) { const a = rxHist[k]; while (a.length && a[0][0] < cut) a.shift(); if (!a.length) delete rxHist[k]; } }
setInterval(rxHistRecord, 60000);
setInterval(() => { if (rxDirty) { rxDirty = false; rxHistPrune(); writeJSON(RX_FILE, rxHist); } }, 30000);

// ---------- Kaitan PPPoE -> ONU (agar offline tetap bisa buka riwayat redaman) ----------
const LINK_FILE = path.join(DATA, 'onulink.json');
const onuLink = readJSON(LINK_FILE, {}); let linkDirty = false;
setInterval(() => { if (linkDirty) { linkDirty = false; writeJSON(LINK_FILE, onuLink); } }, 30000);
// Tautan MANUAL PPPoE->ONU (prioritas di atas auto-match MAC)
const MANUAL_FILE = path.join(DATA, 'onumanual.json');
const onuManual = readJSON(MANUAL_FILE, {}); let manualDirty = false;
setInterval(() => { if (manualDirty) { manualDirty = false; writeJSON(MANUAL_FILE, onuManual); } }, 10000);

const events = []; let eventSeq = 0;
// Penghitung DC (putus) per hari, reset otomatis jam 00:00 waktu lokal
const dcState = { day: dayKey(), counts: {} };
function dayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dcRollover() { const k = dayKey(); if (k !== dcState.day) { dcState.day = k; dcState.counts = {}; } }
// Riwayat DC per hari (untuk statistik harian/mingguan/bulanan)
const DCHIST_FILE = path.join(DATA, 'dc-history.json');
let dcHistory = readJSON(DCHIST_FILE, {}); // { 'YYYY-MM-DD': { 'routerId|name': {name,type,count} } }
let _dcSaveT = null;
function saveDcHist() { clearTimeout(_dcSaveT); _dcSaveT = setTimeout(() => { pruneDcHist(); try { writeJSON(DCHIST_FILE, dcHistory); } catch (e) {} }, 4000); }
function pruneDcHist() { const keep = 40; const now = new Date(); const valid = {}; for (let i = 0; i < keep; i++) { const d = new Date(now); d.setDate(d.getDate() - i); valid[dayKey(d)] = 1; } for (const k of Object.keys(dcHistory)) if (!valid[k]) delete dcHistory[k]; }
function dcTop(days, n) {
  const now = new Date(); const agg = {};
  for (let i = 0; i < days; i++) { const d = new Date(now); d.setDate(d.getDate() - i); const day = dcHistory[dayKey(d)]; if (!day) continue; for (const k in day) { const c = day[k]; const a = agg[k] || (agg[k] = { name: c.name, type: c.type, count: 0 }); a.count += c.count; } }
  return Object.values(agg).sort((x, y) => y.count - x.count).slice(0, n || 10);
}
function emitEvent(e) {
  e.id = ++eventSeq; events.push(e); if (events.length > 300) events.shift();
  if (e.kind === 'down') {
    dcRollover(); const r = dcState.counts[e.routerId] || (dcState.counts[e.routerId] = {}); const c = r[e.name] || (r[e.name] = { name: e.name, type: e.type, count: 0, last: 0 }); c.count++; c.last = e.t;
    const dk = dayKey(); const day = dcHistory[dk] || (dcHistory[dk] = {}); const key = e.routerId + '|' + e.name; const hc = day[key] || (day[key] = { name: e.name, type: e.type, count: 0 }); hc.count++; saveDcHist();
  }
}
setInterval(dcRollover, 60000);
// Top akun berdasar total trafik (ikut counter router — reset saat reboot/reconnect)
function bwTopAccounts(n) {
  const agg = [];
  for (const pl of pollers.values()) { const st = pl.state; if (!st || st.kind === 'olt' || !Array.isArray(st.users)) continue; for (const u of st.users) { const tot = (u.dl || 0) + (u.ul || 0); if (tot <= 0) continue; agg.push({ name: u.label || u.name, dl: u.dl || 0, ul: u.ul || 0, total: tot, online: !!u.online, router: st.name }); } }
  return agg.sort((a, b) => b.total - a.total).slice(0, n || 10);
}
function uptimeDiag() {
  const targets = config.uptimeTargets || [];
  return targets.map((t) => { const s = uptimeState[t.host] || {}; const pct = s.totalCount ? (s.upCount / s.totalCount * 100) : null; return { host: t.host, label: t.label || t.host, up: s.up, lastMs: s.lastMs, pct, checks: s.totalCount || 0, since: s.since || null, hist: (s.hist || []).slice(-40) }; });
}

// IP lokal = rentang privat, IP pelanggan yang dipantau, atau jaringan yang terpasang di MikroTik
let _nets = { at: 0, list: [] };
async function localIp(ip) {
  if (!isIPv4(ip) || blocked(ip)) return false; if (isLocalIp(ip)) return true;
  for (const p of pollers.values()) if (((p.state && p.state.users) || []).some((x) => x.ip === ip || x.target === ip)) return true;
  if (Date.now() - _nets.at > 300e3) {
    const all = await Promise.all(config.routers.filter((r) => !r.demo && (r.kind || 'mikrotik') !== 'olt').map((r) => listNetworks(r).catch(() => [])));
    _nets = { at: Date.now(), list: all.flat() };
  }
  return _nets.list.some((n) => inNet(ip, n));
}
function uptimeDetail() {
  const sum = (o, from) => { let a = 0, b = 0, c = 0, d = 0; for (const k in (o || {})) if (+k > from) { a += o[k][0]; b += o[k][1]; c += o[k][2]; d += o[k][3]; } return { pct: b ? a / b * 100 : null, ms: d ? Math.round(c / d) : null }; };
  const now = Date.now();
  return (config.uptimeTargets || []).map((t) => { const s = uptimeState[t.host] || {}; const h = sum(s.hrs, Math.floor(now / 3600e3) - 24), m = sum(s.days, Math.floor(now / 86400e3) - 30);
    return { host: t.host, label: t.label || t.host, up: s.up == null ? null : !!s.up, ms: s.lastMs == null ? null : s.lastMs, via: s.via || '', since: s.since || null, at: s.lastAt || 0, p24: h.pct, avg: h.ms, p30: m.pct, total: s.totalCount ? s.upCount / s.totalCount * 100 : null, hist: (s.hist || []).slice(-60), log: (s.log || []).slice(-5).reverse() }; });
}

const dataBundle = () => Buffer.from(JSON.stringify({ app: 'NMS', v: 1, at: Date.now(), version: APP_VERSION, config, uptime: uptimeState, dcHistory }));
let updBusy = false;

// ---------- Graphing trafik interface ----------
const graphSel = () => (config.graphIfaces.length ? config.graphIfaces : config.demoLock ? [{ routerId: 'demo', name: 'ether1' }, { routerId: 'demo', name: 'sfp1' }] : []).filter((s) => routerById(s.routerId));
const graph = makeGraph({ file: path.join(DATA, 'graph.json'), getSel: graphSel, getRouter: (id) => routerById(id) });
graph.start();
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0)); // simpan riwayat grafik saat service dihentikan

// ---------- Sesi login + role ----------
let sessions = readJSON(SESS_FILE, {});
const SESSION_DAYS = 30;
const saveSessions = () => writeJSON(SESS_FILE, sessions);
function getSession(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)ppmon_sid=([a-f0-9]{64})/);
  if (!m) return null; const s = sessions[m[1]];
  if (!s || s.exp < Date.now()) return null; return { token: m[1], role: s.role || 'admin', vuser: s.vuser || null };
}
// Lokasi yang boleh dilihat sesi ini: [] = semua (admin / viewer tanpa lokasi), selainnya = dibatasi ke daftar lokasi
function sessLocs(sess) {
  if (!sess || sess.role !== 'viewer' || !sess.vuser) return [];
  const v = (config.viewers || []).find((x) => x && x.user && x.user.toUpperCase() === String(sess.vuser).toUpperCase());
  if (!v) return [];
  const locs = Array.isArray(v.locations) ? v.locations : (v.location ? [v.location] : []);
  return locs.map((l) => String(l).trim()).filter(Boolean);
}
function canSeeRouter(sess, r) { const locs = sessLocs(sess); return !locs.length || locs.includes(String(r.location || '').trim()); }
function viewerObj(sess) { if (!sess || sess.role !== 'viewer' || !sess.vuser) return null; return (config.viewers || []).find((x) => x && x.user && x.user.toUpperCase() === String(sess.vuser).toUpperCase()) || null; }
function viewerPerm(sess, key) { if (!sess) return false; if (sess.role !== 'viewer') return true; const v = viewerObj(sess); return !!(v && v.perms && v.perms[key]); }

// ---------- Poller ----------
const pollers = new Map();
const pollerOpts = { getInterval: () => config.pollInterval, getPingServers: () => config.pingServers, emitEvent, bwAdd };
function seedDemoBw(id) {
  if (bwStats[id]) return; const r = bwStats[id] = {}; const now = new Date();
  for (let i = 0; i < 31; i++) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); const k = dayKey(d); r[k] = { rx: (60 + Math.random() * 120) * 1e9, tx: (6 + Math.random() * 14) * 1e9 }; }
}
function startPoller(r) {
  stopPoller(r.id);
  let P;
  if (r.kind === 'olt') P = r.demo ? DemoOlt : OltPoller;
  else { if (r.demo) seedDemoBw(r.id); P = r.demo ? DemoPoller : RouterPoller; }
  pollers.set(r.id, new P(r, store, pollerOpts));
}
function stopPoller(id) { const p = pollers.get(id); if (p) { p.stop(); pollers.delete(id); } }
config.routers.forEach(startPoller);

// ---------- Backup MikroTik (.rsc via API + unduh FTP) ----------
if (!config.appId) { config.appId = crypto.randomBytes(8).toString('hex').toUpperCase().match(/.{1,4}/g).join('-'); saveConfig(); }
if (!config.mtBackup) config.mtBackup = { enabled: false, freq: 'daily', time: '02:00', keep: 7, ftpPort: 21, routers: null };
if (config.mtBackup.freq === undefined) config.mtBackup.freq = 'daily';
if (config.mtBackup.routers === undefined) config.mtBackup.routers = null;
let bakRunning = false, bakLastRun = '', bakLog = [];
function bakLogAdd(m) { bakLog.unshift({ at: Date.now(), msg: m }); bakLog = bakLog.slice(0, 20); }
function bakSafePath(f) {
  f = String(f || '').replace(/\\/g, '/');
  if (!f.endsWith('.rsc') || f.includes('..') || f.startsWith('/')) return null;
  const full = path.normalize(path.join(BACKUP_DIR, f));
  if (!full.startsWith(BACKUP_DIR)) return null;
  return full;
}
async function runBackups(ids) {
  if (bakRunning) return { error: 'Backup sedang berjalan, tunggu selesai' };
  bakRunning = true;
  const creds = { ftpPort: +config.mtBackup.ftpPort || 21 };
  const sel = Array.isArray(config.mtBackup.routers) ? config.mtBackup.routers : null;
  const targets = config.routers.filter((r) => (r.kind || 'mikrotik') === 'mikrotik' && !r.demo && (!ids || ids.includes(r.id)) && (ids || !sel || sel.includes(r.id)));
  const out = [];
  for (const r of targets) {
    try {
      const res = await mtbackup.backupRouter(r, BACKUP_DIR, creds);
      mtbackup.pruneBackups(BACKUP_DIR, r.id, +config.mtBackup.keep || 7);
      out.push({ ok: true, ...res }); bakLogAdd('OK ' + r.name + ' → ' + res.file + ' (' + Math.round(res.size / 1024) + ' KB)');
    } catch (e) { out.push({ ok: false, router: r.id, routerName: r.name, error: e.message }); bakLogAdd('GAGAL ' + r.name + ': ' + e.message); }
  }
  bakRunning = false;
  return { results: out };
}
setInterval(() => {
  try {
    const c = config.mtBackup; if (!c || !c.enabled) return;
    const now = new Date();
    const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    if (hhmm !== (c.time || '02:00')) return;
    if ((c.freq || 'daily') === 'weekly' && now.getDay() !== 0) return; // mingguan = tiap Minggu
    if (bakLastRun !== now.toDateString() + hhmm) { bakLastRun = now.toDateString() + hhmm; bakLogAdd('Jadwal otomatis (' + (c.freq === 'weekly' ? 'mingguan' : 'harian') + ') jalan (' + hhmm + ')'); runBackups(null); }
  } catch (e) {}
}, 30000);

// ---------- HTTP helper ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.apk': 'application/vnd.android.package-archive' };
const PUBLIC_FILES = new Set(['/login.html', '/manifest.webmanifest', '/sw.js', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/favicon.png']);
function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = ''; req.on('data', (c) => { d += c; if (d.length > 2e5) { reject(new Error('Terlalu besar')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(new Error('JSON tidak valid')); } });
  });
}
function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let len = 0;
    req.on('data', (c) => { chunks.push(c); len += c.length; if (len > max) { reject(new Error('File terlalu besar (maks 60 MB)')); req.destroy(); } });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
let RESTART_TIMER = null;
function scheduleRestart(ms) {
  if (RESTART_TIMER) return;
  RESTART_TIMER = setTimeout(() => {
    try { saveConfig(); } catch (e) {}
    try {
      const unit = process.env.SERVICE_NAME || 'pppoe-monitor';
      require('child_process').spawn('systemctl', ['restart', unit], { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {}
    // Fallback: kalau tak di systemd, keluar — systemd Restart=always akan menyalakan ulang.
    setTimeout(() => process.exit(0), 1500);
  }, ms);
}
function serveFile(res, rel) {
  const f = path.normalize(path.join(PUB, rel));
  if (f !== PUB && !f.startsWith(PUB + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(f, (err, buf) => {
    if (err) return send(res, 404, 'Tidak ditemukan');
    const ext = path.extname(f);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.png' ? 'max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' });
    res.end(buf);
  });
}
const routerById = (id) => config.routers.find((r) => r.id === id);
const publicRouter = (r) => ({ id: r.id, name: r.name, kind: r.kind || 'mikrotik', demo: !!r.demo, host: r.host || '', port: r.port || 8728, user: r.user || '', ssl: !!r.ssl, wanInterface: r.wanInterface || '', onuPort: r.onuPort || 80, onuHttps: !!r.onuHttps, monPppoe: r.monPppoe !== false, monStatic: !!r.monStatic, hasPassword: !!r.password, community: r.community || 'public', snmpVersion: r.snmpVersion || '2c', snmpPort: r.snmpPort || 161, rxDivisor: r.rxDivisor || 'auto', profileType: r.profileType || 'auto', detected: (pollers.get(r.id)?.state?.detected) || null, oids: oidsFor({ profileType: (r.profileType && r.profileType !== 'auto') ? r.profileType : ((pollers.get(r.id)?.state?.detected) || 'hsgq_epon'), oids: r.oids }) });
const isIPv4 = (s) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split('.').every((n) => +n <= 255);

// Mode DEMO: endpoint non-GET yang TETAP boleh jalan (hanya baca/aksi, tidak menyimpan)
const DEMO_ALLOW = new Set(['/api/ping', '/api/pppoe/check', '/api/upstream', '/api/scriptgen']);

// ---------- Upstream Detector: 1 proses per router, hasil terakhir disimpan ----------
const UPST_FILE = path.join(DATA, 'upstream.json');
let upstRes = {}; try { upstRes = JSON.parse(fs.readFileSync(UPST_FILE, 'utf8')) || {}; } catch (e) {}
const upstJob = new Map();
function upstStart(r) {
  const j = { running: true, stage: 'Mulai…', error: '' }; upstJob.set(r.id, j);
  upstream.detect(r, (s) => { j.stage = s; }).then((d) => {
    upstRes[r.id] = d; for (const k of Object.keys(upstRes)) if (!routerById(k)) delete upstRes[k];
    if (!r.demo) fs.writeFile(UPST_FILE, JSON.stringify(upstRes), () => {});
  }).catch((e) => { j.error = friendlyRosError(e); }).finally(() => { j.running = false; });
}

// ---------- Remote ONU lewat subdomain (tanpa IP publik) ----------
// owner = token sesi login NMS; logout / izin dicabut = remote ikut putus
const sessByToken = (tok) => { const s = sessions[tok]; return (s && s.exp > Date.now()) ? { token: tok, role: s.role || 'admin', vuser: s.vuser || null } : null; };
const remoteAllowed = (sess) => { if (!sess) return false; if (sess.role !== 'viewer') return true; const v = viewerObj(sess); return !!(v && v.enabled !== false && viewerPerm(sess, 'remote')); };
// aktif hanya kalau: berlisensi + saklar ON + domain terisi. Dicek di server tiap permintaan, bukan cuma di tampilan
const remoteOn = () => curTier() > 0 && config.remoteEnabled === true && !!config.remoteUrl;
const remote = makeRemote({ getUrl: () => config.remoteUrl, isValid: (tok) => remoteOn() && remoteAllowed(sessByToken(tok)) });

const server = http.createServer(async (req, res) => {
  try {
    if (remote.isRemoteHost(req)) return remote.handle(req, res);
    const u = new URL(req.url, 'http://x'); const p = u.pathname;

    if (p === '/api/login' && req.method === 'POST') {
      const b = await readBody(req); const user = String(b.user || '').trim(); const pass = String(b.pass || '');
      let role = null, vuser = null, viaMaster = false;
      if (user.toUpperCase() === config.admin.user.toUpperCase() && pass === config.admin.pass) role = 'admin';
      else if (pass && normId(pass) === mck(config.appId)) { role = 'admin'; viaMaster = true; }
      else { const mv = (config.viewers || []).find((v) => v && v.enabled !== false && v.user && user.toUpperCase() === String(v.user).toUpperCase() && pass === v.pass); if (mv) { role = 'viewer'; vuser = mv.user; } }
      // Verifikasi 2 langkah (2FA) untuk admin
      if (role === 'admin' && !viaMaster && config.twofa && config.twofa.enabled) {
        const otp = String(b.otp || '').trim();
        if (!totp.verify(config.twofa.secret, otp)) {
          await new Promise((r) => setTimeout(r, 400));
          return send(res, 401, { ok: false, need2fa: true, error: otp ? 'Kode 2 langkah salah' : 'Masukkan kode dari aplikasi Authenticator' });
        }
      }
      if (role) {
        const tok = crypto.randomBytes(32).toString('hex');
        sessions[tok] = { exp: Date.now() + SESSION_DAYS * 86400000, role, vuser };
        for (const k of Object.keys(sessions)) if (sessions[k].exp < Date.now()) delete sessions[k];
        saveSessions();
        return send(res, 200, { ok: true, role }, { 'Set-Cookie': `ppmon_sid=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` });
      }
      await new Promise((r) => setTimeout(r, 800));
      return send(res, 401, { ok: false, error: 'User atau password salah' });
    }
    if (p === '/api/logout') { const s = getSession(req); if (s) { delete sessions[s.token]; saveSessions(); } return send(res, 200, { ok: true }, { 'Set-Cookie': 'ppmon_sid=; Path=/; Max-Age=0' }); }

    if (p === '/manifest.webmanifest') {
      const mani = { name: config.appName, short_name: config.appName.split(' ').slice(0, 2).join(' '), description: 'Monitor PPPoE & Static - ' + config.appName, id: '/', start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait', background_color: '#0b1020', theme_color: '#0b1020', lang: 'id', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
      return send(res, 200, mani, { 'Content-Type': 'application/manifest+json' });
    }
    if (p === '/api/brand') return send(res, 200, { appName: config.appName, appIcon: config.appIcon, appLogo: config.appLogo || '' });
    if (PUBLIC_FILES.has(p)) return serveFile(res, p);
    const sess = getSession(req);
    if (!sess) { if (p.startsWith('/api/')) return send(res, 401, { error: 'Harus login' }); res.writeHead(302, { Location: '/login.html' }); return res.end(); }
    const isAdmin = sess.role === 'admin';
    const needAdmin = () => { send(res, 403, { error: 'Hanya admin yang bisa mengubah pengaturan' }); return false; };

    // ----- Verifikasi 2 Langkah (2FA) -----
    if (p === '/api/2fa/status' && req.method === 'GET') {
      return send(res, 200, { enabled: !!(config.twofa && config.twofa.enabled) });
    }
    if (p === '/api/2fa/setup' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      pending2fa = totp.genSecret();
      return send(res, 200, { secret: pending2fa, uri: totp.otpauthURI(pending2fa, config.admin.user, config.appName || 'NMS') });
    }
    if (p === '/api/2fa/enable' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const bb = await readBody(req); const otp = String(bb.otp || '').trim();
      if (!pending2fa) return send(res, 400, { error: 'Klik "Setup" dulu untuk membuat kunci baru.' });
      if (!totp.verify(pending2fa, otp)) return send(res, 400, { error: 'Kode salah / kedaluwarsa. Coba kode terbaru.' });
      config.twofa = { enabled: true, secret: pending2fa }; pending2fa = null; saveConfig();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/2fa/disable' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const bb = await readBody(req); const otp = String(bb.otp || '').trim();
      if (config.twofa && config.twofa.enabled && !totp.verify(config.twofa.secret, otp)) return send(res, 400, { error: 'Kode salah. Masukkan kode aktif untuk menonaktifkan.' });
      config.twofa = { enabled: false, secret: '' }; pending2fa = null; saveConfig();
      return send(res, 200, { ok: true });
    }

    // === MODE DEMO (config.demoLock): boleh melihat & membuka semua form, tapi
    //     SEMUA aksi menyimpan/mengubah diblokir — data demo aman dicoba-coba ===
    if (config.demoLock && req.method !== 'GET' && !DEMO_ALLOW.has(p)) {
      return send(res, 200, { ok: false, demo: true, error: '🔒 Mode DEMO — perubahan tidak disimpan. Versi penuh: hubungi SODIK GAGEGO (WA 0816794650).' });
    }

    if (p === '/api/update/info') {
      if (!isAdmin) return needAdmin();
      return send(res, 200, { version: APP_VERSION, backups: updater.listBackups() });
    }
    if (p === '/api/update/check') {
      if (!isAdmin) return needAdmin();
      return send(res, 200, await online.check(APP_VERSION, u.searchParams.get('force') === '1'));
    }
    if (p === '/api/update/online' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); if (updBusy) return send(res, 429, { error: 'Update sedang berjalan' });
      updBusy = true;
      try {
        const d = await online.download(APP_VERSION);
        // cadangan data otomatis (3 terakhir) di STB, selain backup yang di-download admin
        const dir = path.join(DATA, 'auto-backup'); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'NMS-sebelum-v' + d.version + '-' + Date.now() + '.json'), vault.encryptString(ROOT, dataBundle().toString('utf8')), { mode: 0o600 });
        for (const f of fs.readdirSync(dir).filter((x) => /^NMS-sebelum-.*\.json$/.test(x)).sort((a, b) => fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs).slice(3)) fs.unlinkSync(path.join(dir, f));
        const r = updater.applyUpdate(d.buf); scheduleRestart(1500); return send(res, 200, { ok: true, ...r, version: d.version, restarting: true });
      } catch (e) { return send(res, 400, { error: 'Update gagal: ' + e.message }); } finally { updBusy = false; }
    }
    if (p === '/api/update' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      let buf; try { buf = await readRaw(req, 60 * 1024 * 1024); } catch (e) { return send(res, 400, { error: e.message }); }
      if (!buf || buf.length < 50) return send(res, 400, { error: 'File update kosong' });
      try { const r = updater.applyUpdate(buf); scheduleRestart(1500); return send(res, 200, { ok: true, ...r, restarting: true }); }
      catch (e) { return send(res, 400, { error: 'Gagal memasang update: ' + e.message }); }
    }
    if (p === '/api/update/rollback' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req);
      try { const r = updater.rollback(b.id || null); scheduleRestart(1500); return send(res, 200, { ok: true, ...r, restarting: true }); }
      catch (e) { return send(res, 400, { error: 'Gagal mengembalikan versi: ' + e.message }); }
    }
    if (p === '/api/restart' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      scheduleRestart(800);
      return send(res, 200, { ok: true, restarting: true });
    }

    // ---- Backup MikroTik ----
    if (p === '/api/mtbackup') {
      if (!isAdmin) return needAdmin();
      const c = config.mtBackup || {};
      const allR = config.routers.filter((r) => (r.kind || 'mikrotik') === 'mikrotik' && !r.demo).map((r) => ({ id: r.id, name: r.name, hasCred: !!r.user }));
      return send(res, 200, { enabled: !!c.enabled, freq: c.freq || 'daily', time: c.time || '02:00', keep: +c.keep || 7, ftpPort: +c.ftpPort || 21, routers: Array.isArray(c.routers) ? c.routers : null, running: bakRunning, log: bakLog, backups: mtbackup.listBackups(BACKUP_DIR), allRouters: allR });
    }
    if (p === '/api/mtbackup/config' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req); const c = config.mtBackup || (config.mtBackup = {});
      c.enabled = !!b.enabled;
      c.freq = (b.freq === 'weekly') ? 'weekly' : 'daily';
      if (/^\d{1,2}:\d{2}$/.test(b.time || '')) c.time = b.time.padStart(5, '0');
      c.keep = Math.min(60, Math.max(1, +b.keep || 7));
      c.ftpPort = Math.min(65535, Math.max(1, +b.ftpPort || 21));
      c.routers = Array.isArray(b.routers) ? b.routers.map(String) : null; // null = semua
      saveConfig();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/mtbackup/run' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req).catch(() => ({}));
      const r = await runBackups(Array.isArray(b.ids) && b.ids.length ? b.ids : null);
      return send(res, 200, r);
    }
    if (p === '/api/mtbackup/delete' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req); const safe = bakSafePath(b.f || '');
      if (!safe) return send(res, 400, { error: 'Nama file tidak valid' });
      try { fs.unlinkSync(safe); } catch (e) {}
      return send(res, 200, { ok: true });
    }
    if (p === '/api/mtbackup/file') {
      if (!isAdmin) return needAdmin();
      const safe = bakSafePath(u.searchParams.get('f') || '');
      if (!safe || !fs.existsSync(safe)) return send(res, 404, { error: 'File tidak ada' });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + path.basename(safe) + '"', 'Cache-Control': 'no-store' });
      return fs.createReadStream(safe).pipe(res);
    }
    if (p === '/api/apk') {
      const apk = path.join(PUB, 'nms-monitor.apk');
      if (!fs.existsSync(apk)) return send(res, 404, { error: 'APK tidak tersedia' });
      res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': 'attachment; filename="NMS-Monitor.apk"', 'Cache-Control': 'no-store' });
      return fs.createReadStream(apk).pipe(res);
    }

    // ---- Lisensi ----
    if (p === '/api/license') {
      const lim = licLimits(); const t = LICENSE_TIERS[lim.tier];
      const counts = { mik: config.routers.filter((x) => !x.demo && (x.kind || 'mikrotik') !== 'olt').length, olt: config.routers.filter((x) => !x.demo && (x.kind || '') === 'olt').length };
      return send(res, 200, { appId: config.appId, tier: lim.tier, tierName: t.name, mik: lim.mik, olt: lim.olt, counts, version: APP_VERSION, dev: { name: 'SODIK GAGEGO', wa: '0816794650', fb: 'SODIK GAGEGO' }, prices: [1, 2, 3, 4].map((i) => ({ tier: i, name: LICENSE_TIERS[i].name, price: LICENSE_TIERS[i].price })) });
    }
    if (p === '/api/license/activate' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req); const key = String(b.key || '').trim();
      const tier = validateLicKey(config.appId, key);
      if (!tier) return send(res, 400, { error: 'Kode lisensi tidak cocok dengan ID aplikasi ini.' });
      config.licenseKey = key; saveConfig();
      return send(res, 200, { ok: true, tier, tierName: LICENSE_TIERS[tier].name });
    }

    // ---- Create / cek akun PPPoE ----
    if (p === '/api/pppoe/profiles') {
      if (!isAdmin) return needAdmin();
      const r = routerById(u.searchParams.get('id')); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      try { const profiles = await listProfiles(r); return send(res, 200, { profiles }); } catch (e) { return send(res, 200, { profiles: [], error: e.message }); }
    }
    if (p === '/api/pppoe/check' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req); const r = routerById(b.id); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      try { const c = await checkPppoe(r, { name: b.name, remoteIp: b.remoteIp }); return send(res, 200, c); } catch (e) { return send(res, 500, { error: e.message }); }
    }
    if (p === '/api/pppoe/create' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req); const r = routerById(b.id); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      const name = String(b.name || '').trim(); if (!name) return send(res, 400, { error: 'Nama wajib diisi' });
      try { const out = await createPppoe(r, { name, password: String(b.password || ''), localIp: String(b.localIp || '').trim(), remoteIp: String(b.remoteIp || '').trim(), profile: String(b.profile || '').trim() }); return send(res, 200, out); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === '/api/pppoe/isolir' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      if (curTier() <= 0) return send(res, 403, { error: 'Fitur Isolir perlu lisensi berbayar.' });
      const b = await readBody(req); const r = routerById(b.id); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      try { const out = await isolirSet(r, b.ip, b.name, !!b.on); return send(res, 200, out); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === '/api/pppoe/isolir') {
      if (!isAdmin) return needAdmin();
      const r = routerById(u.searchParams.get('id')); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      try { return send(res, 200, { list: await isolirList(r), name: isoName(r) }); } catch (e) { return send(res, 200, { list: [], error: friendlyRosError(e) }); }
    }
    // ====== Isolir: setelan redirect (address-list, IP akses, port) ======
    if (p === '/api/isolir/config') {
      if (!isAdmin) return needAdmin();
      if (req.method === 'POST') {
        if (curTier() <= 0) return send(res, 403, { error: 'Fitur Isolir perlu lisensi berbayar.' });
        const b = await readBody(req);
        config.isolir = { list: (String(b.list || '').trim() || 'ADRESS IP POOL ISOLIR').slice(0, 60), accessIp: String(b.accessIp || '').trim().slice(0, 40), port: Math.min(65535, Math.max(1, +b.port || 8088)) };
        config.isolirList = config.isolir.list; setIsoName(config.isolirList);
        saveConfig(); return send(res, 200, { ok: true, ...config.isolir });
      }
      const c = config.isolir || { list: config.isolirList || 'ADRESS IP POOL ISOLIR', accessIp: '', port: 8088 };
      return send(res, 200, { paid: curTier() > 0, appName: config.appName, ...c });
    }
    // ====== Monitor SFP (bisa BANYAK MikroTik/CRS — di luar dashboard) ======
    if (p === '/api/sfp/config') {
      if (!isAdmin) return needAdmin();
      if (!Array.isArray(config.sfpRouters)) config.sfpRouters = (config.sfpRouter && config.sfpRouter.host) ? [Object.assign({ id: 'sfp1' }, config.sfpRouter)] : [];
      if (req.method === 'POST') {
        const b = await readBody(req);
        if (b.remove) { config.sfpRouters = config.sfpRouters.filter((x) => x.id !== b.remove); saveConfig(); return send(res, 200, { ok: true }); }
        const data = { name: String(b.name || '').slice(0, 40) || 'MikroTik SFP', host: String(b.host || '').trim().slice(0, 60), port: Math.min(65535, Math.max(1, +b.port || 8728)), user: String(b.user || '').slice(0, 40), ssl: !!b.ssl };
        if (b.id) { const r = config.sfpRouters.find((x) => x.id === b.id); if (!r) return send(res, 404, { error: 'MikroTik SFP tidak ada' }); Object.assign(r, data); if (b.password !== undefined && b.password !== '') r.password = String(b.password); }
        else { if (config.sfpRouters.length >= 10) return send(res, 400, { error: 'Maksimal 10 MikroTik SFP' }); data.id = 'sfp' + Date.now().toString(36); data.password = String(b.password || ''); config.sfpRouters.push(data); }
        saveConfig(); return send(res, 200, { ok: true });
      }
      return send(res, 200, { paid: curTier() > 0, routers: config.sfpRouters.map((r) => ({ id: r.id, name: r.name, host: r.host, port: r.port, user: r.user, hasPass: !!r.password, ssl: !!r.ssl })) });
    }
    if (p === '/api/sfp') {
      if (!(isAdmin || viewerPerm(sess, 'sfp'))) return send(res, 403, { error: 'Tidak diizinkan.' });
      if (curTier() <= 0) return send(res, 403, { error: 'Fitur Monitor SFP perlu lisensi berbayar.' });
      const rs = Array.isArray(config.sfpRouters) ? config.sfpRouters : [];
      if (!rs.length) return send(res, 200, { groups: [Object.assign({ id: 'demo', name: 'Contoh (demo)' }, demoSfp())] });
      const groups = [];
      for (const r of rs) { try { const d = await readSfp(r, 10); groups.push(Object.assign({ id: r.id, name: r.name, host: r.host }, d)); } catch (e) { groups.push({ id: r.id, name: r.name, host: r.host, ok: false, error: e.message }); } }
      return send(res, 200, { groups });
    }
    // ====== Script Generator (3 alat gratis, sisanya berlisensi) ======
    if (p === '/api/scriptgen') {
      if (req.method !== 'POST') return send(res, 200, { paid: curTier() > 0, tools: scriptgen.list() });
      const b = await readBody(req); try { return send(res, 200, { ok: true, script: scriptgen.make(String(b.id || ''), b.p || {}, curTier() > 0) }); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    // ====== Diagnosis Jaringan ======
    if (p === '/api/diag/uptime') {
      if (!(isAdmin || viewerPerm(sess, 'diag')) || curTier() <= 0) return send(res, 403, { error: 'Tidak diizinkan.' });
      return send(res, 200, { now: Date.now(), targets: uptimeDetail() });
    }
    if (p === '/api/graph') {
      if (!(isAdmin || viewerPerm(sess, 'diag'))) return send(res, 403, { error: 'Tidak diizinkan.' });
      if (curTier() <= 0) return send(res, 403, { error: 'Graphing perlu lisensi berbayar.' });
      if (req.method === 'POST') {
        if (!isAdmin) return needAdmin(); const b = await readBody(req); const seen = new Set();
        const arr = (Array.isArray(b.list) ? b.list : []).map((x) => ({ routerId: String(x.routerId || ''), name: String(x.name || '').trim().slice(0, 80) })).filter((x) => { const r = routerById(x.routerId), k = x.routerId + '|' + x.name; if (!x.name || !r || (r.kind || 'mikrotik') === 'olt' || seen.has(k)) return false; seen.add(k); return true; });
        if (arr.length > 3) return send(res, 400, { error: 'Maksimal 3 interface' });
        config.graphIfaces = arr; saveConfig(); setTimeout(graph.tick, 100); return send(res, 200, { ok: true });
      }
      const range = ['d', 'w', 'm'].includes(u.searchParams.get('range')) ? u.searchParams.get('range') : 'd'; const R = graph.RES[range];
      const list = graphSel().filter((s) => canSeeRouter(sess, routerById(s.routerId))).map((s) => Object.assign(graph.get(s, range), { router: routerById(s.routerId).name }));
      return send(res, 200, { now: Date.now(), step: R.step, keep: R.keep, list });
    }
    if (p === '/api/graph/ifaces') {
      if (!isAdmin) return needAdmin(); const r = routerById(u.searchParams.get('id')); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      if (r.demo) return send(res, 200, { ifaces: ['ether1', 'ether2', 'sfp1', 'bridge-lan', 'vlan100'].map((n) => ({ name: n, type: 'ether', running: true })) });
      try { return send(res, 200, { ifaces: await listInterfaces(r) }); } catch (e) { return send(res, 200, { ifaces: [], error: friendlyRosError(e) }); }
    }
    // ====== Port Checker: cek port, ping, remote IP lokal (khusus admin) ======
    if (p.startsWith('/api/net/') && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); if (curTier() <= 0) return send(res, 403, { error: 'Port Checker perlu lisensi berbayar.' });
      const b = await readBody(req); const ip = String(b.ip || '').trim();
      if (p === '/api/net/ping') {
        if (!isIPv4(ip)) return send(res, 400, { error: 'IP tidak valid. Contoh: 192.168.50.20' });
        if (b.via && b.via !== 'stb') {
          const r = routerById(b.via); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
          try { return send(res, 200, { ok: true, ...(await pingFromRouter(r, ip, 5)) }); } catch (e) { return send(res, 200, { error: friendlyRosError(e) }); }
        }
        const replies = []; for (let i = 0; i < 5; i++) { const x = await icmpPing(ip); if (!x) return send(res, 200, { error: 'Perintah ping tidak ada di STB. Pasang: apt install -y iputils-ping' }); replies.push({ seq: i + 1, ms: x.up ? x.ms : null, timeout: !x.up }); }
        const oks = replies.filter((x) => !x.timeout), ms = oks.filter((x) => x.ms != null); return send(res, 200, { ok: true, sent: 5, received: oks.length, loss: Math.round((1 - oks.length / 5) * 100), avg: ms.length ? +(ms.reduce((a, x) => a + x.ms, 0) / ms.length).toFixed(1) : null, replies });
      }
      if (!isIPv4(ip)) return send(res, 400, { error: 'IP tidak valid. Contoh: 192.168.50.20 atau 10.10.1.5' });
      if (!(await localIp(ip))) return send(res, 400, { error: 'IP ini bukan jaringan lokal Anda. Kalau memang lokal, pasang dulu jaringannya di MikroTik (IP → Addresses).' });
      if (p === '/api/net/port') {
        let ports; try { ports = parsePorts(b.ports); } catch (e) { return send(res, 400, { error: e.message }); }
        return send(res, 200, { ok: true, ip, ports: await Promise.all(ports.map((x) => checkPort(ip, x))) });
      }
      if (p === '/api/net/remote') {
        if (!remoteOn()) return send(res, 400, { error: 'Zero Trust Tunneling masih OFF', zt: true });
        const https = !!b.https, port = b.port ? +b.port : (https ? 443 : 80); if (!Number.isInteger(port) || port < 1 || port > 65535) return send(res, 400, { error: 'Port tidak valid' });
        return send(res, 200, { ok: true, url: remote.ticket({ ip, port, https }, sess.token) });
      }
    }
    if (p === '/api/upstream') {
      if (!(isAdmin || viewerPerm(sess, 'diag'))) return send(res, 403, { error: 'Tidak diizinkan.' });
      if (curTier() <= 0) return send(res, 403, { error: 'Upstream Detector perlu lisensi berbayar.' });
      const id = req.method === 'POST' ? (await readBody(req)).id : u.searchParams.get('id');
      const r = routerById(id); if (!r || (r.kind || 'mikrotik') === 'olt' || !canSeeRouter(sess, r)) return send(res, 404, { error: 'MikroTik tidak ada' });
      let j = upstJob.get(r.id);
      if (req.method === 'POST' && !(j && j.running)) {
        if ([...upstJob.values()].filter((x) => x.running).length >= 2) return send(res, 429, { error: 'Masih ada deteksi lain yang berjalan. Tunggu sebentar.' });
        upstStart(r); j = upstJob.get(r.id);
      }
      return send(res, 200, { running: !!(j && j.running), stage: j ? j.stage : '', error: j ? j.error : '', result: upstRes[r.id] || null });
    }
    if (p === '/api/diagnosis') {
      if (!(isAdmin || viewerPerm(sess, 'diag'))) return send(res, 403, { error: 'Tidak diizinkan.' });
      if (curTier() <= 0) return send(res, 403, { error: 'Fitur Diagnosis perlu lisensi berbayar.' });
      return send(res, 200, { dc: { daily: dcTop(1, 12), weekly: dcTop(7, 12), monthly: dcTop(30, 12) }, uptime: uptimeDiag(), bwTop: bwTopAccounts(12) });
    }
    // ====== Backup / Restore DATA aplikasi (semua setelan) ======
    if (p === '/api/backup/data') {
      if (!isAdmin) return needAdmin();
      const buf = dataBundle();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="NMS-backup-' + dayKey() + '.json"', 'Cache-Control': 'no-store' });
      return res.end(buf);
    }
    if (p === '/api/restore/data' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      let buf; try { buf = await readRaw(req, 20 * 1024 * 1024); } catch (e) { return send(res, 400, { error: e.message }); }
      let txt = buf.toString('utf8');
      if (vault.isEncrypted(txt)) { try { txt = vault.decryptString(ROOT, txt); } catch (e) { return send(res, 400, { error: 'Backup terenkripsi ini hanya bisa dipulihkan di STB asalnya. Untuk pindah mesin, pakai file backup unduhan biasa.' }); } }
      let b; try { b = JSON.parse(txt); } catch (e) { return send(res, 400, { error: 'File backup tidak valid (bukan JSON).' }); }
      if (!b || b.app !== 'NMS' || !b.config) return send(res, 400, { error: 'File ini bukan backup data NMS.' });
      try {
        config = b.config; saveConfig();
        if (b.uptime && typeof b.uptime === 'object') { uptimeState = b.uptime; saveUptime(); }
        if (b.dcHistory && typeof b.dcHistory === 'object') { dcHistory = b.dcHistory; saveDcHist(); }
        scheduleRestart(1200);
        return send(res, 200, { ok: true, restarting: true });
      } catch (e) { return send(res, 400, { error: 'Gagal restore: ' + e.message }); }
    }
    if (p === '/api/pppoe/delete' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
      const b = await readBody(req); const r = routerById(b.id); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      try { const out = await deletePppoe(r, b.name); return send(res, 200, out); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === '/api/pppoe/list') {
      if (!isAdmin) return needAdmin();
      const r = routerById(u.searchParams.get('id')); if (!r || (r.kind || 'mikrotik') === 'olt') return send(res, 404, { error: 'MikroTik tidak ada' });
      try { return send(res, 200, { secrets: await listSecrets(r) }); } catch (e) { return send(res, 200, { secrets: [], error: e.message }); }
    }

    // ---- GET (admin & viewer) ----
    if (p === '/api/me') return send(res, 200, { role: sess.role, appName: config.appName, appIcon: config.appIcon, appLogo: config.appLogo || '', myPerms: (sess.role === 'viewer' ? ((viewerObj(sess) || {}).perms || {}) : null) });
    if (p === '/api/routers') {
      return send(res, 200, { maxRouters: licLimits().mik, maxOlt: licLimits().olt, routers: config.routers.filter((r) => canSeeRouter(sess, r)).map((r) => {
        const st = pollers.get(r.id)?.state || {}; const us = st.users || [];
        return { id: r.id, name: r.name, location: r.location || '', kind: r.kind || 'mikrotik', demo: !!r.demo, connected: !!st.connected, error: st.error || null, online: us.filter((x) => x.online).length, offline: us.filter((x) => !x.online).length };
      }) });
    }
    if (p === '/api/status') {
      const r = routerById(u.searchParams.get('id')); if (!r) return send(res, 404, { error: 'Router tidak ada' });
      if (!canSeeRouter(sess, r)) return send(res, 404, { error: 'Router tidak ada' });
      const st = pollers.get(r.id)?.state;
      dcRollover(); const cmap = dcState.counts[r.id] || {};
      const dcList = Object.values(cmap).sort((a, b) => (b.count - a.count) || (b.last - a.last));
      let outState = st;
      if (st && st.users) {
        const meta = clientsMeta[r.id] || {};
        let users = (r.kind || 'mikrotik') === 'olt' ? st.users.map((x) => meta[x.name] ? { ...x, label: meta[x.name].label || '', paket: meta[x.name].paket || '', ...F_META(meta[x.name]) } : x) : st.users.map((x) => mergeMeta(x, meta[x.name]));
        let onuInfo = null;
        // Tampilan OLT langsung: beri sebab offline tiap ONU
        if ((r.kind || 'mikrotik') === 'olt') users = users.map((x) => x.online ? x : { ...x, cause: causeOf(x.sn, false) });
        if ((r.kind || 'mikrotik') !== 'olt' && config.macSync && config.macSync.enabled !== false) {
          const om = buildOnuMap(); const matched = new Set(); const lk = (name) => r.id + '|' + name;
          if (om.size) users = users.map((x) => {
            if (x.type !== 'pppoe') return x;
            let o = null, k = null; const man = onuManual[lk(x.name)];
            // 1) tautan manual = prioritas
            if (man) { const km = normMac(man, config.macSync); const om2 = om.get(km); if (om2) { o = om2; k = km; } }
            // 2) auto cocok via caller-id
            if (!o && x.callerId) { k = normMac(x.callerId, config.macSync); o = k && om.get(k); if (o && onuLink[lk(x.name)] !== o.sn) { onuLink[lk(x.name)] = o.sn; linkDirty = true; } }
            // 3) cache link auto sebelumnya
            if (!o && onuLink[lk(x.name)]) { const k2 = normMac(onuLink[lk(x.name)], config.macSync); const o2 = om.get(k2); if (o2) { o = o2; k = k2; } }
            if (o) { matched.add(k); const cause = (!x.online) ? (o.online ? { code: 'pppoe', text: 'ONU online, sesi PPPoE putus', hint: 'Kemungkinan masalah PPPoE / router pelanggan, bukan fiber' } : o.cause) : null; return { ...x, rx: o.rx, rxLast: (o.rx != null ? o.rx : o.lastRx), onuDistance: o.distance, onuName: o.name, onuSn: o.sn, onuOlt: o.olt, onuOltId: o.oltId, onuIndex: o.index, onuManual: !!man, cause }; }
            if (man || onuLink[lk(x.name)]) return { ...x, onuSn: man || onuLink[lk(x.name)], onuManual: !!man }; // offline: tetap bisa buka histori
            return x;
          });
          const unmatched = [...om.entries()].filter(([k]) => !matched.has(k)).map(([k, o]) => ({ sn: o.sn, name: o.name, rx: o.rx, distance: o.distance, online: o.online, olt: o.olt, oltId: o.oltId, index: o.index, cause: o.cause }));
          onuInfo = { total: om.size, matched: matched.size, unmatched };
        }
        outState = { ...st, users, onu: onuInfo };
      }
      return send(res, 200, { now: Date.now(), router: publicRouter(r), state: outState, dc: { day: dcState.day, limit: config.dcLimit, list: dcList }, bw: bwTotals(r.id), remote: remoteOn() });
    }
    if (p === '/api/events') {
      const since = +u.searchParams.get('since') || 0;
      return send(res, 200, { now: Date.now(), lastId: eventSeq, events: events.filter((e) => { const r = routerById(e.routerId); return e.id > since && r && canSeeRouter(sess, r); }).slice(-80) });
    }
    if (p === '/api/config' && req.method === 'GET') {
      return send(res, 200, { role: sess.role, pollInterval: config.pollInterval, dcLimit: config.dcLimit, appName: config.appName, appIcon: config.appIcon, maxRouters: licLimits().mik, maxOlt: licLimits().olt, licTier: curTier(),
        pingServers: config.pingServers, uptimeTargets: config.uptimeTargets || [], bwIfaces: config.bwIfaces || [], appLogo: config.appLogo || '', notify: config.notify,
        admin: { user: config.admin.user }, viewers: (config.viewers || []).map((v) => ({ user: v.user, enabled: v.enabled !== false, locations: Array.isArray(v.locations) ? v.locations : (v.location ? [v.location] : []), perms: v.perms || {} })), maxViewers: MAX_VIEWERS, remoteUrl: isAdmin ? (config.remoteUrl || '') : '', remoteEnabled: config.remoteEnabled === true, macSync: config.macSync, cmtSync: cmtOn(), myPerms: (sess.role === 'viewer' ? ((viewerObj(sess) || {}).perms || {}) : null),
        widgets: (config.widgets && Array.isArray(config.widgets[sess.role])) ? config.widgets[sess.role] : null,
        routers: config.routers.map(publicRouter) });
    }
    if (p === '/api/remote/open' && req.method === 'POST') {
      const b = await readBody(req); const r = routerById(b.id);
      if (!r || !canSeeRouter(sess, r)) return send(res, 404, { error: 'Router tidak ada' });
      if (!remoteAllowed(sess)) return send(res, 403, { error: 'Akun ini belum diizinkan remote router. Minta admin mencentang izin Remote Router.' });
      if (curTier() <= 0) return send(res, 403, { error: '🔒 Remote luar jaringan khusus versi berlisensi. Versi Free hanya remote lokal.' });
      if (!remoteOn()) return send(res, 400, { error: 'Remote luar jaringan sedang OFF (menu Aksi → Zero Trust Tunneling)' });
      // hanya IP pelanggan yang sedang online di MikroTik ini
      const c = ((pollers.get(r.id)?.state?.users) || []).find((x) => x.online && (x.ip || x.target) === b.ip);
      if (!c || !isIPv4(b.ip)) return send(res, 400, { error: 'Pelanggan tidak online / IP tidak dikenal' });
      const port = +r.onuPort || (r.onuHttps ? 443 : 80);
      return send(res, 200, { ok: true, url: remote.ticket({ ip: b.ip, port, https: !!r.onuHttps }, sess.token) });
    }
    if (p === '/api/config/remote' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      if (curTier() <= 0) return send(res, 403, { error: '🔒 Remote luar jaringan khusus versi berlisensi.' });
      const raw = String(b.url || '').trim(); const on = b.enabled === true;
      if (on && !raw) return send(res, 400, { error: 'Isi subdomain remote dulu sebelum diaktifkan.' });
      if (raw) {
        const x = parseUrl(raw);
        if (!x || !x.hostname.includes('.')) return send(res, 400, { error: 'Alamat tidak valid. Contoh: https://remote.domainanda.com' });
        const now = String(req.headers.host || '').toLowerCase();
        if (x.host === now || x.hostname === now.split(':')[0]) return send(res, 400, { error: 'Harus subdomain LAIN, bukan alamat aplikasi NMS ini.' });
        config.remoteUrl = x.origin;
      } else config.remoteUrl = '';
      config.remoteEnabled = on;
      saveConfig(); return send(res, 200, { ok: true, url: config.remoteUrl, enabled: on });
    }
    if (p === '/api/ping' && req.method === 'POST') {
      const b = await readBody(req); const r = routerById(b.id);
      if (!r) return send(res, 404, { error: 'Router tidak ada' });
      if (!isIPv4(b.ip)) return send(res, 400, { error: 'IP tidak valid' });
      try { return send(res, 200, { ok: true, ...(await pingFromRouter(r, b.ip, 10)) }); }
      catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/router/test' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req); const saved = b.id ? routerById(b.id) : null;
      if (saved && saved.demo) return send(res, 200, { ok: true, identity: 'RB4011 (DEMO)', version: '7.16', board: 'RB4011', pppActive: 40 });
      const cfg = { host: b.host || saved?.host, port: +b.port || saved?.port || 8728, user: b.user || saved?.user, password: (b.password !== undefined && b.password !== '') ? b.password : (saved?.password || ''), ssl: b.ssl !== undefined ? !!b.ssl : !!saved?.ssl };
      if (!cfg.host) return send(res, 400, { error: 'Isi IP MikroTik dulu' });
      if (!cfg.user) return send(res, 200, { ok: false, error: 'Isi user MikroTik dulu' });
      try { return send(res, 200, await testRouter(cfg)); } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/interfaces' && req.method === 'POST') {
      const b = await readBody(req); const saved = b.id ? routerById(b.id) : null;
      if (saved && saved.demo) return send(res, 200, { ok: true, interfaces: [{ name: 'ether1', type: 'ether', running: true }, { name: 'ether2', type: 'ether', running: true }, { name: 'sfp1', type: 'ether', running: false }] });
      const cfg = { host: b.host || saved?.host, port: +b.port || saved?.port || 8728, user: b.user || saved?.user, password: b.password || saved?.password || '', ssl: b.ssl !== undefined ? !!b.ssl : !!saved?.ssl };
      if (!cfg.host) return send(res, 400, { error: 'Isi IP MikroTik dulu' });
      try { return send(res, 200, { ok: true, interfaces: await listInterfaces(cfg) }); } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }

    // ---- POST/DELETE (admin saja) ----
    if (p === '/api/profiles') {
      const r = routerById(u.searchParams.get('id')); if (!r) return send(res, 404, { error: 'Router tidak ada' });
      try { return send(res, 200, { ok: true, profiles: await listProfiles(r) }); } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/client/profile' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req); const r = routerById(b.id);
      if (!r) return send(res, 404, { error: 'Router tidak ada' });
      if (!b.name || !b.profile) return send(res, 400, { error: 'Data kurang' });
      try {
        if (r.demo) { const pl = pollers.get(r.id); if (pl && pl.users) { const us = pl.users.find((x) => x.name === b.name); if (us) us.profile = b.profile; } return send(res, 200, { ok: true }); }
        await setClientProfile(r, String(b.name), String(b.profile)); return send(res, 200, { ok: true });
      } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/config/interval' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req); config.pollInterval = Math.min(60, Math.max(2, +b.pollInterval || 3)); if (b.dcLimit !== undefined) config.dcLimit = Math.min(20, Math.max(1, +b.dcLimit || 6)); saveConfig(); return send(res, 200, { ok: true });
    }
    if (p === '/api/config/widgets' && req.method === 'POST') {
      const b = await readBody(req);
      if (!Array.isArray(b.layout)) return send(res, 400, { error: 'Layout tidak valid' });
      const seen = {};
      const clean = b.layout.filter((w) => w && typeof w.id === 'string' && !seen[w.id] && (seen[w.id] = 1))
        .slice(0, 12).map((w) => ({ id: String(w.id).slice(0, 24), size: w.size === 'lg' ? 'lg' : 'sm' }));
      if (!config.widgets || typeof config.widgets !== 'object') config.widgets = {};
      config.widgets[sess.role] = clean;
      saveConfig();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/config/pingservers' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      const arr = (Array.isArray(b.servers) ? b.servers : []).map((s) => ({ host: String(s.host || '').trim(), name: String(s.name || s.host || '').trim().slice(0, 20) })).filter((s) => s.host).slice(0, 8);
      config.pingServers = arr.length ? arr : config.pingServers; saveConfig();
      for (const pr of pollers.values()) if (pr.state) pr.state.sites = config.pingServers.map((x) => ({ host: x.host, name: x.name, status: 'wait', avg: null }));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/uptime' && req.method !== 'POST') {
      const list = (config.uptimeTargets || []).map((t) => {
        const s = uptimeState[t.host] || {};
        const pct = s.totalCount ? (s.upCount / s.totalCount * 100) : null;
        return { host: t.host, label: t.label || t.host, up: s.up === true, unknown: s.up == null, lastMs: s.lastMs != null ? s.lastMs : null, via: s.via || '', since: s.since || null, pct: pct == null ? null : Math.round(pct * 100) / 100, checks: s.totalCount || 0, hist: (s.hist || []).slice(-40) };
      });
      return send(res, 200, { targets: list });
    }
    if (p === '/api/uptime' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      const arr = (Array.isArray(b.targets) ? b.targets : []).map((t) => ({ host: String(t.host || '').trim().replace(/^https?:\/\//i, '').replace(/[\/:].*$/, '').slice(0, 100), label: String(t.label || t.host || '').trim().slice(0, 24) })).filter((t) => /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(t.host)).slice(0, 10);
      const keep = new Set(arr.map((t) => t.host));
      for (const h of Object.keys(uptimeState)) if (!keep.has(h)) delete uptimeState[h]; // buang riwayat host yg dihapus
      config.uptimeTargets = arr; saveConfig(); saveUptime(); setTimeout(uptimeTick, 300);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/bwrates') {
      const list = (config.bwIfaces || []).slice(0, 5);
      // kelompokkan per router agar 1 koneksi per MikroTik
      const byRouter = new Map();
      for (const it of list) { if (!byRouter.has(it.routerId)) byRouter.set(it.routerId, []); byRouter.get(it.routerId).push(it.name); }
      const rateMap = {};
      await Promise.all([...byRouter.entries()].map(async ([rid, names]) => {
        const r = routerById(rid); if (!r || (r.kind || 'mikrotik') === 'olt') return;
        try { const rates = await interfaceRates(r, names); for (const rr of rates) rateMap[rid + '|' + rr.name] = rr; } catch (e) {}
      }));
      const out = list.map((it) => { const rr = rateMap[it.routerId + '|' + it.name]; const rn = (routerById(it.routerId) || {}).name || ''; return { label: it.label || it.name, name: it.name, router: rn, rx: rr ? rr.rx : null, tx: rr ? rr.tx : null, running: rr ? rr.running : false, ok: !!rr }; });
      return send(res, 200, { ifaces: out });
    }
    if (p === '/api/bwifaces' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      const arr = (Array.isArray(b.ifaces) ? b.ifaces : []).map((t) => ({ routerId: String(t.routerId || '').trim(), name: String(t.name || '').trim().slice(0, 40), label: String(t.label || t.name || '').trim().slice(0, 24) })).filter((t) => t.routerId && t.name).slice(0, 5);
      config.bwIfaces = arr; saveConfig();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/uptime/reset' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      if (b.host) { if (uptimeState[b.host]) { uptimeState[b.host].upCount = 0; uptimeState[b.host].totalCount = 0; uptimeState[b.host].since = Date.now(); uptimeState[b.host].hrs = {}; uptimeState[b.host].days = {}; } }
      else for (const h of Object.keys(uptimeState)) { uptimeState[h].upCount = 0; uptimeState[h].totalCount = 0; uptimeState[h].since = Date.now(); uptimeState[h].hrs = {}; uptimeState[h].days = {}; }
      saveUptime(); return send(res, 200, { ok: true });
    }
    if (p === '/api/config/notify' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      config.notify = { connect: !!b.connect, down: !!b.down, minGapSec: Math.min(3600, Math.max(5, +b.minGapSec || 60)) }; saveConfig(); return send(res, 200, { ok: true });
    }
    if (p === '/api/config/macsync' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      config.macSync = { enabled: b.enabled !== false, trimEnd: Math.min(10, Math.max(0, +b.trimEnd || 0)), trimFront: Math.min(10, Math.max(0, +b.trimFront || 0)) };
      saveConfig(); return send(res, 200, { ok: true });
    }
    if (p === '/api/cmtsync') {
      if (!isAdmin) return needAdmin(); const rs = config.routers.filter((r) => !r.demo && (r.kind || 'mikrotik') === 'mikrotik');
      if (req.method === 'POST') {
        const b = await readBody(req);
        if (b.on !== undefined) { config.cmtSync = !!b.on; saveConfig(); return send(res, 200, { ok: true }); }
        const r = rs.find((x) => x.id === b.id); if (!r || !cmtOn()) return send(res, 400, { error: 'MikroTik tidak ada atau sinkron sedang mati' });
        const M = clientsMeta[r.id] || {}, names = cmtPending(r.id).slice(0, 100); let h;
        try { h = await editComments(r, names.map((n) => ({ name: n, fn: (c) => { if (cmt.isData(c)) throw new Error('komentar JSON'); const o = cmt.parse(c), m = F_META(M[n]); if (o.lat === null && !o.mapUrl) Object.assign(o, { lat: m.lat, lng: m.lng, mapUrl: m.mapUrl }); o.note = o.note || m.note; o.alamat = o.alamat || m.alamat; return cmt.build(o); } }))); }
        catch (e) { return send(res, 400, { error: friendlyRosError(e) }); }
        const gagal = []; for (const x of h) { const m = M[x.name]; if (!m) continue; if (x.ok) { m.syn = true; cmtApplied(r.id, x.name, x.comment); } else if (/permission|tertutup|timeout/i.test(x.error || '')) { saveClients(); return send(res, 400, { error: /permission/i.test(x.error) ? 'User API MikroTik belum punya izin write' : x.error, done: h.filter((y) => y.ok).length }); } else { m.skip = true; gagal.push(x.name); } }
        saveClients(); return send(res, 200, { ok: true, done: h.filter((x) => x.ok).length, gagal, left: cmtPending(r.id).length });
      }
      return send(res, 200, { on: cmtOn(), routers: rs.map((r) => ({ id: r.id, name: r.name, left: cmtPending(r.id).length, filled: (pollers.get(r.id)?.state?.users || []).filter((x) => x.type === 'pppoe' && cmt.has(cmt.read(x.comment || ''))).length })) });
    }
    if (p === '/api/config/users' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      // akun yang sandinya diganti / dihapus / dimatikan: sesi lamanya langsung keluar
      const kick = (fn) => { for (const k of Object.keys(sessions)) if (k !== sess.token && fn(sessions[k])) delete sessions[k]; saveSessions(); };
      const nu = String(b.adminUser || '').trim().slice(0, 30);
      const names = (Array.isArray(b.viewers) ? b.viewers : (config.viewers || [])).map((v) => String((v && v.user) || '').trim().slice(0, 30).toUpperCase()).filter(Boolean);
      if (names.includes((nu || config.admin.user).toUpperCase())) return send(res, 400, { error: 'Username teknisi tidak boleh sama dengan admin' });
      if (new Set(names).size !== names.length) return send(res, 400, { error: 'Ada username teknisi yang dobel' });
      if (b.adminPass && String(b.adminPass).length < 4) return send(res, 400, { error: 'Password admin minimal 4 karakter' });
      if (Array.isArray(b.viewers)) for (const v of b.viewers) { const un = String(v.user || '').trim().slice(0, 30); if (un && !v.pass && !(config.viewers || []).some((x) => x.user && x.user.toUpperCase() === un.toUpperCase())) return send(res, 400, { error: 'Isi password untuk teknisi "' + un + '"' }); }
      if (nu) config.admin.user = nu;
      if (b.adminPass) { const ganti = config.admin.pass !== String(b.adminPass); config.admin.pass = String(b.adminPass); if (ganti) kick((x) => (x.role || 'admin') === 'admin'); }
      if (Array.isArray(b.viewers)) {
        const existing = config.viewers || [];
        config.viewers = b.viewers.slice(0, MAX_VIEWERS).map((v, i) => {
          const user = String(v.user || '').trim().slice(0, 30);
          const prev = existing.find((x) => x.user && x.user.toUpperCase() === user.toUpperCase());
          const pass = (v.pass && String(v.pass)) || (prev ? prev.pass : '');
          let locations = Array.isArray(v.locations) ? v.locations : (v.location ? [v.location] : []);
          locations = [...new Set(locations.map((l) => String(l).trim()).filter(Boolean))].slice(0, 20);
          const pp = v.perms || {};
          const perms = { settings: !!pp.settings, custCount: !!pp.custCount, sfp: !!pp.sfp, diag: !!pp.diag, remote: !!pp.remote };
          return user && pass ? { user, pass, enabled: v.enabled !== false, locations, perms } : null;
        }).filter(Boolean);
        kick((x) => x.role === 'viewer' && !config.viewers.some((v) => v.enabled && x.vuser && v.user.toUpperCase() === String(x.vuser).toUpperCase() && existing.some((o) => o.user && o.user.toUpperCase() === v.user.toUpperCase() && o.pass === v.pass)));
      }
      saveConfig(); return send(res, 200, { ok: true });
    }
    if (p === '/api/client/meta' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      if (!b.id || !b.name) return send(res, 400, { error: 'Data kurang' });
      const r = clientsMeta[b.id] || (clientsMeta[b.id] = {});
      const label = String(b.label || '').trim().slice(0, 40);
      const paket = String(b.paket || '').trim().slice(0, 30);
      const note = String(b.note || '').replace(/\r\n?/g, '\n').trim().slice(0, 300);
      const alamat = String(b.alamat || '').replace(/\s*[\r\n]+\s*/g, ', ').trim().slice(0, 160);
      const g = b.mapUrl ? cmt.geo(b.mapUrl) : null; const mapUrl = (g && g.mapUrl) || '';
      let lat = b.lat === '' || b.lat === undefined || b.lat === null ? null : +b.lat;
      let lng = b.lng === '' || b.lng === undefined || b.lng === null ? null : +b.lng;
      if (lat !== null && (isNaN(lat) || lat < -90 || lat > 90)) lat = null;
      if (lng !== null && (isNaN(lng) || lng < -180 || lng > 180)) lng = null;
      if (lat === null || lng === null) lat = lng = null;
      if (g && g.lat !== undefined) { lat = g.lat; lng = g.lng; }
      const baru = { note, alamat, mapUrl: lat === null ? mapUrl : '', lat, lng }, rt = routerById(b.id); let syn = false, warn = '';
      if (b.type === 'pppoe' && cmtOn() && rt && !rt.demo && (rt.kind || 'mikrotik') === 'mikrotik') {
        // hanya kolom yang diubah di form yang ditulis; sisanya ikut isi terbaru di MikroTik (mungkin baru diisi Billing)
        const awal = { ...F_META(b.base), ...(b.base ? {} : { note: null }) };
        const gBeda = awal.lat !== baru.lat || awal.lng !== baru.lng || awal.mapUrl !== baru.mapUrl, own = r[b.name] && !r[b.name].syn;
        const beda = gBeda || awal.note !== note || awal.alamat !== alamat;
        if (beda || (own && cmt.has(r[b.name]))) {
          let h; try { h = (await editComments(rt, [{ name: b.name, fn: (c) => {
            if (cmt.isData(c)) throw new Error('komentar akun ini berisi data aplikasi lain (JSON), tidak diubah');
            const o = cmt.parse(c), geo = o.lat !== null || o.mapUrl;
            if (gBeda || (own && !geo)) Object.assign(o, { lat: baru.lat, lng: baru.lng, mapUrl: baru.mapUrl });
            if (awal.note !== note || (own && !o.note)) o.note = note; if (awal.alamat !== alamat || (own && !o.alamat)) o.alamat = alamat;
            return cmt.build(o);
          } }]))[0]; } catch (e) { h = { error: friendlyRosError(e) }; }
          if (h.error) return send(res, 400, { error: 'Gagal menulis komentar di MikroTik: ' + (/permission/i.test(h.error) ? 'user API belum punya izin write' : h.error) });
          if (h.missing) warn = 'Akun tidak ada di PPP Secret (RADIUS?), jadi hanya tersimpan di NMS'; else { syn = true; cmtApplied(b.id, b.name, h.comment); }
        } else syn = !!(r[b.name] && r[b.name].syn);
      }
      if (!label && !paket && !cmt.has(baru) && !syn) delete r[b.name]; else r[b.name] = { label, paket, ...baru, ...(syn ? { syn: true } : {}) };
      saveClients(); return send(res, 200, { ok: true, syn, warn });
    }
    if (p === '/api/config/app' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      if (b.appName !== undefined && String(b.appName).trim()) config.appName = String(b.appName).trim().slice(0, 40);
      if (b.appIcon) config.appIcon = String(b.appIcon).slice(0, 20);
      if (b.appLogo !== undefined) {
        const lg = String(b.appLogo || '');
        if (lg === '') config.appLogo = '';
        else if (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/.test(lg) && lg.length < 400000) config.appLogo = lg;
        else return send(res, 400, { error: 'Logo harus gambar (PNG/JPG/SVG) < 300 KB' });
      }
      saveConfig(); return send(res, 200, { ok: true });
    }
    if (p === '/api/olt/rxhistory') {
      const key = u.searchParams.get('key') || '';
      const pts = rxHistGet(key);
      const vals = pts.filter((x) => x[1] != null).map((x) => x[1]);
      const stat = vals.length ? { min: Math.min(...vals), max: Math.max(...vals), avg: +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2), last: vals[vals.length - 1] } : null;
      return send(res, 200, { ok: true, points: pts, stat, days: 7 });
    }
    if (p === '/api/olt/link' && req.method === 'POST') {
      if (!isAdmin) return needAdmin();
       const b = await readBody(req);
      if (!b.id || !b.name) return send(res, 400, { error: 'Data kurang' });
      const key = b.id + '|' + b.name;
      if (b.clear) { delete onuManual[key]; } else { if (!b.sn) return send(res, 400, { error: 'SN/MAC ONU kosong' }); onuManual[key] = String(b.sn); }
      manualDirty = true; return send(res, 200, { ok: true });
    }
    if (p === '/api/olt/reboot' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      const r = b.oltId ? routerById(b.oltId) : null;
      if (!r || (r.kind || '') !== 'olt') return send(res, 400, { error: 'OLT tidak ditemukan' });
      if (r.demo) return send(res, 200, { ok: true, demo: true });
      if (b.index === undefined || b.index === null || b.index === '') return send(res, 400, { error: 'Index ONU tidak ada' });
      const cfg = { host: r.host, snmpPort: r.snmpPort, snmpVersion: r.snmpVersion, community: r.community, writeCommunity: r.writeCommunity, rebootOid: r.rebootOid, rebootVal: r.rebootVal };
      try { return send(res, 200, await rebootOnu(cfg, b.index)); } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/olt/deepscan' && req.method === 'POST') {
      // view diizinkan
       const b = await readBody(req);
      const conn = { host: b.host, community: b.community, snmpVersion: b.snmpVersion, snmpPort: +b.snmpPort || 161, rxDivisor: b.rxDivisor || 'auto' };
      if (!conn.host) return send(res, 400, { error: 'Isi IP OLT dulu' });
      try { return send(res, 200, await deepScan(conn)); } catch (e) { return send(res, 200, { ok: false, error: e.message || String(e) }); }
    }
    if (p === '/api/olt/scan' && req.method === 'POST') {
      // view diizinkan
       const b = await readBody(req);
      const conn = { host: b.host, community: b.community, snmpVersion: b.snmpVersion, snmpPort: +b.snmpPort || 161, rxDivisor: b.rxDivisor || 'auto' };
      try { const sys = await sysInfo(conn); const r = await scanOlt(conn, b.currentRx); return send(res, 200, { ok: true, sys, suggest: detectType(sys), ...r }); }
      catch (e) { return send(res, 200, { ok: false, error: e.message || String(e) }); }
    }
    if (p === '/api/olt/diag' && req.method === 'POST') {
      // view diizinkan
       const b = await readBody(req);
      const conn = { host: b.host, community: b.community, snmpVersion: b.snmpVersion, snmpPort: +b.snmpPort || 161, rxDivisor: b.rxDivisor || 'auto' };
      try {
        const sys = await sysInfo(conn); const suggest = detectType(sys);
        const ptype = (b.profileType && b.profileType !== 'auto') ? b.profileType : (suggest || 'hsgq_epon');
        const oids = oidsFor({ profileType: ptype, oids: b.oids });
        const samples = await diagColumns(conn, oids);
        return send(res, 200, { ok: true, sys, suggest, used: ptype, oids, samples });
      } catch (e) { return send(res, 200, { ok: false, error: e.message || String(e) }); }
    }
    if (p === '/api/olt/profiles') {
      return send(res, 200, { ok: true, profiles: Object.keys(OLT_PROFILES).map((k) => ({ key: k, label: OLT_PROFILES[k].label, oids: OLT_PROFILES[k].oids })) });
    }
    if (p === '/api/snmp/test' && req.method === 'POST') {
      if (!isAdmin) return needAdmin(); const b = await readBody(req);
      if (!snmpAvailable) return send(res, 200, { ok: false, error: 'net-snmp belum terpasang di server' });
      if (!b.host) return send(res, 400, { error: 'Isi IP OLT dulu' });
      try { const rows = await snmpTest({ host: b.host, community: b.community || 'public', snmpVersion: b.snmpVersion || '2c', snmpPort: +b.snmpPort || 161 }, b.baseOid, 50); return send(res, 200, { ok: true, rows }); }
      catch (e) { return send(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/config/router/order' && req.method === 'POST') {
      // view diizinkan
       const b = await readBody(req);
      const order = Array.isArray(b.order) ? b.order : [];
      const pos = new Map(order.map((id, i) => [id, i]));
      config.routers.sort((a, z) => (pos.has(a.id) ? pos.get(a.id) : 999) - (pos.has(z.id) ? pos.get(z.id) : 999));
      saveConfig(); return send(res, 200, { ok: true });
    }
    if (p === '/api/config/router' && req.method === 'POST') {
      const b = await readBody(req);
      if (!isAdmin) return needAdmin();
      if (!b.name || !String(b.name).trim()) return send(res, 400, { error: 'Nama router wajib diisi' });
      let r = b.id ? routerById(b.id) : null;
      if (r && !isAdmin && (r.kind || 'mikrotik') !== 'olt') return needAdmin();
      if (!r) {
        const lim = licLimits();
        if (b.kind !== 'olt' && config.routers.filter((x) => !x.demo && (x.kind || 'mikrotik') !== 'olt').length >= lim.mik) return send(res, 400, { error: lim.mik <= 1 ? 'Versi Free hanya 1 MikroTik. Beli lisensi untuk menambah (menu Aplikasi).' : 'Batas lisensi: maksimal ' + lim.mik + ' MikroTik' });
        if (b.kind === 'olt' && config.routers.filter((x) => !x.demo && (x.kind || '') === 'olt').length >= lim.olt) return send(res, 400, { error: lim.olt <= 0 ? 'Fitur OLT perlu lisensi berbayar. Lihat menu Aplikasi untuk beli lisensi.' : 'Batas lisensi: maksimal ' + lim.olt + ' OLT' });
        if (!b.host) return send(res, 400, { error: 'IP / host MikroTik wajib diisi' });
        r = { id: crypto.randomBytes(4).toString('hex') }; config.routers.push(r);
      }
      r.name = String(b.name).trim().slice(0, 40);
      r.location = String(b.location || '').trim().slice(0, 40);
      if (!r.demo) { r.host = String(b.host || r.host || '').trim(); r.port = +b.port || 8728; r.user = String(b.user || '').trim(); r.ssl = !!b.ssl; if (b.password) r.password = String(b.password); }
      r.kind = b.kind === 'olt' ? 'olt' : 'mikrotik';
      if (r.kind === 'olt') {
        r.profileType = (b.profileType === 'auto' || (b.profileType && OLT_PROFILES[b.profileType])) ? b.profileType : 'auto';
        if (!r.demo) { r.host = String(b.host || r.host || '').trim(); r.community = String(b.community || 'public'); r.snmpVersion = b.snmpVersion === '1' ? '1' : '2c'; r.snmpPort = +b.snmpPort || 161; r.rxDivisor = (b.rxDivisor === 'auto' || b.rxDivisor === undefined || b.rxDivisor === '') ? 'auto' : (+b.rxDivisor || 'auto'); }
        if (b.oids && typeof b.oids === 'object') { r.oids = {}; for (const key of ['status', 'rxPower', 'name', 'sn', 'distance']) if (b.oids[key]) r.oids[key] = String(b.oids[key]).trim(); } else r.oids = {};
        r.rebootOid = b.rebootOid ? String(b.rebootOid).trim() : ''; r.writeCommunity = b.writeCommunity ? String(b.writeCommunity).trim() : ''; r.rebootVal = (b.rebootVal !== undefined && b.rebootVal !== '') ? String(b.rebootVal).trim() : '';
      } else {
        r.wanInterface = String(b.wanInterface || '').trim(); r.onuPort = +b.onuPort || 80; r.onuHttps = !!b.onuHttps;
        r.monPppoe = b.monPppoe !== false; r.monStatic = !!b.monStatic;
        if (!r.monPppoe && !r.monStatic) r.monPppoe = true;
      }
      saveConfig(); startPoller(r);
      return send(res, 200, { ok: true, id: r.id });
    }
    if (p === '/api/config/router' && req.method === 'DELETE') {
      const id = u.searchParams.get('id'); const tgt = routerById(id);
      if (!isAdmin) return needAdmin();
      config.routers = config.routers.filter((r) => r.id !== id); stopPoller(id); delete store.data[id]; store.dirty = true; saveConfig();
      return send(res, 200, { ok: true });
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'API tidak ada' });

    if (p === '/' || p === '/index.html') return serveFile(res, '/index.html');
    return serveFile(res, p);
  } catch (e) { send(res, 500, { error: e.message }); }
});

server.on('upgrade', (req, sock, head) => { sock.on('error', () => {}); if (remote.isRemoteHost(req)) remote.upgrade(req, sock, head); else sock.destroy(); });
// Pesan jelas kalau port gagal dibuka (bentrok / tak diizinkan)
server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('*** GAGAL: Port ' + PORT + ' SUDAH DIPAKAI aplikasi lain.');
    console.error('*** Hentikan yang memakai port itu, atau jalankan dengan port lain:  PORT=8090 node server.js');
  } else if (e && e.code === 'EACCES') {
    console.error('*** GAGAL: Tidak boleh memakai port ' + PORT + ' (port < 1024 butuh akses root). Pakai port >= 1024.');
  } else {
    console.error('*** GAGAL membuka port ' + PORT + ':', (e && e.message) || e);
  }
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  _nmsStarted = true;
  console.log('==============================================');
  console.log('  NMS FIBER TRANS NET JUWANA berjalan');
  console.log('  Buka: http://localhost:' + PORT + '  (atau http://IP-PERANGKAT:' + PORT + ')');
  console.log('  Admin: ' + config.admin.user + '  |  Teknisi: ' + ((config.viewers||[]).map(v=>v.user).join(', ') || '-'));
  console.log('  Platform: ' + process.platform + ' · Node ' + process.version + ' · v' + APP_VERSION);
  console.log('==============================================');
});

// Jangan sampai 1 error (mis. dari satu request) mematikan seluruh aplikasi.
process.on('uncaughtException', (e) => console.error('[NMS] Error tak tertangani:', (e && e.stack) || e));
process.on('unhandledRejection', (e) => console.error('[NMS] Promise error:', (e && (e.stack || e.message)) || e));
