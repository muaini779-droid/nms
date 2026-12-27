'use strict';
// TOTP (RFC 6238) — verifikasi 2 langkah, murni Node.js tanpa dependensi.
const crypto = require('crypto');
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function b32encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(s) {
  s = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, val = 0; const out = [];
  for (const c of s) { const idx = B32.indexOf(c); if (idx < 0) continue; val = (val << 5) | idx; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8; } }
  return Buffer.from(out);
}
function genSecret() { return b32encode(crypto.randomBytes(20)); }

function hotp(secretBuf, counter) {
  const buf = Buffer.alloc(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { buf[i] = c & 0xff; c = Math.floor(c / 256); }
  const h = crypto.createHmac('sha1', secretBuf).update(buf).digest();
  const off = h[h.length - 1] & 0xf;
  const code = ((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

// Verifikasi token, toleransi geser waktu +/- 1 jendela (30 detik).
function verify(secretB32, token, window = 1) {
  if (!secretB32 || !token) return false;
  token = String(token).replace(/\D/g, '');
  if (token.length !== 6) return false;
  const sec = b32decode(secretB32);
  if (!sec.length) return false;
  const counter = Math.floor(Date.now() / 1000 / 30);
  for (let w = -window; w <= window; w++) {
    if (hotp(sec, counter + w) === token) return true;
  }
  return false;
}

function otpauthURI(secretB32, label, issuer) {
  const L = encodeURIComponent(label || 'admin');
  const I = encodeURIComponent(issuer || 'NMS');
  return 'otpauth://totp/' + I + ':' + L + '?secret=' + secretB32 + '&issuer=' + I + '&digits=6&period=30';
}

module.exports = { genSecret, verify, otpauthURI };
