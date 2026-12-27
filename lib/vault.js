'use strict';
// ============================================================
//  NMS VAULT — enkripsi data sensitif saat tersimpan (at-rest)
//  AES-256-GCM. Kunci diturunkan dari: secret kode (disamarkan)
//  + machine-id STB + salt acak per-install (.nmsvault).
//  Tujuan: kalau file data/ dicuri dari STB atau disalin ke
//  mesin lain / ditempel ke AI -> isinya cuma teks acak, gagal
//  dibuka. Di STB aslinya aplikasi membuka otomatis.
// ============================================================
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// secret kode (disamarkan: base64 dari XOR 0x5c) — bukan plaintext
const _OB = 'awUuLBk5FwkIHyg/LhYQOQwPLysYdzExOzcMMWgWLhI=';
function codeSecret() {
  const raw = Buffer.from(_OB, 'base64');
  const out = Buffer.alloc(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ 0x5c;
  return out.toString('utf8');
}

// identitas mesin — mengikat ciphertext ke STB ini
function machineId() {
  for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try { const m = fs.readFileSync(p, 'utf8').trim(); if (m && m.length >= 8) return m; } catch (e) {}
  }
  // fallback (Windows/Proxmox tanpa machine-id)
  return os.hostname() + '|' + os.platform() + '|' + os.arch();
}

// salt acak per-install, disimpan DI LUAR folder data/ (di ROOT app)
function saltPath(ROOT) { return path.join(ROOT, '.nmsvault'); }
function getSalt(ROOT) {
  const p = saltPath(ROOT);
  try { const s = fs.readFileSync(p, 'utf8').trim(); if (s && s.length >= 16) return Buffer.from(s, 'base64'); } catch (e) {}
  const salt = crypto.randomBytes(16);
  try { fs.writeFileSync(p, salt.toString('base64'), { mode: 0o600 }); } catch (e) {}
  return salt;
}

let _key = null, _keyRoot = null;
function getKey(ROOT) {
  if (_key && _keyRoot === ROOT) return _key;
  const salt = getSalt(ROOT);
  const material = Buffer.from(codeSecret() + '|' + machineId(), 'utf8');
  _key = crypto.scryptSync(material, salt, 32);
  _keyRoot = ROOT;
  return _key;
}

const MAGIC = 'NMSVAULT1:';

function encryptString(ROOT, plain) {
  const key = getKey(ROOT);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(Buffer.from(String(plain), 'utf8')), c.final()]);
  const tag = c.getAuthTag();
  return MAGIC + Buffer.concat([iv, tag, enc]).toString('base64');
}

function isEncrypted(s) { return typeof s === 'string' && s.startsWith(MAGIC); }

function decryptString(ROOT, blob) {
  const b = Buffer.from(blob.slice(MAGIC.length), 'base64');
  const iv = b.subarray(0, 12), tag = b.subarray(12, 28), enc = b.subarray(28);
  const d = crypto.createDecipheriv('aes-256-gcm', getKey(ROOT), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

module.exports = { encryptString, decryptString, isEncrypted, machineId };
