// Port Checker: cek port TCP ke IP lokal, langsung dari STB. Tanpa dependency luar.
'use strict';
const net = require('net');
const NAMA = { 21: 'FTP', 22: 'SSH', 23: 'Telnet', 53: 'DNS', 80: 'HTTP (web)', 443: 'HTTPS (web)', 554: 'RTSP (CCTV)', 1723: 'PPTP', 2000: 'Bandwidth test', 3389: 'Remote Desktop', 5000: 'Web/NAS', 5900: 'VNC', 7547: 'TR-069', 8000: 'CCTV Hikvision', 8080: 'HTTP alternatif', 8088: 'NMS', 8291: 'Winbox', 8443: 'HTTPS alternatif', 8728: 'API MikroTik', 8729: 'API-SSL MikroTik', 9000: 'Web/CCTV', 37777: 'CCTV Dahua' };
// hanya jaringan lokal: 10/8, 172.16/12, 192.168/16, 100.64/10 (CGNAT)
function isLocalIp(ip) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip || '')) return false; const o = ip.split('.').map(Number); if (o.some((n) => n > 255)) return false;
  return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] < 32) || (o[0] === 192 && o[1] === 168) || (o[0] === 100 && o[1] >= 64 && o[1] < 128);
}
function parsePorts(s, max = 20) {
  const out = new Set();
  for (const p of String(s || '').split(/[\s,;]+/).filter(Boolean)) {
    const m = p.match(/^(\d{1,5})(?:-(\d{1,5}))?$/); if (!m) throw new Error('Port tidak valid: ' + p.slice(0, 20));
    const a = +m[1], b = +(m[2] || m[1]); if (a < 1 || b > 65535 || b < a) throw new Error('Port tidak valid: ' + p);
    for (let i = a; i <= b; i++) { out.add(i); if (out.size > max) throw new Error('Maksimal ' + max + ' port sekali cek'); }
  }
  if (!out.size) throw new Error('Isi port dulu, contoh: 80,443'); return [...out];
}
function checkPort(ip, port, timeout = 2500) {
  return new Promise((ok) => {
    const t = Date.now(), s = new net.Socket(); let done = false;
    const fin = (state, note) => { if (done) return; done = true; s.destroy(); ok({ port, name: NAMA[port] || '', state, note: note || '', ms: state === 'open' || state === 'closed' ? Date.now() - t : null }); };
    s.setTimeout(timeout, () => fin('timeout')); s.once('connect', () => fin('open'));
    s.once('error', (e) => e.code === 'ECONNREFUSED' ? fin('closed') : fin('timeout', /UNREACH/.test(e.code) ? 'tidak ada rute' : e.code)); s.connect(port, ip);
  });
}
// jaringan yang terpasang di MikroTik (IP > Addresses) juga dihitung lokal, walau bukan 10/172/192.168
const num = (ip) => ip.split('.').reduce((a, n) => a * 256 + +n, 0);
function inNet(ip, cidr) {
  const m = String(cidr || '').match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/); if (!m || +m[2] < 16 || +m[2] > 32) return false;
  const size = 2 ** (32 - m[2]); return Math.floor(num(ip) / size) === Math.floor(num(m[1]) / size);
}
const blocked = (ip) => { const a = +String(ip).split('.')[0]; return a === 0 || a === 127 || a >= 224 || ip.startsWith('169.254.'); };
module.exports = { inNet, blocked, isLocalIp, parsePorts, checkPort };
