// Integrasi OLT lewat SNMP (HSGQ / HIOSO EPON). OID per vendor (enterprise 50224 / 25355).
'use strict';
let snmp = null;
try { snmp = require('net-snmp'); } catch (e) {
  try { snmp = require(require('path').join(__dirname, 'vendor', 'node_modules', 'net-snmp')); } catch (e2) { /* belum terpasang */ }
}

// Profil OID per tipe OLT (cocok dgn NMS-OLT-EPON). Kolom sn = MAC ONU.
// Keluarga chipset BDCOM/Realtek 3320 — dipakai banyak OLT EPON rebadge di Indonesia
const BDCOM_EPON = { status: '1.3.6.1.4.1.3320.101.108.1.2', rxPower: '1.3.6.1.4.1.3320.101.10.5.1.5', name: '1.3.6.1.4.1.3320.101.11.1.1.21', sn: '1.3.6.1.4.1.3320.101.11.1.1.3', distance: '' };
const bdcom = (label) => ({ label, indexParts: 1, oids: BDCOM_EPON, family: 'epon' });
// Keluarga GPON umum (dipakai banyak OLT GPON rebadge) — untuk alias merk
const VSOL_GPON = { status: '1.3.6.1.4.1.37950.1.1.5.10.2.1.1.1.4', rxPower: '1.3.6.1.4.1.37950.1.1.5.10.2.1.8.1.7', name: '1.3.6.1.4.1.37950.1.1.5.10.2.1.1.1.2', sn: '1.3.6.1.4.1.37950.1.1.5.10.2.1.1.1.3', distance: '' };
const CDATA_GPON = { status: '1.3.6.1.4.1.17409.2.3.4.1.1', rxPower: '1.3.6.1.4.1.17409.2.3.4.1.6', name: '1.3.6.1.4.1.17409.2.3.4.1.2', sn: '1.3.6.1.4.1.17409.2.3.4.1.3', distance: '' };
const BDCOM_GPON = { status: '1.3.6.1.4.1.3320.101.11.1.1.11', rxPower: '1.3.6.1.4.1.3320.101.11.1.1.17', name: '1.3.6.1.4.1.3320.101.11.1.1.21', sn: '1.3.6.1.4.1.3320.101.11.1.1.3', distance: '' };
const gpon = (label, oids) => ({ label, indexParts: 1, oids, family: 'gpon' });
const OLT_PROFILES = {
  // ====== EPON ======
  hsgq_epon: {
    label: 'HSGQ EPON (E04/E08/XE)', indexParts: 1, family: 'epon',
    oids: { status: '1.3.6.1.4.1.50224.3.3.2.1.9', rxPower: '1.3.6.1.4.1.50224.3.3.3.1.4', name: '1.3.6.1.4.1.50224.3.3.2.1.2', sn: '1.3.6.1.4.1.50224.3.3.2.1.7', distance: '1.3.6.1.4.1.50224.3.3.2.1.15' },
  },
  hioso_epon: {
    label: 'HIOSO EPON (HA7304/HA7302)', indexParts: 3, family: 'epon',
    oids: { status: '1.3.6.1.4.1.25355.3.2.6.3.2.1.39', rxPower: '1.3.6.1.4.1.25355.3.2.6.14.2.1.8', name: '1.3.6.1.4.1.25355.3.2.6.3.2.1.37', sn: '1.3.6.1.4.1.25355.3.2.6.3.2.1.11', distance: '1.3.6.1.4.1.25355.3.2.6.3.2.1.25' },
  },
  vsol_epon: {
    label: 'VSOL EPON', indexParts: 1, family: 'epon',
    oids: { status: '1.3.6.1.4.1.37950.1.1.5.12.2.1.1.1.4', rxPower: '1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.7', name: '1.3.6.1.4.1.37950.1.1.5.12.2.1.1.1.2', sn: '1.3.6.1.4.1.37950.1.1.5.12.2.1.1.1.3', distance: '' },
  },
  cdata_epon: {
    label: 'C-Data EPON (FD11xx)', indexParts: 1, family: 'epon',
    oids: { status: '1.3.6.1.4.1.34592.1.3.3.4.1.1.1.4', rxPower: '1.3.6.1.4.1.34592.1.3.3.4.5.1.5', name: '1.3.6.1.4.1.34592.1.3.3.4.1.1.1.2', sn: '1.3.6.1.4.1.34592.1.3.3.4.1.1.1.3', distance: '' },
  },
  bdcom_epon: bdcom('BDCOM / Realtek EPON (3320)'),
  jolink_epon: bdcom('Jolink EPON (BDCOM 3320)'),
  global_epon: bdcom('Global EPON (BDCOM 3320)'),
  hsairpo_epon: bdcom('HSAIRPO EPON (BDCOM 3320)'),
  fujitomo_epon: bdcom('Fujitomo EPON (BDCOM 3320)'),
  hifocus_epon: bdcom('Hi-Focus EPON (BDCOM 3320)'),
  zisa_epon: bdcom('ZiSA EPON (BDCOM 3320)'),
  ceres_epon: bdcom('Ceres EPON (Realtek 3320)'),
  zlt_epon: bdcom('ZLT EPON (Realtek 3320)'),
  techil_epon: bdcom('Techil EPON (Realtek 3320)'),
  ruiyan_epon: bdcom('Ruiyan EPON (Realtek 3320)'),
  netlink_epon: bdcom('Netlink EPON (Realtek 3320)'),
  xpon_epon: bdcom('XPON/Realtek EPON (3320)'),
  epon_other: bdcom('EPON lainnya / Realtek (3320)'),
  // ====== GPON ======
  fiberhome_gpon: {
    label: 'Fiberhome GPON (AN551x)', indexParts: 1, family: 'gpon',
    oids: { status: '1.3.6.1.4.1.5875.800.3.9.3.3.1.4', rxPower: '1.3.6.1.4.1.5875.800.3.9.3.3.1.6', name: '1.3.6.1.4.1.5875.800.3.9.3.3.1.2', sn: '1.3.6.1.4.1.5875.800.3.9.3.3.1.3', distance: '' },
  },
  vsol_gpon: {
    label: 'VSOL GPON', indexParts: 1, family: 'gpon',
    oids: { status: '1.3.6.1.4.1.37950.1.1.5.10.2.1.1.1.4', rxPower: '1.3.6.1.4.1.37950.1.1.5.10.2.1.8.1.7', name: '1.3.6.1.4.1.37950.1.1.5.10.2.1.1.1.2', sn: '1.3.6.1.4.1.37950.1.1.5.10.2.1.1.1.3', distance: '' },
  },
  cdata_gpon: {
    label: 'C-Data GPON (FD16xx)', indexParts: 1, family: 'gpon',
    oids: { status: '1.3.6.1.4.1.17409.2.3.4.1.1', rxPower: '1.3.6.1.4.1.17409.2.3.4.1.6', name: '1.3.6.1.4.1.17409.2.3.4.1.2', sn: '1.3.6.1.4.1.17409.2.3.4.1.3', distance: '' },
  },
  bdcom_gpon: gpon('BDCOM GPON (3320)', BDCOM_GPON),
  zisa_gpon: gpon('ZiSA GPON (VSOL)', VSOL_GPON),
  global_gpon: gpon('Global GPON (VSOL)', VSOL_GPON),
  hsairpo_gpon: gpon('HSAIRPO GPON (C-Data)', CDATA_GPON),
  jolink_gpon: gpon('Jolink GPON (C-Data)', CDATA_GPON),
  realtek_gpon: gpon('Realtek GPON (BDCOM 3320)', BDCOM_GPON),
  gpon_other: gpon('GPON lainnya (Auto + Scan Dalam)', CDATA_GPON),
};
const DEFAULT_OIDS = OLT_PROFILES.hsgq_epon.oids;
function oidsFor(cfg) {
  const base = (cfg.profileType && OLT_PROFILES[cfg.profileType]) ? OLT_PROFILES[cfg.profileType].oids : DEFAULT_OIDS;
  return { ...base, ...(cfg.oids || {}) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const idxOf = (oid, base) => oid.startsWith(base + '.') ? oid.slice(base.length + 1) : oid;
function val(vb) {
  if (Buffer.isBuffer(vb.value)) { const s = vb.value.toString('utf8'); return /[\x00-\x08\x0e-\x1f]/.test(s) ? vb.value.toString('hex').replace(/(..)(?=.)/g, '$1:').toUpperCase() : s.trim(); }
  return vb.value;
}
// MAC: 6 byte -> AA:BB:.. ; hex12 -> format ; selain itu apa adanya
function toMac(v) {
  if (Buffer.isBuffer(v) && v.length === 6) return [...v].map((b) => b.toString(16).padStart(2, '0')).join(':').toUpperCase();
  const s = String(val({ value: v })); const h = s.replace(/[^0-9a-fA-F]/g, '');
  if (h.length === 12) return h.match(/../g).join(':').toUpperCase();
  return s;
}
// Redaman: dukung string "-14.27 dBm", "0.04 mW (-14.27 dBm)", integer 0.1/0.01 dBm, dsb.
function toPower(v, divider) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  // 1) angka yang diikuti "dBm" -> itu nilai dBm langsung (tanpa skala)
  const md = s.match(/(-?\d+(?:\.\d+)?)\s*d?bm/i);
  if (md) { const val = parseFloat(md[1]); return (val === 0 || val < -50 || val > 15) ? null : +val.toFixed(2); }
  // 2) ambil semua angka; utamakan yang negatif (abaikan nilai mW positif)
  const nums = s.match(/-?\d+(?:\.\d+)?/g); if (!nums) return null;
  const pick = nums.find((n) => parseFloat(n) < 0) || nums[0];
  const x = parseFloat(pick); const isDec = pick.includes('.');
  let out;
  if (!divider || divider === 'auto' || parseFloat(divider) === 0) {
    if (isDec) out = x;
    else { out = null; for (const d of [1, 10, 100, 1000]) { if (x / d >= -50 && x / d <= 10) { out = x / d; break; } } if (out === null) return null; }
  } else { const d = parseFloat(divider); out = d ? x / d : x; }
  if (out === 0 || out < -50 || out > 15) return null;
  return +out.toFixed(2);
}

// Reboot ONU via SNMP SET (OID per-vendor, diatur di form OLT). Banyak HSGQ/HIOSO hanya CLI.
function rebootOnu(cfg, index) {
  return new Promise((resolve) => {
    if (!snmp) return resolve({ ok: false, error: 'net-snmp belum terpasang' });
    const tpl = cfg.rebootOid; if (!tpl) return resolve({ ok: false, error: 'OID reboot belum diatur. Isi di form OLT (Lanjutan), atau reboot via CLI/menu ONU.' });
    const oid = String(tpl).replace(/\{idx\}|\{index\}/gi, index).replace(/^\./, '');
    const v = (cfg.rebootVal == null || cfg.rebootVal === '') ? 1 : parseInt(cfg.rebootVal, 10);
    let sess;
    try { sess = snmp.createSession(cfg.host, cfg.writeCommunity || cfg.community || 'private', { port: +cfg.snmpPort || 161, retries: 1, timeout: 6000, version: String(cfg.snmpVersion) === '1' ? snmp.Version1 : snmp.Version2c }); }
    catch (e) { return resolve({ ok: false, error: e.message }); }
    try { sess.set([{ oid, type: snmp.ObjectType.Integer, value: v }], (err) => { try { sess.close(); } catch (x) {} if (err) resolve({ ok: false, error: err.message || String(err) }); else resolve({ ok: true, oid }); }); }
    catch (e) { try { sess.close(); } catch (x) {} resolve({ ok: false, error: e.message }); }
  });
}
function makeSession(o) {
  if (!snmp) throw new Error('Library net-snmp belum terpasang di server');
  return snmp.createSession(o.host, o.community || 'public', { port: +o.snmpPort || 161, retries: 1, timeout: o.timeout || 4000, version: (String(o.snmpVersion) === '1') ? snmp.Version1 : snmp.Version2c });
}
function walkColumn(sess, base) {
  return new Promise((resolve) => {
    const out = new Map();
    try { sess.subtree(base, 20, (vbs) => { for (const vb of vbs) { if (snmp.isVarbindError && snmp.isVarbindError(vb)) continue; out.set(idxOf(vb.oid, base), vb.value); } }, () => resolve(out)); }
    catch (e) { resolve(out); }
  });
}
async function snmpTest(o, baseOid, limit) {
  const sess = makeSession(o); const rows = []; limit = limit || 40;
  return new Promise((resolve, reject) => {
    let done = false;
    try {
      sess.subtree(baseOid || '1.3.6.1.4.1', 20, (vbs) => {
        for (const vb of vbs) { if (done) break; if (snmp.isVarbindError && snmp.isVarbindError(vb)) continue; rows.push({ oid: vb.oid, value: String(val(vb)).slice(0, 60) }); if (rows.length >= limit) done = true; }
      }, (err) => { sess.close(); if (err && !rows.length) reject(new Error(err.message || 'SNMP gagal / timeout')); else resolve(rows); });
    } catch (e) { try { sess.close(); } catch (x) {} reject(e); }
  });
}

function snmpGet(sess, oids) {
  return new Promise((resolve) => { try { sess.get(oids, (err, vbs) => { const o = {}; if (!err && vbs) vbs.forEach((vb, i) => { if (!(snmp.isVarbindError && snmp.isVarbindError(vb))) o[oids[i]] = val(vb); }); resolve(o); }); } catch (e) { resolve({}); } });
}
async function sysInfo(o) {
  const sess = makeSession(o);
  try { const g = await snmpGet(sess, ['1.3.6.1.2.1.1.1.0', '1.3.6.1.2.1.1.2.0', '1.3.6.1.2.1.1.5.0']); return { descr: String(g['1.3.6.1.2.1.1.1.0'] || ''), objectid: String(g['1.3.6.1.2.1.1.2.0'] || ''), name: String(g['1.3.6.1.2.1.1.5.0'] || '') }; }
  finally { try { sess.close(); } catch (e) {} }
}
function detectType(sys) {
  const oid = String((sys && sys.objectid) || ''); const d = String((sys && sys.descr) || '').toLowerCase();
  const gpon = /gpon/.test(d);
  // 1) dari nama/descr merk
  if (d.includes('hsgq')) return 'hsgq_epon';
  if (d.includes('hioso') || d.includes('ha73')) return 'hioso_epon';
  if (d.includes('fiberhome') || d.includes('an551') || d.includes('an6000')) return 'fiberhome_gpon';
  if (d.includes('vsol') || d.includes('v16') || d.includes('v27')) return gpon ? 'vsol_gpon' : 'vsol_epon';
  if (d.includes('cdata') || d.includes('c-data') || d.includes('fd1')) return gpon ? 'cdata_gpon' : 'cdata_epon';
  if (d.includes('hsairpo')) return 'hsairpo_epon';
  if (d.includes('fujitomo')) return 'fujitomo_epon';
  if (d.includes('hi-focus') || d.includes('hifocus')) return 'hifocus_epon';
  if (d.includes('jolink')) return gpon ? 'jolink_gpon' : 'jolink_epon';
  if (d.includes('ceres')) return 'ceres_epon';
  if (d.includes('zlt')) return 'zlt_epon';
  if (d.includes('techil')) return 'techil_epon';
  if (d.includes('ruiyan') || d.includes('ruijan')) return 'ruiyan_epon';
  if (d.includes('netlink')) return 'netlink_epon';
  if (d.includes('zisa')) return gpon ? 'zisa_gpon' : 'zisa_epon';
  if (d.includes('global')) return gpon ? 'global_gpon' : 'global_epon';
  if (d.includes('bdcom') || d.includes('realtek')) return gpon ? 'bdcom_gpon' : 'bdcom_epon';
  // 2) dari enterprise sysObjectID
  if (oid.includes('.50224')) return 'hsgq_epon';
  if (oid.includes('.25355')) return 'hioso_epon';
  if (oid.includes('.5875')) return 'fiberhome_gpon';
  if (oid.includes('.37950')) return gpon ? 'vsol_gpon' : 'vsol_epon';
  if (oid.includes('.34592') || oid.includes('.17409')) return gpon ? 'cdata_gpon' : 'cdata_epon';
  if (oid.includes('.3320')) return gpon ? 'bdcom_gpon' : 'bdcom_epon';
  return null;
}
// ambil beberapa baris mentah tiap kolom untuk diagnosa
async function diagColumns(o, oids) {
  const sess = makeSession(o); const out = {}; const div = o.rxDivisor || 'auto';
  try {
    for (const key of ['status', 'rxPower', 'sn', 'name', 'distance']) { if (!oids[key]) continue; const m = await walkColumn(sess, oids[key].replace(/^\./, '')); out[key] = [...m.entries()].slice(0, 10).map(([idx, v]) => ({ idx, raw: String(val({ value: v })).slice(0, 24), power: key === 'rxPower' ? sane(toPower(v, div)) : undefined })); }
    // redaman cadangan bila kolom profil kosong/tak masuk akal
    const okRx = (out.rxPower || []).some((r) => r.power != null);
    if (!okRx) for (const cand of RX_FALLBACKS) { const m = await walkColumn(sess, cand); const arr = [...m.entries()].filter(([, v]) => sane(toPower(v, div)) != null).slice(0, 10).map(([idx, v]) => ({ idx, raw: String(val({ value: v })).slice(0, 24), power: sane(toPower(v, div)) })); if (arr.length) { out.rxPower = arr; out.rxVia = cand; break; } }
  } finally { try { sess.close(); } catch (e) {} }
  return out;
}
// nilai redaman tak masuk akal utk ONU EPON (sentinel) -> anggap tak ada bacaan
function sane(rx) { return (rx === null || rx === undefined || rx > -2 || rx < -40) ? null : rx; }
// OID redaman/status cadangan (NMS/BDCOM EPON — dipakai banyak OLT HIOSO chipset BDCOM, 0.1 dBm)
const RX_FALLBACKS = [
  '1.3.6.1.4.1.3320.101.10.5.1.5', // BDCOM/Realtek per-ONU rx (HSAIRPO/clone) 0.1dB
  '1.3.6.1.4.1.3320.101.10.5.1.6', // BDCOM per-ONU rx (alt)
  '1.3.6.1.4.1.25355.3.2.6.14.2.1.8', // HIOSO string dBm
  '1.3.6.1.4.1.50224.3.3.3.1.4', // HSGQ
  '1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.7', // VSOL EPON text
  '1.3.6.1.4.1.37950.1.1.5.10.2.1.8.1.7', // VSOL GPON text
  '1.3.6.1.4.1.34592.1.3.3.4.5.1.5', // C-Data/FD EPON 0.01dBm
  '1.3.6.1.4.1.17409.2.3.4.1.6', // C-Data GPON (17409)
  '1.3.6.1.4.1.5875.800.3.9.3.3.1.6', // Fiberhome GPON /100
  '1.3.6.1.4.1.3320.101.11.1.1.17', // BDCOM GPON per-ONU rx
  '1.3.6.1.4.1.3320.101.108.1.3', // BDCOM OLT-side PON rx (terakhir)
];
const STATUS_FALLBACKS = ['1.3.6.1.4.1.3320.101.10.1.1.11', '1.3.6.1.4.1.3320.101.108.1.2'];
const tailNum = (idx) => { const p = String(idx).split('.'); return p[p.length - 1]; };
// pilih profil dgn mencoba walk kolom status/sn tiap profil sampai ada data
async function probeProfile(sess, customOids) {
  for (const key of Object.keys(OLT_PROFILES)) {
    const od = OLT_PROFILES[key].oids;
    const m = await walkColumn(sess, (od.sn || od.status || od.rxPower).replace(/^\./, ''));
    if (m.size) return key;
  }
  return null;
}

// Kandidat OID redaman ONU (sisi OLT) berbagai merk EPON — dipakai alat scan
const RX_CANDIDATES = [
  { oid: '1.3.6.1.4.1.3320.101.10.5.1.5', note: 'BDCOM/Realtek per-ONU (HSAIRPO/clone) · 0.1 dB' },
  { oid: '1.3.6.1.4.1.3320.101.10.5.1.6', note: 'BDCOM/Realtek per-ONU (alt)' },
  { oid: '1.3.6.1.4.1.25355.3.2.6.14.2.1.8', note: 'HIOSO EPON · string dBm' },
  { oid: '1.3.6.1.4.1.50224.3.3.3.1.4', note: 'HSGQ EPON' },
  { oid: '1.3.6.1.4.1.50224.3.3.3.1.5', note: 'HSGQ EPON (alt)' },
  { oid: '1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.7', note: 'VSOL/37950 · teks mW/dBm' },
  { oid: '1.3.6.1.4.1.34592.1.3.3.4.5.1.5', note: 'C-Data/FD EPON · 0.01 dBm' },
  { oid: '1.3.6.1.4.1.17409.2.3.4.1.6', note: 'C-Data GPON (17409)' },
  { oid: '1.3.6.1.4.1.37950.1.1.5.10.2.1.8.1.7', note: 'VSOL GPON · teks' },
  { oid: '1.3.6.1.4.1.5875.800.3.9.3.3.1.6', note: 'Fiberhome GPON ONU Rx · /100' },
  { oid: '1.3.6.1.4.1.3320.101.11.1.1.17', note: 'BDCOM GPON per-ONU rx' },
  { oid: '1.3.6.1.4.1.3320.101.108.1.3', note: 'BDCOM OLT-side PON rx (bukan per-ONU)' },
];
const MAC_CANDIDATES = [
  { oid: '1.3.6.1.4.1.3320.101.10.1.1.79', note: 'BDCOM/Realtek' },
  { oid: '1.3.6.1.4.1.50224.3.3.2.1.7', note: 'HSGQ' },
  { oid: '1.3.6.1.4.1.25355.3.2.6.3.2.1.11', note: 'HIOSO' },
];
function looksMac(s) { const h = String(s).replace(/[^0-9a-fA-F]/g, ''); return h.length === 12; }
async function scanOlt(o, extraRx) {
  const sess = makeSession(o); const div = o.rxDivisor || 'auto';
  const cand = []; if (extraRx) cand.push({ oid: String(extraRx).replace(/^\./, ''), note: 'OID Anda saat ini' });
  for (const c of RX_CANDIDATES) if (!cand.some((x) => x.oid === c.oid)) cand.push(c);
  const rx = []; const mac = [];
  try {
    for (const c of cand) { const m = await walkColumn(sess, c.oid); let ok = 0; const samples = []; for (const [idx, v] of m) { const p = sane(toPower(v, div)); if (p != null) { ok++; if (samples.length < 4) samples.push({ idx, raw: String(val({ value: v })).slice(0, 16), dBm: p }); } } rx.push({ oid: c.oid, note: c.note, rows: m.size, ok, samples }); }
    for (const c of MAC_CANDIDATES) { const m = await walkColumn(sess, c.oid); let ok = 0; const samples = []; for (const [idx, v] of m) { const mm = toMac(v); if (looksMac(mm)) { ok++; if (samples.length < 3) samples.push({ idx, mac: mm }); } } if (m.size) mac.push({ oid: c.oid, note: c.note, rows: m.size, ok, samples }); }
  } finally { try { sess.close(); } catch (e) {} }
  rx.sort((a, b) => b.ok - a.ok); mac.sort((a, b) => b.ok - a.ok);
  return { rx, mac, best: rx[0] && rx[0].ok ? rx[0].oid : null, bestMac: mac[0] && mac[0].ok ? mac[0].oid : null };
}

// Scan Dalam: telusuri subtree enterprise & temukan kolom yang nilainya seperti redaman (merk apa pun)
async function deepScan(o) {
  const div = o.rxDivisor || 'auto';
  let sys = {}; try { sys = await sysInfo(o); } catch (e) {}
  if (!(sys.descr || sys.objectid || sys.name)) return { ok: false, error: 'Tidak terhubung: SNMP timeout — cek IP, port, community & firewall OLT' };
  const sess = makeSession({ ...o, timeout: 3000 });
  // tentukan basis enterprise dari sysObjectID; fallback telusuri beberapa basis umum
  const bases = [];
  const m = String(sys.objectid || '').replace(/^\./, '').match(/^(1\.3\.6\.1\.4\.1\.\d+)/);
  if (m) bases.push(m[1]);
  for (const b of ['1.3.6.1.4.1.3320', '1.3.6.1.4.1.25355', '1.3.6.1.4.1.50224', '1.3.6.1.4.1.37950', '1.3.6.1.4.1.34592', '1.3.6.1.4.1.17409', '1.3.6.1.4.1.5875']) if (!bases.includes(b)) bases.push(b);
  const tally = new Map(); // prefix kolom -> {ok, samples}
  try {
    for (const base of bases) {
      let n = 0, done = false;
      await new Promise((resolve) => {
        try { sess.subtree(base, 20, (vbs) => {
          for (const vb of vbs) { if (done) break; if (snmp.isVarbindError && snmp.isVarbindError(vb)) continue;
            const p = sane(toPower(vb.value, div)); if (p == null) { if (++n >= 8000) done = true; continue; }
            const parts = String(vb.oid).split('.');
            for (const strip of [1, 2, 3]) { if (parts.length - strip < 8) continue; const pre = parts.slice(0, -strip).join('.'); const t = tally.get(pre) || { ok: 0, samples: [] }; t.ok++; if (t.samples.length < 4) t.samples.push({ raw: String(val({ value: vb.value })).slice(0, 18), dBm: p }); tally.set(pre, t); }
            if (++n >= 8000) done = true;
          }
        }, () => resolve()); } catch (e) { resolve(); }
      });
      if (tally.size && [...tally.values()].some((t) => t.ok >= 3)) break; // sudah ketemu di basis ini
    }
  } finally { try { sess.close(); } catch (e) {} }
  let cand = [...tally.entries()].map(([oid, t]) => ({ oid, ok: t.ok, samples: t.samples })).filter((c) => c.ok >= 2);
  cand.sort((a, b) => b.ok - a.ok);
  // buang prefix yang merupakan potongan dari kandidat lebih baik (hindari duplikat bertingkat)
  const out = [];
  for (const c of cand) { if (out.some((x) => (x.oid.startsWith(c.oid + '.') || c.oid.startsWith(x.oid + '.')) && x.ok >= c.ok)) continue; out.push(c); if (out.length >= 6) break; }
  return { ok: true, sys, suggest: detectType(sys), bases, candidates: out };
}

class OltPoller {
  constructor(cfg, store, opts) {
    this.cfg = cfg; this.store = store; this.getInterval = opts.getInterval; this.emit = opts.emitEvent || (() => {});
    this.stopped = false; this.prevStatus = new Map();
    this.state = { id: cfg.id, name: cfg.name, kind: 'olt', connected: false, error: 'Menghubungkan SNMP...', lastPoll: 0, resource: null, traffic: { iface: '', rx: 0, tx: 0, history: [] }, users: [], sites: [] };
    this.loop();
  }
  stop() { this.stopped = true; }
  async loop() {
    while (!this.stopped) {
      const t0 = Date.now();
      try { await this.pollOnce(); this.state.connected = true; this.state.error = null; }
      catch (e) { this.state.connected = false; this.state.error = e.message || String(e); }
      this.state.lastPoll = Date.now();
      const iv = Math.max(5, (this.getInterval() || 10)) * 1000;
      await sleep(Math.max(1000, iv - (Date.now() - t0)));
    }
  }
  async pollOnce() {
    const c = this.cfg; const div = c.rxDivisor || 'auto'; const now = Date.now();
    // 1) cek jangkauan SNMP dulu (biar beda "tidak terhubung" vs "tabel kosong")
    let sys = {}; try { sys = await sysInfo(c); } catch (e) { sys = {}; }
    const reachable = !!(sys.descr || sys.objectid || sys.name);
    const sess = makeSession(c);
    try {
      // 2) tentukan profil
      let ptype = c.profileType || 'auto';
      if (ptype === 'auto') { let d = this._auto; if (!d) { d = detectType(sys) || await probeProfile(sess, c.oids); if (d) this._auto = d; } ptype = d || 'hsgq_epon'; this.state.detected = this._auto || ptype; }
      else this.state.detected = ptype;
      const oids = oidsFor({ profileType: ptype, oids: c.oids });
      const cols = {};
      for (const key of ['status', 'rxPower', 'name', 'sn', 'distance']) if (oids[key]) cols[key] = await walkColumn(sess, oids[key].replace(/^\./, ''));
      // 3) fallback redaman/status (NMS/BDCOM) bila kolom profil kosong / tak masuk akal
      const saneN = (m) => m ? [...m.values()].filter((v) => sane(toPower(v, div)) != null).length : 0;
      if (saneN(cols.rxPower) === 0) for (const cand of RX_FALLBACKS) { const m = await walkColumn(sess, cand); if (saneN(m)) { cols.rxPower = m; this.state.rxVia = cand; break; } }
      if (!cols.status || !cols.status.size) for (const cand of STATUS_FALLBACKS) { const m = await walkColumn(sess, cand); if (m.size) { cols.status = m; break; } }
      // 4) samakan index tiap kolom pakai index_parts (HSGQ=1 part; tabel optik HSGQ punya index ekstra)
      const ip = Math.max(1, (OLT_PROFILES[ptype] && OLT_PROFILES[ptype].indexParts) || 1);
      const rekey = (m) => { if (!m) return m; const o = new Map(); for (const [k, v] of m) { const kk = k.split('.').slice(0, ip).join('.'); if (!o.has(kk)) o.set(kk, v); } return o; };
      for (const key of ['status', 'rxPower', 'name', 'sn', 'distance']) if (cols[key]) cols[key] = rekey(cols[key]);
      // peta rx berdasar ekor index (utk nyambungkan tabel beda-MIB)
      const rxByTail = new Map(); if (cols.rxPower) for (const [k, v] of cols.rxPower) rxByTail.set(tailNum(k), v);
      const getRx = (idx) => { let v = cols.rxPower && cols.rxPower.has(idx) ? cols.rxPower.get(idx) : undefined; if (v === undefined) v = rxByTail.get(tailNum(idx)); return v; };
      const idxs = new Set(); for (const key of ['sn', 'status', 'name', 'distance', 'rxPower']) if (cols[key]) for (const k of cols[key].keys()) idxs.add(k);
      if (!idxs.size) { this.state.users = []; this.state.warn = reachable ? 'SNMP OK tapi tabel ONU kosong — cek Tipe OLT / community (Diagnosa).' : null; if (!reachable) throw new Error('Tidak terhubung: SNMP timeout — cek IP, port, community & firewall OLT'); this.state.error = null; return; }
      this.state.warn = null;
      const users = [];
      for (const idx of idxs) {
        const uid = 'o:' + idx;
        const st = cols.status ? cols.status.get(idx) : undefined;
        const rx = sane(toPower(getRx(idx), div));
        const nm = cols.name ? val({ value: cols.name.get(idx) }) : '';
        const sn = cols.sn ? toMac(cols.sn.get(idx)) : '';
        const dr = cols.distance ? cols.distance.get(idx) : undefined;
        const distance = dr !== undefined ? (String(val({ value: dr })).match(/-?\d+/) ? parseInt(String(val({ value: dr })).match(/-?\d+/)[0], 10) : null) : null;
        const u = { uid, type: 'onu', index: idx, name: String(nm || sn || ('ONU ' + idx)).slice(0, 48), sn: String(sn || ''), rx, distance, profile: 'ONU' };
        u.online = (st === undefined || st === null || cols.status === undefined) ? (rx !== null) : (Number(val({ value: st })) === 1);
        if (!u.online) { let since = this.store.get(c.id, uid); if (this.prevStatus.get(uid) === true) since = now; else since = since || now; this.store.set(c.id, uid, since); u.offlineSince = since; u.rx = null; }
        else if (this.store.get(c.id, uid)) this.store.del(c.id, uid);
        users.push(u);
      }
      users.sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true }));
      const seen = new Set();
      for (const u of users) { seen.add(u.uid); const pv = this.prevStatus.get(u.uid); if (pv !== undefined && pv !== u.online) this.emit({ t: now, routerId: c.id, router: c.name, name: u.name, type: 'onu', kind: u.online ? 'up' : 'down', ip: u.sn || u.index }); this.prevStatus.set(u.uid, u.online); }
      for (const k of [...this.prevStatus.keys()]) if (!seen.has(k)) this.prevStatus.delete(k);
      this.state.users = users;
    } finally { try { sess.close(); } catch (e) {} }
  }
}

class DemoOlt {
  constructor(cfg, store, opts) {
    this.cfg = cfg; this.stopped = false; const now = Date.now();
    this.onus = [];
    for (let i = 0; i < 24; i++) { const online = Math.random() > 0.15; this.onus.push({ uid: 'o:1.' + (i + 1), type: 'onu', index: '1/' + (i + 1), name: 'ONU-' + ['budi', 'siti', 'andi', 'dewi', 'rudi', 'wati'][i % 6] + '-' + (i + 1), sn: '02:1A:2B:00:' + i.toString(16).toUpperCase().padStart(2, '0') + ':A1', online, rx: online ? +(-(18 + Math.random() * 10)).toFixed(2) : null, distance: Math.round(300 + Math.random() * 3000), profile: 'ONU', offlineSince: online ? null : now - Math.floor(Math.random() * 2 * 86400000) }); }
    this.state = { id: cfg.id, name: cfg.name, kind: 'olt', demo: true, connected: true, error: null, lastPoll: now, resource: null, traffic: { iface: '', rx: 0, tx: 0, history: [] }, users: [], sites: [] };
    this.tick(); this.timer = setInterval(() => this.tick(), 4000);
  }
  stop() { clearInterval(this.timer); }
  tick() {
    const now = Date.now();
    if (Math.random() < 0.2) { const u = this.onus[Math.floor(Math.random() * this.onus.length)]; u.online = !u.online; if (u.online) { u.offlineSince = null; u.rx = +(-(18 + Math.random() * 10)).toFixed(2); } else { u.offlineSince = now; u.rx = null; } }
    for (const u of this.onus) if (u.online) u.rx = +(Math.max(-30, Math.min(-8, u.rx + (Math.random() - 0.5)))).toFixed(2);
    this.state.users = this.onus.map((u) => ({ ...u }));
    this.state.lastPoll = now;
  }
}

module.exports = { OltPoller, DemoOlt, snmpTest, sysInfo, detectType, diagColumns, scanOlt, deepScan, rebootOnu, oidsFor, DEFAULT_OIDS, OLT_PROFILES, snmpAvailable: !!snmp };
