// Data pelanggan di komentar PPPoE secret, supaya NMS dan Billing membaca data yang sama.
//   (teks lain, tidak diubah)
//   MAPS: -6.123456,106.789012
//   ALAMAT: Jl. Melati 5 RT 02
//   CATATAN: rumah cat hijau
'use strict';
const LABEL = /^\s*(maps?|google ?maps?|lokasi|koordinat|koord|gps|alamat|address|catatan|notes?|ket(?:erangan)?)\s*[:=]\s*/i;
const KIND = (l) => /^(alamat|address)$/i.test(l) ? 'alamat' : /^(catatan|note|ket)/i.test(l) ? 'note' : 'maps';
const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';
const okGeo = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0);
const URLRE = /https?:\/\/(?:(?:www\.|maps\.)?google\.[a-z.]{2,6}\/maps|maps\.google\.[a-z.]{2,6}|maps\.app\.goo\.gl|goo\.gl\/maps)[^\s"'<>]*/i;

// teks -> {lat,lng} atau {mapUrl} (link pendek yang tidak memuat koordinat) atau null
function geo(s) {
  s = String(s || '').trim(); let t = s; try { t = decodeURIComponent(s); } catch (e) {}
  const u = s.match(URLRE);
  if (u) {
    const m = t.match(new RegExp('!3d' + NUM + '!4d' + NUM)) || t.match(new RegExp('[?&](?:q|query|ll|daddr|destination)=(?:loc:)?\\s*' + NUM + '\\s*,[\\s+]*' + NUM)) || t.match(new RegExp('/@?' + NUM + ',[\\s+]*' + NUM));
    if (m && okGeo(+m[1], +m[2])) return { lat: +m[1], lng: +m[2] };
    return { mapUrl: u[0].slice(0, 300) };
  }
  const m = t.match(new RegExp('^\\(?\\s*' + NUM + '\\s*[,; ]\\s*' + NUM + '\\s*\\)?$'));
  return m && okGeo(+m[1], +m[2]) ? { lat: +m[1], lng: +m[2] } : null;
}
function parse(c) {
  const o = { rest: [], alamat: '', note: '', lat: null, lng: null, mapUrl: '' }; let sudah = false; const note = [];
  const setGeo = (g) => { if (!g || o.lat !== null || o.mapUrl) return false; if (g.mapUrl) o.mapUrl = g.mapUrl; else { o.lat = g.lat; o.lng = g.lng; } return true; };
  // satu baris berpemisah "|" juga diterima, asal bagian berikutnya berlabel
  const lines = String(c || '').split(/\r\n|\r|\n|\s*\|\s*(?=(?:maps?|google ?maps?|lokasi|koordinat|koord|gps|alamat|address|catatan|notes?|ket(?:erangan)?)\s*[:=])/i);
  for (const ln of lines) {
    const m = ln.match(LABEL);
    if (m) {
      const k = KIND(m[1]), v = ln.slice(m[0].length).trim();
      if (k === 'alamat') { o.alamat = o.alamat ? o.alamat + (v ? ', ' + v : '') : v; sudah = true; continue; }
      if (k === 'note') { if (v) note.push(v); sudah = true; continue; }
      if (!v || setGeo(geo(v))) { sudah = true; continue; }
      if (/^lokasi$/i.test(m[1]) && !o.alamat) { o.alamat = v; sudah = true; continue; }
      (sudah ? note : o.rest).push(ln.trim()); continue; // tidak dikenali: jangan dibuang
    }
    const t = ln.trim(); if (!t) continue;
    // koordinat / link Maps tanpa label
    if ((URLRE.test(t) && !/\s/.test(t)) || /^\(?\s*-?\d{1,3}\.\d{3,}\s*[,; ]\s*-?\d{1,3}\.\d{3,}\s*\)?$/.test(t)) { if (setGeo(geo(t))) { sudah = true; continue; } }
    (sudah ? note : o.rest).push(t); // teks di bawah MAPS/ALAMAT/CATATAN = catatan
  }
  o.note = note.join('\n'); o.rest = o.rest.join('\n'); return o;
}
function build(o) {
  const L = []; if (o.rest) L.push(o.rest);
  if (o.lat !== null && o.lat !== undefined && o.lng !== null && o.lng !== undefined) L.push('MAPS: ' + o.lat + ',' + o.lng); else if (o.mapUrl) L.push('MAPS: ' + o.mapUrl);
  if (o.alamat) L.push('ALAMAT: ' + String(o.alamat).replace(/\s*[\r\n]+\s*/g, ', '));
  if (o.note) L.push('CATATAN: ' + String(o.note).replace(/\r\n?/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean).join('\n'));
  return L.join('\n');
}
const cache = new Map();
function read(c) { let o = cache.get(c); if (!o) { if (cache.size > 5000) cache.clear(); o = parse(c); cache.set(c, o); } return o; }
const isData = (c) => /^\s*[{[]/.test(String(c || '')); // JSON milik aplikasi lain
const has = (o) => !!(o && (o.note || o.alamat || o.mapUrl || (o.lat !== null && o.lat !== undefined)));
module.exports = { parse, build, read, geo, isData, has };
