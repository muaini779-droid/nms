'use strict';
const C = require('crypto');
const K = (() => { const m = Buffer.from('EhEPcTptPm8ucW5sbmtmZg9sGG0XcRtoG28bbGZmLC5tKmgob3F4N28lf3EkZW49aw0m', 'base64'); let s = ''; for (const b of m) s += String.fromCharCode(b ^ 0x5c); return s; })();
const T = { 1: 1, 2: 1, 3: 1, 4: 1 };
const nI = (i) => String(i || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const sg = (a, t) => C.createHmac('sha256', K).update(nI(a) + '|' + t).digest('hex').toUpperCase();
function mk(a, t) { return 'NMS-' + (String(t) + sg(a, t).slice(0, 19)).match(/.{1,5}/g).join('-'); }
function vk(a, k) { if (!k || !a) return 0; let r = String(k).toUpperCase().replace(/[^0-9A-Z]/g, ''); if (r.startsWith('NMS')) r = r.slice(3); if (r.length < 20) return 0; const t = parseInt(r[0], 10); if (!T[t]) return 0; return sg(a, t).slice(0, 19) === r.slice(1, 20) ? t : 0; }
function msk(a) { return C.createHmac('sha256', K).update('MASTER|' + nI(a)).digest('hex').toUpperCase().slice(0, 12); }
module.exports = { normId: nI, makeLicKey: mk, validateLicKey: vk, mck: msk };
