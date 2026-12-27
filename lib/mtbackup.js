// Backup MikroTik: /export ke file .rsc via API, lalu unduh via FTP (port 21).
// Tanpa dependency luar. Jadwal + retensi diatur di server.js.
'use strict';
const net = require('net');
const fs = require('fs');
const path = require('path');
const { RouterOS } = require('./routeros');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tstamp(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
}

// --- Klien FTP minimal (mode pasif, biner) ---
function ftpGet({ host, port = 21, user = 'admin', pass = '', filename, timeout = 15000 }) {
  return new Promise((resolve, reject) => {
    const ctrl = net.connect({ host, port });
    let buf = '', stage = 0, finished = false;
    let dataChunks = [], dataEnded = false, ctrlOk = false;
    const fail = (e) => { if (!finished) { finished = true; try { ctrl.destroy(); } catch (_) {} reject(e instanceof Error ? e : new Error(String(e))); } };
    const finish = () => { if (ctrlOk && dataEnded && !finished) { finished = true; try { ctrl.destroy(); } catch (_) {} resolve(Buffer.concat(dataChunks)); } };
    ctrl.setTimeout(timeout, () => fail(new Error('FTP timeout (' + host + ':' + port + ')')));
    ctrl.on('error', fail);
    const send = (c) => { try { ctrl.write(c + '\r\n'); } catch (e) { fail(e); } };
    const openData = (h, p) => {
      const ds = net.connect({ host: h, port: p });
      ds.setTimeout(timeout, () => fail(new Error('FTP data timeout')));
      ds.on('data', (d) => dataChunks.push(d));
      ds.on('end', () => { dataEnded = true; finish(); });
      ds.on('close', () => { dataEnded = true; finish(); });
      ds.on('error', fail);
    };
    ctrl.on('data', (chunk) => {
      buf += chunk.toString('latin1');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); onLine(line); }
    });
    function onLine(line) {
      if (/^\d{3}-/.test(line)) return; // baris lanjutan multiline
      const code = parseInt(line.slice(0, 3), 10);
      if (stage === 0) { if (code === 220) { send('USER ' + user); stage = 1; } else fail(new Error('FTP sambutan: ' + line)); }
      else if (stage === 1) { if (code === 230) { send('TYPE I'); stage = 3; } else if (code === 331) { send('PASS ' + pass); stage = 2; } else fail(new Error('FTP USER ditolak: ' + line)); }
      else if (stage === 2) { if (code === 230) { send('TYPE I'); stage = 3; } else fail(new Error('FTP login gagal (user/sandi/izin ftp): ' + line)); }
      else if (stage === 3) { if (code === 200) { send('PASV'); stage = 4; } else fail(new Error('FTP TYPE: ' + line)); }
      else if (stage === 4) {
        if (code === 227) { const m = line.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/); if (!m) return fail(new Error('FTP PASV parse: ' + line)); openData(host, (+m[5]) * 256 + (+m[6])); send('RETR ' + filename); stage = 5; }
        else fail(new Error('FTP PASV: ' + line));
      }
      else if (stage === 5) {
        if (code === 150 || code === 125) { /* transfer mulai */ }
        else if (code === 226 || code === 250) { ctrlOk = true; send('QUIT'); finish(); }
        else if (code === 550) { fail(new Error('File backup tak ditemukan di router: ' + filename)); }
        else if (code >= 400) { fail(new Error('FTP RETR gagal: ' + line)); }
      }
    }
  });
}

// --- Backup satu router: export -> unduh FTP -> simpan ---
async function backupRouter(r, saveDir, creds, opt = {}) {
  const timeout = opt.timeout || 20000;
  // Kredensial diambil dari setelan MikroTik itu sendiri (user/password API yang sudah tersimpan).
  const user = r.user;
  const pass = r.password;
  if (!user) throw new Error('User API MikroTik belum diisi di setelan router');
  const base = 'nms-backup-' + r.id + '-' + tstamp();
  const api = new RouterOS({ host: r.host, port: r.port || 8728, user, password: pass, ssl: r.ssl, timeout });
  await api.connect();
  try {
    // =file= membuat <base>.rsc di penyimpanan router
    await api.cmd('/export', ['=file=' + base], timeout).catch((e) => { throw new Error('/export ditolak (butuh user ber-policy read+ftp+sensitive): ' + e.message); });
    await sleep(1500);
    let data;
    try { data = await ftpGet({ host: r.host, port: creds.ftpPort || 21, user, pass, filename: base + '.rsc', timeout }); }
    catch (e) { await sleep(1800); data = await ftpGet({ host: r.host, port: creds.ftpPort || 21, user, pass, filename: base + '.rsc', timeout }); }
    try { const fl = await api.print('/file/print', ['?name=' + base + '.rsc'], 5000); if (fl[0] && fl[0]['.id']) await api.cmd('/file/remove', ['=.id=' + fl[0]['.id']], 5000); } catch (e) {}
    api.close();
    if (!data || !data.length) throw new Error('File backup kosong');
    const dir = path.join(saveDir, r.id);
    fs.mkdirSync(dir, { recursive: true });
    const fname = base + '.rsc';
    fs.writeFileSync(path.join(dir, fname), data);
    return { router: r.id, routerName: r.name, file: fname, size: data.length, at: Date.now() };
  } catch (e) { try { api.close(); } catch (_) {} throw e; }
}

function pruneBackups(saveDir, routerId, keep) {
  try {
    const dir = path.join(saveDir, routerId);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.rsc')).sort();
    const extra = files.length - (keep || 7);
    for (let i = 0; i < extra; i++) { try { fs.unlinkSync(path.join(dir, files[i])); } catch (e) {} }
  } catch (e) {}
}

function listBackups(saveDir) {
  const out = [];
  try {
    for (const rid of fs.readdirSync(saveDir)) {
      const dir = path.join(saveDir, rid);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.rsc')) continue;
        const st = fs.statSync(path.join(dir, f));
        out.push({ router: rid, file: f, size: st.size, at: st.mtimeMs });
      }
    }
  } catch (e) {}
  return out.sort((a, b) => b.at - a.at);
}

module.exports = { backupRouter, pruneBackups, listBackups, ftpGet, tstamp };
