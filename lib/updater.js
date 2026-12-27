// Self-update: pasang update dari file ZIP via web, backup otomatis, rollback.
// Tanpa dependency luar (pakai zlib bawaan Node untuk inflate).
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---- Minimal ZIP reader (stored & deflate, no zip64/encryption) ----
function readZip(buf) {
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Bukan file ZIP yang valid');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const metas = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    metas.push({
      method: buf.readUInt16LE(p + 10),
      compSize: buf.readUInt32LE(p + 20),
      nameLen: buf.readUInt16LE(p + 28),
      name: buf.toString('utf8', p + 46, p + 46 + buf.readUInt16LE(p + 28)),
      localOff: buf.readUInt32LE(p + 42),
    });
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return metas.map((e) => {
    if (e.name.endsWith('/')) return { name: e.name, dir: true };
    const lh = e.localOff;
    if (buf.readUInt32LE(lh) !== 0x04034b50) throw new Error('Header ZIP rusak');
    const dataStart = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
    const comp = buf.slice(dataStart, dataStart + e.compSize);
    let data;
    if (e.method === 0) data = comp;
    else if (e.method === 8) data = zlib.inflateRawSync(comp);
    else throw new Error('Metode kompresi ZIP tak didukung: ' + e.method);
    return { name: e.name, data };
  });
}

// Buang prefix folder tunggal (mis. "pppoe-monitor/") kalau ada.
function normalizeNames(entries) {
  const names = entries.map((e) => e.name).filter((n) => n);
  const firsts = new Set(names.map((n) => n.split('/')[0]));
  if (firsts.size === 1) {
    const pre = [...firsts][0] + '/';
    const hasCore = names.some((n) => n === pre + 'server.js' || n.startsWith(pre + 'public/') || n.startsWith(pre + 'lib/'));
    if (hasCore) return entries.map((e) => ({ ...e, name: e.name.slice(pre.length) })).filter((e) => e.name);
  }
  return entries;
}

function safeName(name) {
  if (!name) return null;
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[a-zA-Z]:/.test(n)) return null;
  if (n.split('/').some((seg) => seg === '..')) return null;
  const top = n.split('/')[0];
  if (top === 'data' || top === '.backups') return null; // pengaturan & backup dilindungi, tak boleh ditimpa
  return n;
}

function walkFiles(dir, base, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    const rel = base ? base + '/' + ent.name : ent.name;
    if (ent.isDirectory()) walkFiles(full, rel, out); else out.push(rel);
  }
}

function makeUpdater(ROOT, getVersion) {
  const BK = path.join(ROOT, '.backups');
  const copyInto = (srcAbs, destAbs) => { fs.mkdirSync(path.dirname(destAbs), { recursive: true }); fs.copyFileSync(srcAbs, destAbs); };

  function listBackups() {
    try {
      return fs.readdirSync(BK, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
        let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(BK, d.name, '_manifest.json'), 'utf8')); } catch (e) {}
        return { id: d.name, at: m.at || null, replacedVersion: m.replacedVersion || '?', count: (m.files || []).length };
      }).sort((a, b) => (b.id > a.id ? 1 : -1));
    } catch (e) { return []; }
  }

  function applyUpdate(buf) {
    let entries = readZip(buf).filter((e) => !e.dir);
    entries = normalizeNames(entries);
    const files = [];
    for (const e of entries) { const s = safeName(e.name); if (s) files.push({ name: s, data: e.data }); }
    if (!files.length) throw new Error('ZIP kosong / tidak ada file yang boleh dipasang');
    const hasCore = files.some((f) => f.name === 'server.js' || f.name.startsWith('public/') || f.name.startsWith('lib/'));
    if (!hasCore) throw new Error('ZIP ini sepertinya bukan update NMS (tak ada server.js / public / lib)');

    const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const bdir = path.join(BK, id);
    const manifest = { at: Date.now(), replacedVersion: getVersion(), files: [] };
    fs.mkdirSync(bdir, { recursive: true });

    for (const f of files) {
      const target = path.join(ROOT, f.name);
      const existed = fs.existsSync(target);
      if (existed && !f.name.startsWith('node_modules/')) copyInto(target, path.join(bdir, f.name)); // backup file lama
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.data);
      manifest.files.push({ name: f.name, existed });
    }
    fs.writeFileSync(path.join(bdir, '_manifest.json'), JSON.stringify(manifest));

    // simpan maksimal 6 backup terakhir
    const all = listBackups();
    for (const old of all.slice(6)) { try { fs.rmSync(path.join(BK, old.id), { recursive: true, force: true }); } catch (e) {} }
    return { ok: true, changed: files.length, backup: id, replacedVersion: manifest.replacedVersion };
  }

  function rollback(id) {
    const list = listBackups();
    if (!list.length) throw new Error('Tidak ada backup untuk dikembalikan');
    const target = id ? list.find((b) => b.id === id) : list[0];
    if (!target) throw new Error('Backup tidak ditemukan');
    const bdir = path.join(BK, target.id);
    const m = JSON.parse(fs.readFileSync(path.join(bdir, '_manifest.json'), 'utf8'));
    let restored = 0, removed = 0;
    for (const f of (m.files || [])) {
      const dest = path.join(ROOT, f.name);
      if (f.existed) { const src = path.join(bdir, f.name); if (fs.existsSync(src)) { copyInto(src, dest); restored++; } }
      else { try { if (fs.existsSync(dest)) { fs.rmSync(dest); removed++; } } catch (e) {} }
    }
    return { ok: true, restored, removed, backup: target.id, toVersion: target.replacedVersion };
  }

  return { applyUpdate, rollback, listBackups };
}

module.exports = { makeUpdater, readZip };
