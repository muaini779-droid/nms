'use strict';
const $ = (s) => document.querySelector(s);
const PER_PAGE = 20;
const S = {
  routers: [], cur: localStorage.getItem('curRouter') || null, data: null, recvAt: 0, skew: 0,
  filter: 'all', type: 'all', rx: 'all', q: '', sort: localStorage.getItem('sort') || 'name', page: 1, ping: {}, keys: '', interval: 3, role: 'admin',
  showOlt: localStorage.getItem('ppmonShowOlt') === '1',
};

/* ---------- Format ---------- */
const pad = (n) => String(n).padStart(2, '0');
function fmtDur(sec) { sec = Math.max(0, Math.floor(sec)); const d = Math.floor(sec / 86400); sec %= 86400; const t = pad(Math.floor(sec / 3600)) + ':' + pad(Math.floor(sec % 3600 / 60)) + ':' + pad(sec % 60); return d ? d + ' hari ' + t : t; }
function fmtBytes(b) { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; } return b.toFixed(b >= 100 || i === 0 ? 0 : b >= 10 ? 1 : 2) + ' ' + u[i]; }
function fmtBps(b) { if (!b) return '0 bps'; const u = ['bps', 'Kbps', 'Mbps', 'Gbps']; let i = 0; while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; } return b.toFixed(b >= 100 || i === 0 ? 0 : 1) + ' ' + u[i]; }
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function fmtDate(ts) { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' • ' + d.getDate() + ' ' + BLN[d.getMonth()] + ' ' + d.getFullYear(); }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const avaOf = (s) => { const m = String(s || '').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean); const t = m.length >= 2 ? (m[0][0] + m[1][0]) : (m[0] ? m[0].slice(0, 2) : '?'); return esc(t.toUpperCase()); };
const nowSrv = () => Date.now() + S.skew;
window.openMapsLoc = function (e, lat, lng) { const label = (e.currentTarget && e.currentTarget.dataset.label) || ''; if (window.AndroidApp && AndroidApp.openMaps) { e.preventDefault(); try { AndroidApp.openMaps(String(lat), String(lng), label); } catch (x) {} return false; } return true; };
// Dibuka dari jaringan lokal (alamat IP) = langsung; dari domain/internet = lewat STB (Remote ONU)
function isLanPage() { const n = location.hostname; return n === 'localhost' || /\.local$/.test(n) || /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(n); }
window.openRouter = function (e, url, ip) {
  if (ip && S.data && S.data.remote && !isLanPage()) { e.preventDefault(); openRemote(ip); return false; }
  if (ip && !isLanPage()) toast('Mode lokal: HP harus satu jaringan dengan router');
  if (window.AndroidApp) { e.preventDefault(); if (AndroidApp.openInApp) AndroidApp.openInApp(url); else AndroidApp.openExternal(url); return false; }
  return true;
};
async function openRemote(ip, extra) {
  const apk = window.AndroidApp;
  // tab dibuka dulu (kalau setelah menunggu server, diblokir browser). Nama tab tetap = 1 tab remote, tidak tertukar pelanggan
  const w = apk ? null : window.open('about:blank', 'nms_remote');
  const shut = () => { try { if (w) w.close(); } catch (x) {} };
  toast('Menghubungkan ke router…');
  try {
    const j = await api(extra ? '/api/net/remote' : '/api/remote/open', { method: 'POST', body: extra ? { ip, ...extra } : { id: S.cur, ip } });
    if (!j.ok) { shut(); toast(j.error || 'Gagal membuka router'); return j; }
    if (apk) { if (apk.openInApp) apk.openInApp(j.url); else apk.openExternal(j.url); } else if (w) w.location.href = j.url; else location.href = j.url;
  } catch (x) { shut(); toast('Gagal menghubungi server'); }
}
const CLOCK = '<svg class="ico-clock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/></svg>';
const CLOCK_RED = CLOCK.replace('currentColor', '#ff4d61');
const IC_GLOBE = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3 3 3 15 0 18c-3-3-3-15 0-18z"/></svg>';
const IC_LOCK = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/></svg>';
const IC_PING = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><path d="M8.6 8.6a5 5 0 0 0 0 6.8"/><path d="M15.4 8.6a5 5 0 0 1 0 6.8"/><path d="M6 6a8.5 8.5 0 0 0 0 12"/><path d="M18 6a8.5 8.5 0 0 1 0 12"/></svg>';
const IC_COPY = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>';
const IC_PIN = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>';
const IC_SHARE = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3"/></svg>';
const IC_HOME = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 11l8-6 8 6"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/></svg>';
const IC_EDIT = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 5l5 5"/><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg>';
const IC_CHART = '<svg class="ic ic-chart" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5"/><path d="M4 19h16"/><path d="M7 14l3.5-4 3 2.5L18 7"/></svg>';
const IC_RESTART = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
const LOGOS = {
  wifi: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1.2" fill="#fff"/><path d="M1.5 9a15 15 0 0 1 21 0"/></svg>',
  signal: '<svg viewBox="0 0 24 24" fill="#fff"><rect x="3" y="14" width="3.4" height="7" rx="1"/><rect x="8" y="10" width="3.4" height="11" rx="1"/><rect x="13" y="6" width="3.4" height="15" rx="1"/><rect x="18" y="3" width="3.4" height="18" rx="1"/></svg>',
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3 3 3 15 0 18c-3-3-3-15 0-18z"/></svg>',
  tower: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M12 8v13"/><path d="M8 21h8"/><path d="M7.5 5.5a6 6 0 0 0 0 7"/><path d="M16.5 5.5a6 6 0 0 1 0 7"/><circle cx="12" cy="9" r="1.4" fill="#fff" stroke="none"/></svg>',
  router: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="13" width="18" height="7" rx="2"/><circle cx="7" cy="16.5" r="1" fill="#fff" stroke="none"/><path d="M12 13V9"/><path d="M9 7a4 4 0 0 1 6 0"/><path d="M7 5a7 7 0 0 1 10 0"/></svg>',
  fiber: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="2.4" fill="#fff" stroke="none"/><path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="M6 6l2.5 2.5"/><path d="M18 6l-2.5 2.5"/><path d="M6 18l2.5-2.5"/><path d="M18 18l-2.5-2.5"/></svg>',
};
const LOGO_LIST = ['wifi', 'signal', 'globe', 'tower', 'router', 'fiber'];
function applyBranding(name, icon, logo) { if (name) { const an = $('#appName'); if (an) an.textContent = name; document.title = name; } const lg = document.querySelector('.logo'); if (lg) { if (logo) { lg.innerHTML = `<img src="${logo}" alt="logo" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">`; lg.classList.add('has-img'); } else { lg.innerHTML = LOGOS[icon] || LOGOS.wifi; lg.classList.remove('has-img'); } } }
// simpan teks jadi file: di APK lewat aplikasi (folder Download HP), di browser lewat unduhan biasa
function saveText(name, mime, text) {
  if (window.AndroidApp && AndroidApp.saveFile) { const b = new TextEncoder().encode(text); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); AndroidApp.saveFile(name, mime, btoa(s)); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2600); }
async function api(path, opt = {}) {
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opt, body: opt.body ? JSON.stringify(opt.body) : undefined });
  if (r.status === 401) { location.replace('/login.html'); throw new Error('login'); }
  const j = await r.json();
  if (j && j.demo) { try { toast('🔒 Mode DEMO — perubahan tidak disimpan'); } catch (e) {} }
  return j;
}

/* ---------- Router tabs ---------- */
async function loadRouters() {
  try { const j = await api('/api/routers'); S.routers = j.routers; if (!S.routers.find((r) => r.id === S.cur)) S.cur = S.routers[0]?.id || null; renderTabs(); } catch (e) {}
}
let tabsDragging = false, suppressTabClick = false;
function canSeeCount() { return S.role !== 'viewer' || !!(S.perms && S.perms.custCount); } // admin selalu; view ikut centang "Jumlah Pelanggan"
function routerLoc(r) { return String(r.location || '').trim(); }
function locListHTML() { const locs = [...new Set((S.routers || []).map(routerLoc).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id')); return '<datalist id="locList">' + locs.map((l) => `<option value="${esc(l)}">`).join('') + '</datalist>'; }
function filteredRouters() {
  if (!S.locFilter || S.locFilter === 'all') return S.routers;
  if (S.locFilter === '__none__') return S.routers.filter((r) => !routerLoc(r));
  return S.routers.filter((r) => routerLoc(r) === S.locFilter);
}
function renderLocBar() {
  const bar = $('#locBar'); if (!bar) return;
  if (S.locFilter === undefined) S.locFilter = localStorage.getItem('locFilter') || 'all';
  const locs = [...new Set(S.routers.map(routerLoc).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
  if (!locs.length) { bar.hidden = true; bar.innerHTML = ''; return; }
  // kalau filter sekarang tak ada lagi, balik ke Semua
  if (S.locFilter !== 'all' && S.locFilter !== '__none__' && !locs.includes(S.locFilter)) S.locFilter = 'all';
  const hasNone = S.routers.some((r) => !routerLoc(r));
  const chips = [['all', '📍 Semua (' + S.routers.length + ')']];
  locs.forEach((l) => chips.push([l, '📍 ' + l + ' (' + S.routers.filter((r) => routerLoc(r) === l).length + ')']));
  if (hasNone) chips.push(['__none__', 'Tanpa lokasi']);
  bar.hidden = false;
  bar.innerHTML = chips.map(([v, lbl]) => `<button class="loc-chip ${S.locFilter === v ? 'active' : ''}" data-loc="${esc(v)}">${esc(lbl)}</button>`).join('');
}
function renderTabs() {
  if (tabsDragging) return;
  const el = $('#routerTabs');
  renderLocBar();
  // Semua router tampil sebagai tab (MikroTik & OLT), bisa digeser untuk atur urutan/tampilan awal.
  const shown = filteredRouters();
  if (!shown.find((r) => r.id === S.cur)) { S.cur = shown[0] ? shown[0].id : null; localStorage.setItem('curRouter', S.cur || ''); S.data = null; S.keys = ''; }
  el.innerHTML = shown.map((r) => `<button class="rtab ${r.kind === 'olt' ? 'olt' : ''} ${r.connected ? 'ok' : ''} ${r.id === S.cur ? 'active' : ''}" data-id="${r.id}"><span class="st"></span><span class="rt-nm">${r.kind === 'olt' ? '🔆 ' : ''}${esc(r.name)}</span> <small>${!canSeeCount() ? '•••' : r.online + '/' + (r.online + r.offline)}</small></button>`).join('')
    + (S.role === 'admin' ? `<button class="rtab add" data-add="1">＋ MikroTik</button>` : '');
}
$('#locBar').addEventListener('click', (e) => {
  const c = e.target.closest('.loc-chip'); if (!c) return;
  S.locFilter = c.dataset.loc; localStorage.setItem('locFilter', S.locFilter);
  const shown = filteredRouters();
  if (!shown.find((r) => r.id === S.cur)) { S.cur = shown[0] ? shown[0].id : null; localStorage.setItem('curRouter', S.cur || ''); S.data = null; S.keys = ''; chart.reset(); $('#list').innerHTML = skel(); }
  renderTabs(); poll();
});
$('#routerTabs').addEventListener('click', (e) => {
  if (suppressTabClick) { suppressTabClick = false; e.preventDefault(); e.stopPropagation(); return; }
  const b = e.target.closest('.rtab'); if (!b) return;
  if (b.dataset.add) return openSettings('router-new');
  if (b.dataset.id === S.cur) return;
  S.cur = b.dataset.id; localStorage.setItem('curRouter', S.cur); S.page = 1; S.data = null; S.keys = ''; S.ping = {};
  chart.reset(); renderTabs(); $('#list').innerHTML = skel(); poll();
});
// Tab MikroTik/OLT: SAPUAN BIASA = scroll (lihat tab tersembunyi).
// Atur urutan (admin) butuh TAHAN dulu (long-press) di HP, atau drag dgn mouse.
(function () {
  const el = $('#routerTabs'); let drag = null, pend = null, holdT = null;
  const clearHold = () => { if (holdT) { clearTimeout(holdT); holdT = null; } };
  const orderNow = () => [...el.querySelectorAll('.rtab[data-id]')].map((t) => t.dataset.id);
  const begin = (fromHold) => {
    if (!pend) return;
    drag = { b: pend.b, pid: pend.pid, order0: orderNow().join(',') };
    pend = null; tabsDragging = true; drag.b.classList.add('rtab-drag');
    el.style.touchAction = 'none'; document.body.style.userSelect = 'none';
    try { el.setPointerCapture(drag.pid); } catch (x) {}
    if (fromHold && navigator.vibrate) { try { navigator.vibrate(15); } catch (x) {} }
  };
  el.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.rtab[data-id]'); if (!b) return;
    pend = { b, x0: e.clientX, y0: e.clientY, pid: e.pointerId, mouse: e.pointerType === 'mouse' };
    clearHold();
    if (e.pointerType !== 'mouse') holdT = setTimeout(() => { holdT = null; begin(true); }, 320);
  });
  el.addEventListener('pointermove', (e) => {
    if (pend && !drag) {
      const dx = e.clientX - pend.x0, dy = e.clientY - pend.y0;
      if (pend.mouse) { if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return; begin(false); }
      else { if (Math.abs(dx) > 8 || Math.abs(dy) > 8) { clearHold(); pend = null; } return; } // bergerak sebelum tahan = scroll
    }
    if (!drag) return;
    const tabs = [...el.querySelectorAll('.rtab[data-id]')].filter((t) => t !== drag.b);
    let ref = null;
    for (const t of tabs) { const r = t.getBoundingClientRect(); if (e.clientX < r.left + r.width / 2) { ref = t; break; } }
    if (ref) { if (ref.previousElementSibling !== drag.b) el.insertBefore(drag.b, ref); }
    else { const add = el.querySelector('.rtab.add, .rtab.ghost'); if (add) { if (add.previousElementSibling !== drag.b) el.insertBefore(drag.b, add); } else if (el.lastElementChild !== drag.b) el.appendChild(drag.b); }
  });
  const end = async () => {
    clearHold();
    if (!drag) { pend = null; return; }
    const d = drag; drag = null;
    d.b.classList.remove('rtab-drag'); document.body.style.userSelect = ''; el.style.touchAction = '';
    tabsDragging = false;
    const order = orderNow();
    if (order.join(',') === d.order0) return; // tidak ada perubahan urutan
    suppressTabClick = true; setTimeout(() => { suppressTabClick = false; }, 250);
    S.routers.sort((a, z) => { const ia = order.indexOf(a.id), iz = order.indexOf(z.id); return (ia < 0 ? 999 : ia) - (iz < 0 ? 999 : iz); });
    try { await api('/api/config/router/order', { method: 'POST', body: { order } }); toast('Urutan disimpan'); } catch (e) { toast('Gagal simpan urutan'); }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', () => { clearHold(); if (drag && drag.b) drag.b.classList.remove('rtab-drag'); tabsDragging = false; drag = null; pend = null; document.body.style.userSelect = ''; el.style.touchAction = ''; });
})();
const skel = () => Array.from({ length: 6 }, () => '<div class="skel"></div>').join('');

/* ---------- Polling ---------- */
let pollTimer;
async function poll() {
  clearTimeout(pollTimer);
  if (S.cur) {
    try { const id = S.cur; const j = await api('/api/status?id=' + encodeURIComponent(id)); if (id === S.cur && j.state) { S.data = j; S.recvAt = Date.now(); S.skew = j.now - S.recvAt; render(); } }
    catch (e) { if (e.message !== 'login') { $('#routerErr').hidden = false; $('#routerErr').textContent = 'Server monitor tidak bisa dihubungi...'; } }
  } else renderEmpty();
  pollTimer = setTimeout(poll, S.interval * 1000);
}
setInterval(loadRouters, 10000);
function renderEmpty() { $('#list').innerHTML = S.role === 'admin' ? '<div class="empty">Belum ada MikroTik.<br><br><button class="btn pri" onclick="openSettings(\'router-new\')">＋ Tambah MikroTik</button></div>' : '<div class="empty">Belum ada MikroTik.</div>'; $('#pager').innerHTML = ''; }

/* ---------- Grafik trafik ---------- */
const chart = (() => {
  let cv = null, ctx = null, hist = [], disp = { rx: [], tx: [] }, max = 1, dmap = new Map();
  function resize() { if (!cv) return; const r = cv.getBoundingClientRect(); const d = devicePixelRatio || 1; cv.width = r.width * d; cv.height = r.height * d; }
  addEventListener('resize', resize);
  function draw() {
    if (cv && ctx) {
      const W = cv.width, H = cv.height; ctx.clearRect(0, 0, W, H);
      if (hist.length) {
        const nm = new Map();
        for (const h of hist) { const o = dmap.get(h.t) || { rx: dmap.size ? h.rx * 0.2 : h.rx, tx: dmap.size ? h.tx * 0.2 : h.tx }; o.rx += (h.rx - o.rx) * 0.12; o.tx += (h.tx - o.tx) * 0.12; nm.set(h.t, o); }
        dmap = nm; disp.rx = hist.map((h) => nm.get(h.t).rx); disp.tx = hist.map((h) => nm.get(h.t).tx);
        const tmax = Math.max(1e5, ...hist.map((h) => Math.max(h.rx, h.tx))) * 1.15; max += (tmax - max) * 0.1;
        ctx.strokeStyle = 'rgba(128,140,180,.12)'; ctx.lineWidth = 1;
        for (let i = 1; i < 4; i++) { const y = H * i / 4; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        const line = (arr, c1, c2) => {
          const step = W / Math.max(1, 59); const off = W - (arr.length - 1) * step;
          const pts = arr.map((v, i) => [off + i * step, H - 2 - (v / max) * (H - 6)]);
          ctx.beginPath(); pts.forEach(([x, y], i) => { if (!i) ctx.moveTo(x, y); else { const [px, py] = pts[i - 1]; const cx = (px + x) / 2; ctx.bezierCurveTo(cx, py, cx, y, x, y); } });
          const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, c2); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.strokeStyle = c1; ctx.lineWidth = 2 * (devicePixelRatio || 1); ctx.shadowColor = c1; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
          if (pts.length) { ctx.lineTo(pts[pts.length - 1][0], H); ctx.lineTo(pts[0][0], H); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); const [lx, ly] = pts[pts.length - 1]; ctx.beginPath(); ctx.arc(lx - 3, ly, 3 * (devicePixelRatio || 1), 0, 7); ctx.fillStyle = c1; ctx.fill(); }
        };
        line(disp.rx, '#14d98c', 'rgba(20,217,140,.35)'); line(disp.tx, '#6aa8ff', 'rgba(43,107,255,.3)');
      }
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
  return { attach(el) { cv = el; ctx = el ? el.getContext('2d') : null; setTimeout(resize, 0); }, detach() { cv = null; ctx = null; }, resize, set(h) { hist = h.slice(-60); }, reset() { hist = []; disp = { rx: [], tx: [] }; max = 1; dmap = new Map(); } };
})();

/* ---------- Widget dashboard ---------- */
const ALL_WIDGETS = { cpu: 'CPU & Sistem', traffic: 'Trafik Internet', internet: 'Ping Internet', uptime: 'Uptime (Ping 24/7)', bandwidth: 'Monitor Bandwidth', health: 'Kesehatan Jaringan', dc: 'DC Hari Ini (24 jam)' };
let layout = loadLayout();
function loadLayout() {
  const raw = (() => { try { return localStorage.getItem('ppmonWidgets'); } catch (e) { return null; } })();
  if (raw != null) {
    try { const l = JSON.parse(raw); if (Array.isArray(l)) { let r = l.filter((w) => ALL_WIDGETS[w.id]); if (l.length && !localStorage.getItem('ppmonDcAdded')) { if (!r.find((w) => w.id === 'dc')) r.push({ id: 'dc', size: 'lg' }); try { localStorage.setItem('ppmonDcAdded', '1'); localStorage.setItem('ppmonWidgets', JSON.stringify(r)); } catch (e) {} } return r; } } catch (e) {}
  }
  try { localStorage.setItem('ppmonDcAdded', '1'); } catch (e) {}
  return [{ id: 'cpu', size: 'sm' }, { id: 'traffic', size: 'sm' }, { id: 'internet', size: 'lg' }, { id: 'dc', size: 'lg' }];
}
// Susunan widget disimpan KHUSUS per-HP (lokal), tidak dikirim ke server.
// Jadi walau 1 akun admin dipakai banyak HP, tiap HP punya tata letak sendiri —
// ubah widget di satu HP tidak mengubah HP lain.
function saveLayout() { try { localStorage.setItem('ppmonWidgets', JSON.stringify(layout)); } catch (e) {} }
let _pushT = null;
function pushLayout(now) {
  clearTimeout(_pushT);
  const go = () => { api('/api/config/widgets', { method: 'POST', body: { layout } }).then(() => { if (now) toast('Tata letak tersimpan ✓'); }).catch(() => { if (now) toast('Gagal simpan ke server'); }); };
  if (now) go(); else _pushT = setTimeout(go, 800);
}
// pakai layout dari server kalau ada (biar permanen walau cache WebView dibersihkan)
function adoptServerLayout(l) {
  if (!Array.isArray(l)) return;
  const r = l.filter((w) => w && ALL_WIDGETS[w.id]).map((w) => ({ id: w.id, size: w.size === 'lg' ? 'lg' : 'sm' }));
  layout = r; // hormati pilihan user, termasuk kalau semua widget sengaja dihapus
  try { localStorage.setItem('ppmonWidgets', JSON.stringify(layout)); } catch (e) {}
  renderWidgets();
}

function wBody(id) {
  if (id === 'cpu') return `<div class="sys-card cpu"><div class="gauge"><svg viewBox="0 0 120 120"><defs><linearGradient id="gcpu" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#00d4a6"/><stop offset="1" stop-color="var(--blue)"/></linearGradient></defs><circle cx="60" cy="60" r="50" class="g-bg"/><circle cx="60" cy="60" r="50" class="g-val" id="cpuRing" stroke="url(#gcpu)"/></svg><div class="g-text"><b id="cpuVal">0</b><span>%</span><small>CPU</small></div></div><div class="sys-info" id="sysInfo">—</div></div>`;
  if (id === 'traffic') return `<div class="traf"><div class="traf-head"><span class="tlabel">Trafik <b id="ifName">-</b></span><span class="tval rx">↓ <b id="rxVal">0</b></span><span class="tval tx">↑ <b id="txVal">0</b></span></div><canvas id="chart"></canvas><div class="bwbox" id="bwbox"><div class="bw-cell"><small>Hari ini</small><b id="bwToday">—</b><span id="bwTodayDU"></span></div><div class="bw-cell"><small>Minggu ini</small><b id="bwWeek">—</b><span id="bwWeekDU"></span></div><div class="bw-cell"><small>Bulan ini</small><b id="bwMonth">—</b><span id="bwMonthDU"></span></div></div></div>`;
  if (id === 'internet') return `<div class="netmon" id="netmon"></div>`;
  if (id === 'uptime') return `<div class="upmon" id="upmon"><p class="hint" style="padding:6px 2px">Memuat…</p></div>`;
  if (id === 'bandwidth') return `<div class="bwmon" id="bwmon"><p class="hint" style="padding:6px 2px">Memuat…</p></div>`;
  if (id === 'health') return `<div class="hlth" id="healthBox"><p class="hint" style="padding:6px 2px">Memuat…</p></div>`;
  if (id === 'dc') return `<div class="dcwrap"><div class="dc-top"><span id="dcTotal">0 DC hari ini</span><small>reset 00:00</small></div><div class="dc-list" id="dcList"></div></div>`;
  return '';
}
function renderWidgets() {
  const el = $('#widgets');
  el.innerHTML = layout.map((w) => `<div class="widget size-${w.size}" data-id="${w.id}"><div class="w-head"><span class="w-grip" title="Geser">⋮⋮</span><b>${esc(ALL_WIDGETS[w.id])}</b><button class="w-btn" data-w="size" title="Perbesar/kecilkan">⤢</button><button class="w-btn x" data-w="del" title="Hapus">✕</button></div><div class="w-body">${wBody(w.id)}</div></div>`).join('');
  const cv = $('#chart'); if (cv) chart.attach(cv); else chart.detach();
  if (S.data) render();
  refreshUptime(); refreshBw();
}
$('#widgets').addEventListener('click', (e) => {
  const btn = e.target.closest('.w-btn'); if (!btn) return;
  const wEl = btn.closest('.widget'); const id = wEl.dataset.id; const item = layout.find((x) => x.id === id);
  if (btn.dataset.w === 'del') { layout = layout.filter((x) => x.id !== id); saveLayout(); renderWidgets(); }
  else if (btn.dataset.w === 'size') { item.size = item.size === 'lg' ? 'sm' : 'lg'; saveLayout(); wEl.classList.toggle('size-lg', item.size === 'lg'); wEl.classList.toggle('size-sm', item.size === 'sm'); chart.resize(); }
});
// drag reorder
let drag = null;
$('#widgets').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.w-grip'); if (!grip) return;
  const wEl = grip.closest('.widget'); drag = { el: wEl, sx: e.clientX, sy: e.clientY, moved: false };
  grip.setPointerCapture(e.pointerId);
  grip.addEventListener('pointermove', dragMove); grip.addEventListener('pointerup', dragUp); grip.addEventListener('pointercancel', dragUp);
});
function dragMove(e) {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return;
  drag.moved = true; drag.el.classList.add('wdrag');
  const others = [...$('#widgets').querySelectorAll('.widget:not(.wdrag)')]; let after = null;
  for (const w of others) { const r = w.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { after = w; break; } }
  const cont = $('#widgets'); if (after) cont.insertBefore(drag.el, after); else cont.appendChild(drag.el);
}
function dragUp(e) {
  if (!drag) return; const g = e.currentTarget; g.removeEventListener('pointermove', dragMove); g.removeEventListener('pointerup', dragUp); g.removeEventListener('pointercancel', dragUp);
  if (drag.moved) { drag.el.classList.remove('wdrag'); layout = [...$('#widgets').querySelectorAll('.widget')].map((w) => ({ id: w.dataset.id, size: w.classList.contains('size-lg') ? 'lg' : 'sm' })); saveLayout(); const cv = $('#chart'); if (cv) chart.attach(cv); }
  drag = null;
}
$('#btnAddWidget').onclick = (e) => {
  e.stopPropagation(); const pop = $('#addWidgetPop'); const hidden = Object.keys(ALL_WIDGETS).filter((id) => !layout.find((w) => w.id === id));
  $('#addWidgetList').innerHTML = hidden.length ? hidden.map((id) => `<button class="awitem" data-id="${id}">＋ ${esc(ALL_WIDGETS[id])}</button>`).join('') : '<p class="hint" style="padding:4px 2px">Semua widget sudah tampil.</p>';
  pop.hidden = !pop.hidden;
};
$('#addWidgetPop').addEventListener('click', (e) => { const it = e.target.closest('.awitem'); if (!it || !it.dataset.id) return; layout.push({ id: it.dataset.id, size: ['internet', 'uptime', 'bandwidth', 'health'].includes(it.dataset.id) ? 'lg' : 'sm' }); saveLayout(); $('#addWidgetPop').hidden = true; renderWidgets(); });
$('#btnSaveWidget').onclick = () => { saveLayout(); toast('Tata letak HP ini tersimpan ✓'); };
$('#btnResetWidget').onclick = () => { try { localStorage.removeItem('ppmonWidgets'); localStorage.removeItem('ppmonDcAdded'); } catch (e) {} layout = loadLayout(); saveLayout(); renderWidgets(); toast('Widget dikembalikan ke awal'); };

/* ---------- Render ---------- */
const animNum = (el, to) => { if (!el) return; const from = +el.dataset.v || 0; el.dataset.v = to; if (from === to) { el.textContent = to; return; } const t0 = performance.now(); const step = (t) => { const k = Math.min(1, (t - t0) / 600); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); };

function render() {
  const { state: st, router } = S.data; const err = $('#routerErr');
  if (!st) return;
  const isOlt = router.kind === 'olt';
  $('#widgets').style.display = isOlt ? 'none' : '';
  document.querySelector('.wtools').style.display = isOlt ? 'none' : '';
  if (!st.connected) { err.hidden = false; err.textContent = '⚠ "' + router.name + '" tidak terhubung: ' + (st.error || '') + ' — data di bawah data terakhir.'; }
  else if (st.warn) { err.hidden = false; err.style.color = '#ffce54'; err.textContent = '⚠ ' + st.warn; }
  else { err.hidden = true; err.style.color = ''; }

  const res = st.resource || {}; const cpu = res.cpu || 0;
  const ring = $('#cpuRing'); if (ring) { ring.style.strokeDashoffset = 314.16 * (1 - cpu / 100); $('.gauge')?.classList.toggle('hot', cpu >= 80); animNum($('#cpuVal'), cpu); }
  const si = $('#sysInfo'); if (si) {
    if (res.board) {
      const tC = res.temp != null ? Math.round(res.temp) : null; const cC = res.cpuTemp != null ? Math.round(res.cpuTemp) : null;
      const tShow = tC != null ? tC : cC; const tCls = tShow == null ? '' : (tShow >= 60 ? 'hot' : tShow >= 50 ? 'warm' : 'cool');
      const tempHtml = tShow != null ? `<span class="hw-temp ${tCls}">🌡 ${tShow}°C${cC != null && tC != null && cC !== tC ? ' <small>(CPU ' + cC + '°)</small>' : ''}</span>` : '';
      const voltHtml = res.voltage != null ? `<span class="hw-volt">⚡ ${(+res.voltage).toFixed(1)} V</span>` : '';
      const hw = (tempHtml || voltHtml) ? `<div class="hw-row">${tempHtml}${voltHtml}</div>` : '';
      si.innerHTML = `<b>${esc(res.board)}</b><br>ROS ${esc(res.version)}<br>Up ${fmtDur(res.uptime)}<br>RAM ${fmtBytes(res.memTotal - res.memFree)}/${fmtBytes(res.memTotal)}${hw}`;
    } else si.innerHTML = (st.connected ? 'Memuat...' : 'Offline');
  }

  const tr = st.traffic || {}; const ifn = $('#ifName'); if (ifn) { ifn.textContent = tr.iface || '(atur di ⚙)'; $('#rxVal').textContent = fmtBps(tr.rx); $('#txVal').textContent = fmtBps(tr.tx); }
  if ($('#chart')) chart.set(tr.history || []);
  if ($('#bwbox')) renderBw(S.data.bw);
  if ($('#netmon')) renderSites(st.sites || []);
  if ($('#dcList')) renderDc(S.data.dc);
  if ($('#healthBox')) renderHealth(S.data.state, S.data.dc);

  const users = st.users || []; const on = users.filter((u) => u.online).length;
  animNum($('#cAll'), users.length); animNum($('#cOn'), on); animNum($('#cOff'), users.length - on);
  const rt = S.routers.find((r) => r.id === router.id); if (rt) { rt.online = on; rt.offline = users.length - on; rt.connected = st.connected; }
  updateTypeFilter(users);
  renderOnuMerge(st, isOlt);
  renderList();
}

/* ---------- Gabungan ONU OLT di halaman MikroTik ---------- */
function renderOnuMerge(st, isOlt) {
  let box = $('#onuMerge');
  const onu = st.onu;
  if (isOlt || !onu) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('div'); box.id = 'onuMerge'; const list = $('#list'); list.parentNode.insertBefore(box, list); }
  const un = onu.unmatched || [];
  // hanya bangun ulang bila isi berubah (cegah kedip & jaga state buka/tutup)
  const sig = onu.matched + '/' + onu.total + '|' + un.map((o) => (o.sn || '') + (rxBucket(o) || '') + (o.cause ? o.cause.code : '')).join(',');
  if (box.dataset.sig === sig) return;
  const wasOpen = box.querySelector('#onuUn') && !box.querySelector('#onuUn').hidden;
  box.dataset.sig = sig;
  const adm = true;
  const sline = (o) => { const rxc = rxClass(o.rx); const cause = (!o.online && o.cause) ? `<span class="cause-mini cause-${o.cause.code}" title="${esc(o.cause.hint || '')}">${esc(o.cause.text)}</span>` : ''; const lnk = adm ? `<button class="btn-link mini" data-link="${esc(o.sn || '')}" data-nm="${esc(o.name || o.sn || '')}" title="Tautkan ke akun PPPoE">🔗</button>` : ''; return `<div class="onu-row ${o.online ? '' : 'off'}"><span class="onu-mac rx-hist" data-sn="${esc(o.sn || '')}" data-nm="${esc(o.name || o.sn || '')}" title="Klik: riwayat redaman 7 hari">${esc(o.sn || '-')}${IC_CHART}</span><span class="onu-nm">${esc(o.name || '')}${o.olt ? ' · <small style=\'opacity:.6\'>' + esc(o.olt) + '</small>' : ''}${cause}</span><b class="rxv ${rxc}">${o.rx != null ? o.rx + ' dBm' : (o.online ? '—' : 'offline')}</b>${lnk}</div>`; };
  const vw = false;
  box.innerHTML = `<div class="onu-sum"><span>🔗 Redaman OLT tergabung</span><b>${vw ? '✱/✱' : onu.matched + '/' + onu.total} ONU cocok</b>${un.length ? `<button class="btn mini" id="onuToggle">${vw ? '✱' : un.length} ONU belum cocok ▾</button>` : ''}</div>${un.length ? `<div class="onu-un" id="onuUn" ${wasOpen ? '' : 'hidden'}>${un.map(sline).join('')}<p class="hint" style="margin:6px 8px 2px">ONU di atas belum ketemu akun PPPoE-nya. Atur <b>buang digit MAC</b> di Pengaturan → Gabung OLT, atau cek caller-id PPPoE.</p></div>` : ''}`;
  const tg = $('#onuToggle'); if (tg) { if (wasOpen) tg.innerHTML = 'Sembunyikan ▴'; tg.onclick = () => { const u = $('#onuUn'); u.hidden = !u.hidden; tg.innerHTML = (u.hidden ? (vw ? '✱' : un.length) + ' ONU belum cocok ▾' : 'Sembunyikan ▴'); }; }
}

/* ---------- Ping internet (widget) ---------- */
// Warna otomatis dari nama server (tanpa favicon situs) — lingkaran + 1 huruf inisial
function initColor(name) { let h = 0; const s = String(name || '?'); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return 'hsl(' + (h % 360) + ' 62% 47%)'; }
function siteRow(s) { const nm = s.name || s.host || '?'; const init = ((nm.trim()[0]) || '?').toUpperCase(); return `<div class="nm-row" data-k="${esc(s.host)}"><span class="nm-ico" style="background:${initColor(nm)}">${esc(init)}</span><span class="nm-name">${esc(nm)}</span><span class="nm-bar"><i></i></span><span class="nm-val"></span><span class="nm-dot"></span></div>`; }
function updateSiteRow(row, s) { const up = s.status === 'up'; const hi = up && s.avg != null && s.avg > 120; row.className = 'nm-row ' + (up ? (hi ? 'up hi' : 'up') : (s.status === 'wait' ? 'wait' : s.status)); const w = up ? Math.min(100, Math.max(6, (s.avg || 0) / 2)) : 0; row.querySelector('.nm-bar i').style.width = w + '%'; row.querySelector('.nm-val').textContent = s.status === 'up' ? (s.avg + ' ms') : s.status === 'wait' ? '...' : s.status === 'down' ? 'Down' : 'Error'; }
function fmtSince(ts) { if (!ts) return ''; const s = Math.floor((Date.now() - ts) / 1000); if (s < 60) return s + 'd'; const m = Math.floor(s / 60); if (m < 60) return m + 'm'; const h = Math.floor(m / 60); if (h < 24) return h + 'j ' + (m % 60) + 'm'; return Math.floor(h / 24) + 'h ' + (h % 24) + 'j'; }
function renderUptime(list) {
  const el = $('#upmon'); if (!el) return;
  if (!list.length) { el.innerHTML = '<p class="hint" style="padding:6px 2px">Belum ada target.' + (S.role === 'admin' ? ' Atur di ⚙ Pengaturan → Ping &amp; Notif → Uptime (maks 10).' : '') + '</p>'; return; }
  el.innerHTML = list.map((t) => {
    const cls = t.unknown ? 'wait' : (t.up ? 'up' : 'down');
    const ms = t.unknown ? '…' : (t.up ? ((t.lastMs != null ? t.lastMs + ' ms' : 'UP')) : 'DOWN');
    const pct = t.pct == null ? '—' : (t.pct >= 99.95 ? '100%' : t.pct.toFixed(2) + '%');
    const pcls = t.pct == null ? '' : (t.pct >= 99 ? 'g' : t.pct >= 95 ? 'y' : 'r');
    const sub = (t.up || t.unknown) ? esc(t.host) : (esc(t.host) + ' · ' + fmtSince(t.since));
    const hist = t.hist || [];
    const spark = hist.length ? hist.map((h) => { if (!h.up) return '<i class="d" style="height:100%"></i>'; const m = h.ms == null ? 40 : h.ms; const ht = Math.max(20, Math.min(100, Math.round(m / 2))); const c = m < 80 ? 'g' : m < 160 ? 'y' : 'o'; return `<i class="${c}" style="height:${ht}%"></i>`; }).join('') : '<span class="spark-empty">menunggu data…</span>';
    return `<div class="uprow"><span class="updot ${cls}"></span><div class="upname"><b>${esc(t.label)}</b><small>${sub}</small></div><span class="upms ${cls}">${ms}</span><span class="uppct ${pcls}" title="Uptime ${t.checks} cek">${pct}</span><div class="upspark">${spark}</div></div>`;
  }).join('');
}
const _bwHist = {};
function fmtbps(v) { if (v == null) return '—'; if (v >= 1e9) return (v / 1e9).toFixed(2) + ' G'; if (v >= 1e6) return (v / 1e6).toFixed(1) + ' M'; if (v >= 1e3) return (v / 1e3).toFixed(0) + ' K'; return Math.round(v) + ' '; }
function renderBwMon(list) {
  const el = $('#bwmon'); if (!el) return;
  if (!list.length) { el.innerHTML = '<p class="hint" style="padding:6px 2px">Belum ada interface.' + (S.role === 'admin' ? ' Atur di ⚙ Pengaturan → Ping &amp; Notif → Monitor Bandwidth (maks 5).' : '') + '</p>'; return; }
  el.innerHTML = list.map((t) => {
    const key = t.router + '|' + t.name; const h = _bwHist[key] || (_bwHist[key] = { rx: [], tx: [] });
    if (t.ok) { h.rx.push(t.rx || 0); h.tx.push(t.tx || 0); if (h.rx.length > 32) { h.rx.shift(); h.tx.shift(); } }
    const max = Math.max(1, ...h.rx, ...h.tx);
    const spark = (arr, cls) => arr.map((v) => `<i class="${cls}" style="height:${Math.max(6, Math.round(v / max * 100))}%"></i>`).join('');
    const bad = !t.ok ? '<span class="bw-off">⚠ tak terhubung</span>' : (!t.running ? '<span class="bw-off">interface mati</span>' : '');
    return `<div class="bwrow"><div class="bw-top"><div class="bw-name"><b>${esc(t.label)}</b><small>${esc(t.router)} · ${esc(t.name)}</small></div><div class="bw-fig"><span class="bw-dl">▼ ${fmtbps(t.rx)}bps</span><span class="bw-ul">▲ ${fmtbps(t.tx)}bps</span></div></div>${bad || `<div class="bwspark"><div class="bwspk">${spark(h.rx, 'dl')}</div><div class="bwspk">${spark(h.tx, 'ul')}</div></div>`}</div>`;
  }).join('');
}
async function refreshBw() { const el = $('#bwmon'); if (!el) return; try { const j = await api('/api/bwrates'); renderBwMon(j.ifaces || []); } catch (e) {} }
setInterval(refreshBw, 3000);
let _upLast = '';
async function refreshUptime() { const el = $('#upmon'); if (!el) return; try { const j = await api('/api/uptime'); const key = JSON.stringify(j.targets || []); if (key === _upLast && el.querySelector('.uprow')) return; _upLast = key; renderUptime(j.targets || []); } catch (e) {} }
setInterval(refreshUptime, 5000);
function renderSites(sites) { const el = $('#netmon'); if (!el) return; sites = sites || []; if (el.children.length !== sites.length || [...el.children].some((c, i) => c.dataset.k !== sites[i].host)) { el.innerHTML = sites.map(siteRow).join(''); [...el.children].forEach((c, i) => (c.style.animationDelay = i * 45 + 'ms')); } sites.forEach((s, i) => updateSiteRow(el.children[i], s)); }

/* ---------- Total BW (hari/minggu/bulan) ---------- */
function renderBw(bw) {
  const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
  const fill = (per, totId, duId) => { const rx = per ? per.rx : 0, tx = per ? per.tx : 0; set('#' + totId, fmtBytes(rx + tx)); set('#' + duId, '↓' + fmtBytes(rx) + ' ↑' + fmtBytes(tx)); };
  fill(bw && bw.today, 'bwToday', 'bwTodayDU'); fill(bw && bw.week, 'bwWeek', 'bwWeekDU'); fill(bw && bw.month, 'bwMonth', 'bwMonthDU');
}

/* ---------- Widget DC hari ini ---------- */
function renderHealth(st, dc) {
  const el = $('#healthBox'); if (!el) return;
  const users = (st && st.users) || [];
  const cust = users.filter((u) => u.type !== 'onu'); // pelanggan pppoe/static (abaikan ONU OLT)
  const total = cust.length; const online = cust.filter((u) => u.online).length; const offline = total - online;
  const list = (dc && dc.list) || []; const dcTotal = list.reduce((a, b) => a + b.count, 0); const dcAcc = list.length;
  const onlinePct = total ? online / total * 100 : 100;
  let score = Math.round(onlinePct - Math.min(35, (total ? dcTotal / total : 0) * 22));
  score = Math.max(0, Math.min(100, score));
  if (!total) { el.innerHTML = '<p class="hint" style="padding:8px 2px">Belum ada akun pelanggan di MikroTik ini.</p>'; return; }
  const lvl = score >= 85 ? { k: 'good', t: 'SEHAT', e: '💚' } : score >= 65 ? { k: 'warn', t: 'PERLU PERHATIAN', e: '💛' } : { k: 'bad', t: 'BURUK', e: '🔴' };
  const diag = []; if (offline > 0) diag.push(offline + ' akun offline'); if (dcTotal > 0) diag.push(dcTotal + ' DC/24 jam di ' + dcAcc + ' akun'); if (!diag.length) diag.push('Semua akun stabil & online 🎉');
  let tip = ''; if (score < 65) tip = dcTotal > offline * 2 ? 'Banyak putus-nyambung — cek redaman ONU, kabel/konektor, atau beban OLT.' : 'Banyak akun offline — cek uplink/router atau pemadaman listrik di area.'; else if (score < 85) tip = 'Ada gangguan ringan — pantau akun yang sering DC.';
  el.innerHTML = `<div class="hl-main hl-${lvl.k}"><div class="hl-score"><b>${score}</b><span>/100</span></div><div class="hl-stat"><div class="hl-badge hl-${lvl.k}">${lvl.e} ${lvl.t}</div><div class="hl-sub">${diag.join(' · ')}</div></div></div>
    <div class="hl-metrics"><div class="hl-m"><small>Online</small><b class="g">${online}/${total}</b></div><div class="hl-m"><small>Offline</small><b class="${offline ? 'r' : ''}">${offline}</b></div><div class="hl-m"><small>DC 24 jam</small><b class="${dcTotal >= 5 ? 'r' : dcTotal ? 'y' : ''}">${dcTotal}x</b></div><div class="hl-m"><small>Akun DC</small><b>${dcAcc}</b></div></div>${tip ? `<div class="hl-tip">💡 ${tip}</div>` : ''}`;
}
function renderDc(dc) {
  const el = $('#dcList'); if (!el) return; const list = (dc && dc.list) || [];
  const total = list.reduce((a, b) => a + b.count, 0);
  const tt = $('#dcTotal'); if (tt) tt.textContent = total + ' DC hari ini • ' + list.length + ' akun';
  if (!list.length) { el.innerHTML = '<div class="dc-empty">Belum ada yang DC hari ini 🎉</div>'; return; }
  const lim = Math.min(20, (dc && dc.limit) || 6);
  el.innerHTML = list.slice(0, lim).map((d, i) => `<div class="dc-row"><span class="dc-rank">${i + 1}</span><span class="dc-name" title="${esc(d.name)}">${esc(d.name)}${d.type === 'static' ? ' <i class=\'dc-st\'>static</i>' : ''}</span><span class="dc-jam">${d.last ? jamOf(d.last) : ''}</span><span class="dc-cnt ${d.count >= 5 ? 'hi' : ''}">${d.count}x</span></div>`).join('');
}
function jamOf(ts) { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

/* ---------- Daftar akun ---------- */
function updateTypeFilter(users) { const has = users.some((u) => u.type === 'static'); $('#typeFilter').style.display = has ? 'flex' : 'none'; if (!has && S.type === 'static') S.type = 'all'; const hasRx = users.some((u) => u.rx != null || u.onuSn || u.type === 'onu'); $('#rxFilter').style.display = hasRx ? 'flex' : 'none'; if (!hasRx && S.rx !== 'all') S.rx = 'all'; }
function rxBucket(u) { const rx = u.rx; if (rx == null) return (!u.online || u.type === 'onu') ? 'los' : null; if (rx >= -25) return 'good'; if (rx >= -27) return 'warn'; return 'bad'; }
function filtered() {
  const users = S.data?.state?.users || []; const q = S.q.toLowerCase();
  const hit = (u) => !q || u.name.toLowerCase().includes(q) || (u.label || '').toLowerCase().includes(q) || (u.note || '').toLowerCase().includes(q) || (u.alamat || '').toLowerCase().includes(q) || (u.ip || u.target || '').toLowerCase().includes(q) || (u.comment || '').toLowerCase().includes(q) || (u.callerId || '').toLowerCase().includes(q) || (u.onuSn || u.sn || '').toLowerCase().includes(q) || (u.onuName || '').toLowerCase().includes(q);
  let a = users.filter((u) => (S.type === 'all' || u.type === S.type) && (S.filter === 'all' || (S.filter === 'on' ? u.online : !u.online)) && (S.rx === 'all' || rxBucket(u) === S.rx) && hit(u));
  const byName = (x, y) => x.name.localeCompare(y.name, 'id', { numeric: true });
  // offline: putus terbaru di atas, terlama di bawah (offlineSince menurun)
  const offNewest = (x, y) => (x.online === y.online ? 0 : (x.online ? 1 : -1)) || ((y.offlineSince || 0) - (x.offlineSince || 0)) || byName(x, y);
  if (S.filter === 'off') a.sort(offNewest);
  else if (S.sort === 'name') a.sort(byName);
  else if (S.sort === 'on') a.sort((x, y) => (y.online - x.online) || byName(x, y));
  else if (S.sort === 'off') a.sort(offNewest);
  else if (S.sort === 'dl') a.sort((x, y) => (y.dl || 0) - (x.dl || 0));
  else a.sort(byName);
  return a;
}
function onuUrl(ip) { const r = S.data.router; const https = r.onuHttps; const port = +r.onuPort || (https ? 443 : 80); const def = (https && port === 443) || (!https && port === 80); return (https ? 'https://' : 'http://') + ip + (def ? '' : ':' + port); }

function locBar(u) {
  if (u.lat != null && u.lng != null) {
    const url = 'https://www.google.com/maps/search/?api=1&query=' + u.lat + ',' + u.lng;
    return `<a class="loc-bar" href="${url}" target="_blank" rel="noopener" data-label="${esc(u.label || u.name)}" onclick="return openMapsLoc(event,'${u.lat}','${u.lng}')">${IC_PIN}<span class="loc-co">${u.lat}, ${u.lng}</span><span class="loc-go">Buka Maps ›</span></a>`;
  }
  if (u.mapUrl) return `<a class="loc-bar" href="${esc(u.mapUrl)}" target="_blank" rel="noopener">${IC_PIN}<span class="loc-co">Link Google Maps</span><span class="loc-go">Buka Maps ›</span></a>`;
  if (S.role === 'admin') return `<button class="loc-bar empty" data-edit-k="${esc(u.uid)}">${IC_PIN}<span>Set lokasi rumah</span></button>`;
  return '';
}
function rxClass(rx) { if (rx === null || rx === undefined) return 'rx-los'; if (rx >= -25) return 'rx-good'; if (rx >= -27) return 'rx-warn'; return 'rx-bad'; }
function rxLabel(rx) { if (rx === null || rx === undefined) return 'LOS'; if (rx >= -25) return 'Baik'; if (rx >= -27) return 'Waspada'; return 'Buruk'; }
function onuCard(u) {
  const off = !u.online; const k = esc(u.uid); const rxc = rxClass(u.rx);
  const dist = u.distance != null ? (u.distance >= 1000 ? (u.distance / 1000).toFixed(2) + ' km' : u.distance + ' m') : '-';
  const edit = S.role === 'admin' ? `<button class="c-edit" data-edit-k="${k}" title="Edit nama & lokasi">${IC_EDIT}</button>` : '';
  const mapsBtn = (u.lat != null && u.lng != null) ? `<a class="btn-maps" href="https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lng}" target="_blank" rel="noopener" data-label="${esc(u.label || u.name)}" onclick="return openMapsLoc(event,'${u.lat}','${u.lng}')">${IC_PIN}Maps</a>` : '';
  return `<div class="card onu ${off ? 'off' : ''}" data-k="${k}" data-nm="${esc(u.label || u.name)}">
    <div class="c-row"><span class="c-ava ${off ? 'off' : ''}">${avaOf(u.label || u.name)}</span><span class="sdot"></span><div class="c-ident"><span class="c-name" title="${esc(u.name)}">${esc(u.label || u.name)}</span>${u.sn ? `<span class="c-serv">SN ${esc(u.sn)}</span>` : ''}</div><span class="tbadge onu">ONU</span><span class="badge">${off ? 'OFFLINE' : 'ONLINE'}</span>${edit}</div>
    ${off ? (u.offlineSince ? `<div class="off-time">${CLOCK_RED}<span>Putus jam <b>${fmtDate(u.offlineSince)}</b></span></div><div class="off-dur" data-off="${u.offlineSince}"><span class="ol-lbl">Lama offline</span><b>${fmtDur((nowSrv() - u.offlineSince) / 1000)}</b></div>` : `<div class="off-time">${CLOCK_RED}<span>Offline</span></div>`) : ''}
    ${(off && u.cause) ? `<div class="c-cause cause-${u.cause.code}" title="${esc(u.cause.hint || '')}">⚠ ${esc(u.cause.text)}</div>` : ''}
    <div class="onu-row">
      <div class="rxbox ${rxc} rx-hist" data-sn="${esc(u.sn || '')}" data-nm="${esc(u.label || u.name)}" title="Klik: riwayat redaman 7 hari"><small>Redaman ${IC_CHART}</small><b>${u.rx != null ? u.rx + ' <i>dBm</i>' : '— LOS'}</b><span>${rxLabel(u.rx)}</span></div>
      <div class="onu-meta"><div><small>Jarak</small><b>${dist}</b></div><div><small>Port/ID</small><b>${esc(u.index || '-')}</b></div></div>
    </div>
    ${mapsBtn ? `<div class="onu-act">${mapsBtn}</div>` : ''}
  </div>`;
}
function cardHTML(u) {
  if (u.type === 'onu') return onuCard(u);
  const off = !u.online; const k = esc(u.uid); const ip = u.ip || u.target || '';
  const isStatic = u.type === 'static';
  const mac = (!off && u.callerId) ? `<div class="c-mac">MAC <b>${esc(u.callerId)}</b></div>` : '';
  const paket = (!off && !isStatic) ? (u.profile || '') : '';
  const pktBadge = paket ? `<span class="pkt">${esc(paket)}</span>` : '';
  let mid;
  if (!off) {
    mid = isStatic
      ? `<div class="c-sub">${CLOCK}<span>Static aktif</span></div><div class="c-ip">IP <b>${esc(ip || '-')}</b></div>${mac}`
      : `<div class="c-sub">${CLOCK}<span>Aktif</span> <span class="up" data-up="${u.uptimeSec}">${fmtDur(u.uptimeSec)}</span></div><div class="c-ip">IP <b>${esc(ip || '-')}</b>${pktBadge}</div>${mac}`;
  } else {
    mid = u.offlineSince
      ? `<div class="off-time">${CLOCK_RED}<span>Putus jam <b>${fmtDate(u.offlineSince)}</b></span></div><div class="off-dur" data-off="${u.offlineSince}"><span class="ol-lbl">Lama offline</span><b>${fmtDur((nowSrv() - u.offlineSince) / 1000)}</b></div>`
      : `<div class="off-time">${CLOCK_RED}<span>Offline (jam putus belum tercatat)</span></div>`;
  }
  const pr = S.ping[u.uid];
  const typeBadge = isStatic ? '<span class="tbadge st">STATIC</span>' : '<span class="tbadge pp">PPPoE</span>';
  const hasGeo = u.lat != null && u.lng != null;
  const ident = u.label
    ? `<div class="c-ident"><span class="c-label" title="${esc(u.label)}">${esc(u.label)}</span><span class="c-pppoe">${esc(u.name)}</span></div>`
    : `<div class="c-ident"><span class="c-name" title="${esc(u.name)}">${esc(u.name)}</span></div>`;
  const edit = S.role === 'admin' ? `<button class="c-edit" data-edit-k="${k}" title="Edit nama & titik koordinat">${IC_EDIT}</button>` : '';
  const mapsBtn = hasGeo ? `<a class="btn-maps" href="https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lng}" target="_blank" rel="noopener" data-label="${esc(u.label || u.name)}" onclick="return openMapsLoc(event,'${u.lat}','${u.lng}')">${IC_PIN}Maps</a>` : u.mapUrl ? `<a class="btn-maps" href="${esc(u.mapUrl)}" target="_blank" rel="noopener">${IC_PIN}Maps</a>` : '';
  const shareBtn = off ? `<button class="btn-share" data-share-k="${k}" title="Bagikan info offline">${IC_SHARE}Bagikan</button>` : '';
  const acts = off ? `<span class="btn-open disabled">${IC_LOCK}Buka Router</span>${mapsBtn}${shareBtn}` : `<a class="btn-open" href="${onuUrl(ip)}" target="_blank" rel="noopener" onclick="return openRouter(event,'${onuUrl(ip)}','${esc(ip)}')">${IC_GLOBE}Buka Router</a><button class="ping" data-ip="${esc(ip)}" data-k="${k}" ${pr && pr.busy ? 'disabled' : ''}>${IC_PING}<span class="pl">${pr && pr.busy ? '...' : 'Ping'}</span></button>${mapsBtn}`;
  const pingRes = off ? '' : `<div class="ping-res ${pr ? (pr.ok ? 'ok' : 'bad') : ''}">${pr && !pr.busy ? esc(pr.text) : ''}</div>`;
  const hasOnu = u.type === 'pppoe' && (u.rx != null || u.onuSn);
  const oltChip = u.onuOlt ? `<span class="olt-chip" title="Data redaman dari OLT: ${esc(u.onuOlt)}">OLT: ${esc(u.onuOlt)}</span>${(u.onuManual) ? `<button class="btn-link mini manual" data-link="${esc(u.onuSn || '')}" data-nm="${esc(u.onuName || u.name)}" title="Tautan manual — klik untuk ubah/lepas">🔗</button>` : ''}` : '';
  const rxLine = hasOnu ? `<div class="c-rx rx-hist" data-sn="${esc(u.onuSn || '')}" data-nm="${esc(u.label || u.name)}" title="Klik: riwayat redaman 7 hari"><span class="rx-lbl">Redaman ONU</span><b class="rxv ${rxClass(u.rx)}">${u.rx != null ? u.rx + ' dBm' : 'offline'}</b><span class="rxq ${rxClass(u.rx)}">${rxLabel(u.rx)}</span>${IC_CHART}${oltChip}</div>` : '';
  const causeLine = (off && u.cause) ? `<div class="c-cause cause-${u.cause.code}" title="${esc(u.cause.hint || '')}">⚠ ${esc(u.cause.text)}</div>` : '';
  const pills = off ? '' : `<div class="trf"><span class="pill dl ${u.dlRate > 100e3 ? 'live' : ''}"><i>↓</i><b class="v-dl">${fmtBytes(u.dl)}</b><small class="v-dlr">${fmtBps(u.dlRate)}</small></span><span class="pill ul ${u.ulRate > 100e3 ? 'live' : ''}"><i>↑</i><b class="v-ul">${fmtBytes(u.ul)}</b><small class="v-ulr">${fmtBps(u.ulRate)}</small></span></div>`;
  return `<div class="card ${off ? 'off' : ''} ${u.disabled ? 'dis' : ''} ${isStatic ? 'is-static' : ''}" data-k="${k}" data-nm="${esc(u.label || u.name)}">
    <div class="c-row"><span class="c-ava ${off ? 'off' : ''}">${avaOf(u.label || u.name)}</span><span class="sdot"></span>${ident}${typeBadge}<span class="badge">${u.disabled ? 'NONAKTIF' : off ? 'OFFLINE' : 'ONLINE'}</span>${u.isolir ? '<span class="badge iso">ISOLIR</span>' : ''}${edit}</div>
    <div class="c-info">${mid}${causeLine}${rxLine}${u.comment ? `<div class="cmt">📝 ${esc(u.comment)}</div>` : ''}${u.alamat ? `<div class="cmt note">🏠 ${esc(u.alamat)}</div>` : ''}${u.note ? `<div class="cmt note">🗒️ ${esc(u.note)}</div>` : ''}${pills}</div>
    <div class="c-actions">${acts}</div>${pingRes}
  </div>`;
}

function renderList() {
  const all = filtered(); const pages = Math.max(1, Math.ceil(all.length / PER_PAGE)); if (S.page > pages) S.page = pages;
  const items = all.slice((S.page - 1) * PER_PAGE, S.page * PER_PAGE); const list = $('#list');
  // kunci rebuild hanya pakai perubahan struktural (redaman diperbarui di tempat → tidak kedip)
  const keys = items.map((u) => u.uid + (u.online ? 1 : 0) + (u.ip || u.target || '') + (u.offlineSince || '') + (u.disabled ? 'd' : '') + (u.label || '') + (u.paket || '') + (rxBucket(u) || '') + (u.onuSn ? 'x' : '') + (u.cause ? u.cause.code : '') + (u.onuOlt || '') + (u.note || '') + (u.alamat || '') + (u.mapUrl || '') + (u.comment || '') + (u.lat || '') + (u.lng || '') + (u.isolir ? 'I' : '')).join('|');
  if (!items.length) { list.innerHTML = `<div class="empty">${S.q ? 'Tidak ada yang cocok.' : 'Tidak ada akun pada filter ini.'}</div>`; S.keys = ''; }
  else if (keys !== S.keys) { const first = S.keys === ''; list.innerHTML = items.map(cardHTML).join(''); if (first) [...list.children].forEach((c, i) => (c.style.animationDelay = (i * 22) + 'ms')); else [...list.children].forEach((c) => (c.style.animation = 'none')); S.keys = keys; }
  else {
    const map = new Map(items.map((u) => [u.uid, u]));
    list.querySelectorAll('.card').forEach((c) => {
      const u = map.get(c.dataset.k); if (!u) return;
      // redaman di tempat (online & offline) — tanpa membangun ulang kartu
      const rv = c.querySelector('.c-rx .rxv'); if (rv) { const nv = u.rx != null ? u.rx + ' dBm' : 'offline'; if (rv.textContent !== nv) rv.textContent = nv; const nc = 'rxv ' + rxClass(u.rx); if (rv.className !== nc) rv.className = nc; const rq = c.querySelector('.c-rx .rxq'); if (rq) { rq.textContent = rxLabel(u.rx); rq.className = 'rxq ' + rxClass(u.rx); } }
      const rb = c.querySelector('.rxbox'); if (rb && u.type === 'onu') { const nc = 'rxbox ' + rxClass(u.rx) + ' rx-hist'; if (rb.className !== nc) rb.className = nc; const bb = rb.querySelector('b'); if (bb) { const h = u.rx != null ? u.rx + ' <i>dBm</i>' : '— LOS'; if (bb.innerHTML !== h) bb.innerHTML = h; } const sp = rb.querySelector('span:last-child'); if (sp) sp.textContent = rxLabel(u.rx); }
      if (!u.online) return;
      const set = (s, v) => { const e = c.querySelector(s); if (e && e.textContent !== v) e.textContent = v; };
      set('.v-dl', fmtBytes(u.dl)); set('.v-ul', fmtBytes(u.ul)); set('.v-dlr', fmtBps(u.dlRate)); set('.v-ulr', fmtBps(u.ulRate));
      c.querySelector('.pill.dl')?.classList.toggle('live', u.dlRate > 100e3); c.querySelector('.pill.ul')?.classList.toggle('live', u.ulRate > 100e3);
      const up = c.querySelector('.up'); if (up) up.dataset.up = u.uptimeSec;
    });
  }
  renderPager(pages, all.length);
}
function renderPager(pages, total) {
  const p = S.page; const el = $('#pager');
  if (total <= PER_PAGE) { el.innerHTML = total ? `<div class="info">${total} akun</div>` : ''; return; }
  const nums = []; const lo = Math.max(1, p - 2), hi = Math.min(pages, p + 2);
  if (lo > 1) nums.push(1); if (lo > 2) nums.push('…'); for (let i = lo; i <= hi; i++) nums.push(i); if (hi < pages - 1) nums.push('…'); if (hi < pages) nums.push(pages);
  el.innerHTML = `<button data-p="${p - 1}" ${p <= 1 ? 'disabled' : ''}>‹</button>` + nums.map((n) => n === '…' ? '<span>…</span>' : `<button data-p="${n}" class="${n === p ? 'cur' : ''}">${n}</button>`).join('') + `<button class="nx" data-p="${p + 1}" ${p >= pages ? 'disabled' : ''}>Selanjutnya ›</button><div class="info">Hal ${p}/${pages} • ${(p - 1) * PER_PAGE + 1}-${Math.min(p * PER_PAGE, total)} dari ${total} akun</div>`;
}
$('#pager').addEventListener('click', (e) => { const b = e.target.closest('button[data-p]'); if (!b || b.disabled) return; S.page = +b.dataset.p; S.keys = ''; renderList(); window.scrollTo({ top: $('.counts').offsetTop - 70, behavior: 'smooth' }); });

/* jam + timer live */
setInterval(() => {
  const d = new Date(); const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']; const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  $('#clock').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + ' · ' + HARI[d.getDay()] + ', ' + d.getDate() + ' ' + BLN[d.getMonth()] + ' ' + d.getFullYear();
  if (!S.data) return; const el = (Date.now() - S.recvAt) / 1000; const n = nowSrv();
  document.querySelectorAll('.up[data-up]').forEach((e) => (e.textContent = fmtDur(+e.dataset.up + el)));
  document.querySelectorAll('.off-dur[data-off]').forEach((e) => (e.lastElementChild.textContent = fmtDur((n - +e.dataset.off) / 1000)));
}, 1000);

/* filter / cari / urut */
document.querySelector('.counts').addEventListener('click', (e) => { const b = e.target.closest('.cnt'); if (!b) return; document.querySelectorAll('.cnt').forEach((x) => x.classList.toggle('active', x === b)); S.filter = b.dataset.f; S.page = 1; S.keys = ''; if (S.data) renderList(); });
$('#typeFilter').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $('#typeFilter').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); S.type = b.dataset.t; S.page = 1; S.keys = ''; if (S.data) renderList(); });
$('#rxFilter').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $('#rxFilter').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); S.rx = b.dataset.rx; S.page = 1; S.keys = ''; if (S.data) renderList(); });
let qT; $('#q').addEventListener('input', (e) => { clearTimeout(qT); qT = setTimeout(() => { S.q = e.target.value.trim(); S.page = 1; S.keys = ''; if (S.data) renderList(); }, 200); });
$('#sort').value = S.sort;
$('#sort').addEventListener('change', (e) => { S.sort = e.target.value; localStorage.setItem('sort', S.sort); S.page = 1; S.keys = ''; if (S.data) renderList(); });

/* ping 10x -> panel widget (hasil ngelist menurun) */
const PingPanel = (() => {
  let win, head, list, foot, info, verd, cur, reveal = [];
  function build() {
    win = document.createElement('div'); win.className = 'pingpanel'; win.hidden = true;
    win.innerHTML = `<div class="pp-head"><span class="pp-ico">${IC_PING}</span><div class="pp-title"><b></b><small></small></div><button class="pp-x" data-a="close">✕</button></div>
      <div class="pp-info"></div>
      <div class="pp-verdict" hidden></div>
      <div class="pp-list"></div>
      <div class="pp-foot"><span class="pp-sum">—</span><button class="pp-copy" data-a="copy">${IC_COPY}Salin</button><button class="pp-share" data-a="share">⤴ Bagikan</button><button class="pp-again" data-a="again">↻</button></div>`;
    document.body.appendChild(win);
    head = win.querySelector('.pp-head'); list = win.querySelector('.pp-list'); foot = win.querySelector('.pp-sum'); info = win.querySelector('.pp-info'); verd = win.querySelector('.pp-verdict');
    win.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a === 'close') close(); else if (a === 'again') run(cur.uid, cur.ip, cur.name, cur.rx, cur.onuSn); else if (a === 'copy') copyResult(); else if (a === 'share') shareResult(); });
    drag(head, win);
  }
  function verdict(j) {
    const reps = j.replies || []; const oks = reps.filter((r) => !r.timeout).map((r) => r.ms || 0); const to = reps.filter((r) => r.timeout).length;
    const avg = oks.length ? oks.reduce((a, b) => a + b, 0) / oks.length : null;
    if (to > 6) return { t: 'TIMEOUT', s: 'Router putus / jaringan buruk (' + to + ' dari ' + reps.length + ' timeout)', c: 'bad' };
    if (to === 0 && avg != null && avg < 10) return { t: 'HASIL ROUTER BAIK', s: 'Semua balasan di bawah 10 ms (rata² ' + Math.round(avg) + ' ms)', c: 'good' };
    if (avg != null) return { t: 'SEDANG', s: (to ? to + ' timeout, ' : '') + 'rata² ' + Math.round(avg) + ' ms (di atas 10 ms)', c: 'warn' };
    return { t: 'TIMEOUT', s: 'Tidak ada balasan (RTO)', c: 'bad' };
  }
  function drag(handle, el) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = el.getBoundingClientRect(); const o = { l: r.left, t: r.top, x: e.clientX, y: e.clientY };
      handle.setPointerCapture(e.pointerId);
      const mv = (ev) => { el.style.left = Math.max(4, Math.min(innerWidth - 60, o.l + ev.clientX - o.x)) + 'px'; el.style.top = Math.max(4, o.t + ev.clientY - o.y) + 'px'; el.style.right = 'auto'; };
      const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); };
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
    });
  }
  function place() { if (innerWidth < 640) { win.style.left = '8px'; win.style.right = '8px'; win.style.top = '70px'; win.style.width = 'auto'; } else { win.style.right = '16px'; win.style.left = 'auto'; win.style.top = '70px'; win.style.width = '360px'; } }
  function open() { if (!win) build(); win.querySelector('.pp-title b').textContent = 'Ping • ' + cur.name; win.querySelector('.pp-title small').textContent = cur.ip; verd.hidden = true;
    const rxTxt = cur.rx != null ? `<b class="${rxClass(cur.rx)}">${cur.rx} dBm</b> <span class="${rxClass(cur.rx)}">${rxLabel(cur.rx)}</span>` : (cur.onuSn ? '<span style="opacity:.6">offline / belum ada bacaan</span>' : '<span style="opacity:.6">OLT belum terhubung</span>');
    info.innerHTML = `<div class="pp-i"><small>Akun</small><b>${esc(cur.name)}</b></div><div class="pp-i"><small>IP</small><b>${esc(cur.ip)}</b></div><div class="pp-i"><small>Redaman OLT</small><span>${rxTxt}</span></div>`;
    place(); win.hidden = false; win.classList.remove('pop'); void win.offsetWidth; win.classList.add('pop'); }
  function close() { reveal.forEach(clearTimeout); reveal = []; win.hidden = true; }
  function waiting(n) { reveal.forEach(clearTimeout); reveal = []; foot.textContent = 'Mengirim...'; list.innerHTML = `<div class="pp-wait"><span class="dotspin"></span>Mengirim ${n} paket ke ${esc(cur.ip)}...</div>`; }
  function render(j) {
    cur.j = j; reveal.forEach(clearTimeout); reveal = []; list.innerHTML = '';
    if (!j.ok) { list.innerHTML = `<div class="pp-row bad"><b>Gagal</b><span>${esc(j.error || 'tidak bisa ping')}</span></div>`; foot.textContent = '—'; return; }
    const reps = j.replies || []; let max = Math.max(10, ...reps.filter((r) => !r.timeout).map((r) => r.ms || 0));
    reps.forEach((r, i) => { reveal.push(setTimeout(() => {
      const row = document.createElement('div'); row.className = 'pp-row ' + (r.timeout ? 'bad' : 'ok');
      const w = r.timeout ? 0 : Math.min(100, Math.max(8, (r.ms / max) * 100));
      row.innerHTML = `<span class="pp-seq">#${r.seq}</span><span class="pp-dot"></span><span class="pp-bar"><i style="width:${w}%"></i></span><b>${r.timeout ? 'timeout' : r.ms + ' ms'}</b>`;
      list.appendChild(row); list.scrollTop = list.scrollHeight;
    }, i * 160)); });
    reveal.push(setTimeout(() => {
      foot.innerHTML = j.received > 0 ? `✔ rata² <b>${j.avg ?? '?'} ms</b> • ${j.received}/${j.sent} • loss ${j.loss}%` : `✖ RTO • 0/${j.sent} • loss 100%`;
      foot.className = 'pp-sum ' + (j.received > 0 ? 'ok' : 'bad');
      const v = verdict(j); cur.v = v; verd.hidden = false; verd.className = 'pp-verdict ' + v.c; verd.innerHTML = `<b>${v.t}</b><span>${esc(v.s)}</span>`;
    }, reps.length * 160 + 100));
  }
  async function run(uid, ip, name, rx, onuSn) {
    cur = { uid, ip, name, rx, onuSn }; open();
    const id = S.cur; const card = [...document.querySelectorAll('.card')].find((c) => c.dataset.k === uid);
    const pb = card?.querySelector('.ping'); if (pb) { pb.disabled = true; const sp = pb.querySelector('.pl'); if (sp) sp.textContent = '...'; }
    waiting(10); S.ping[uid] = { busy: true };
    let j; try { j = await api('/api/ping', { method: 'POST', body: { id, ip } }); } catch (x) { j = { ok: false, error: 'gagal menghubungi server' }; }
    if (pb) { pb.disabled = false; const sp = pb.querySelector('.pl'); if (sp) sp.textContent = 'Ping'; }
    S.ping[uid] = j.ok ? { ok: j.received > 0, text: j.received > 0 ? `✔ ${j.avg} ms • ${j.received}/${j.sent}` : `✖ RTO` } : { ok: false, text: j.error || 'gagal' };
    const pr = card?.querySelector('.ping-res'); if (pr) { pr.textContent = S.ping[uid].text; pr.className = 'ping-res ' + (S.ping[uid].ok ? 'ok' : 'bad'); }
    render(j);
  }
  function buildReport() {
    const j = cur && cur.j; if (!j || !j.ok) return null;
    const v = cur.v || verdict(j);
    let t = '📡 NMS FIBER TRANS NET\n';
    t += 'Akun PPPoE : ' + cur.name + '\n';
    t += 'IP : ' + cur.ip + '\n';
    if (cur.rx != null) t += 'Redaman OLT : ' + cur.rx + ' dBm (' + rxLabel(cur.rx) + ')\n';
    t += 'Status Router : ' + v.t + '\n';
    t += '\nHasil Ping (' + (j.sent || (j.replies || []).length) + 'x):\n';
    (j.replies || []).forEach((r) => { t += '#' + r.seq + ' : ' + (r.timeout ? 'timeout' : r.ms + ' ms') + '\n'; });
    t += 'Rata-rata : ' + (j.received > 0 ? (j.avg + ' ms') : '-') + ' | ' + j.received + '/' + j.sent + ' | loss ' + j.loss + '%';
    return t;
  }
  function copyResult() { const t = buildReport(); if (!t) { toast('Belum ada hasil ping'); return; } copyText(t); }
  function shareResult() {
    const t = buildReport(); if (!t) { toast('Belum ada hasil ping'); return; }
    const title = 'Hasil Ping ' + cur.name;
    try { if (window.AndroidApp && AndroidApp.share) { AndroidApp.share(t); return; } } catch (e) {}
    if (navigator.share) { navigator.share({ title, text: t }).catch(() => {}); return; }
    window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank');
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(() => toast('Hasil ping disalin ✓')).catch(() => fb());
    else fb();
    function fb() { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.left = '-9999px'; document.body.appendChild(ta); ta.focus(); ta.select(); try { document.execCommand('copy'); toast('Hasil ping disalin ✓'); } catch (e) { toast('Gagal menyalin'); } document.body.removeChild(ta); }
  }
  return { run };
})();
$('#list').addEventListener('click', (e) => { const b = e.target.closest('.ping'); if (!b) return; const u = (S.data?.state?.users || []).find((x) => x.uid === b.dataset.k); PingPanel.run(b.dataset.k, b.dataset.ip, (u && (u.label || u.name)) || b.closest('.card').dataset.nm || '', u ? u.rx : null, u ? u.onuSn : null); });
$('#list').addEventListener('click', (e) => { const b = e.target.closest('.btn-share'); if (!b) return; const u = (S.data?.state?.users || []).find((x) => x.uid === b.dataset.shareK); if (u) shareOffline(u); });
function shareOffline(u) {
  const nm = u.label ? (u.label + ' (' + u.name + ')') : u.name;
  const ip = u.ip || u.target || '-';
  const wkt = u.offlineSince ? fmtDate(u.offlineSince) : 'belum tercatat';
  const lama = u.offlineSince ? fmtDur((nowSrv() - u.offlineSince) / 1000) : '-';
  const rl = (u.rxLast != null) ? u.rxLast : (u.rx != null ? u.rx : null);
  const red = (rl != null) ? (rl + ' dBm (' + rxLabel(rl) + ')') : '- (tidak ada data)';
  const t = '\uD83D\uDCF6 *MONITOR NMS FIBER NET JUWANA*\n'
    + '*DETAIL GANGGUAN*\n\n'
    + '*NAMA ID PPPOE :* ' + nm + '\n'
    + '*IP PPPOE :* ' + ip + '\n'
    + '*WAKTU OFFLINE :* ' + wkt + '\n'
    + '*LAMA OFFLINE :* ' + lama + '\n'
    + '*REDAMAN TERAKHIR :* ' + red;
  const title = 'Detail Gangguan ' + (u.label || u.name);
  try { if (window.AndroidApp && AndroidApp.share) { AndroidApp.share(t); return; } } catch (e) {}
  if (navigator.share) { navigator.share({ title, text: t }).catch(() => {}); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(() => toast('Info offline disalin ✓ — tempel ke WhatsApp')).catch(() => {}); }
  window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank');
}


/* ---------- Edit nama tampilan & lokasi akun ---------- */
$('#list').addEventListener('click', (e) => { const b = e.target.closest('[data-edit-k]'); if (!b) return; editClient(b.dataset.editK); });
// Riwayat redaman 7 hari — panel melayang saat kartu/baris diklik (termasuk yg offline)
document.addEventListener('click', (e) => { const h = e.target.closest('.rx-hist'); if (!h) return; if (e.target.closest('[data-edit-k],.ping,.btn-open,.btn-maps,a,button')) return; const sn = h.dataset.sn; if (!sn) { toast('ONU belum tertaut ke akun ini (MAC belum cocok)'); return; } rxPop(sn, h.dataset.nm || ''); });

// Tautkan ONU (belum cocok) ke akun PPPoE secara manual
document.addEventListener('click', (e) => { const b = e.target.closest('.btn-link'); if (!b) return; e.preventDefault(); e.stopPropagation(); linkPicker(b.dataset.link, b.dataset.nm || ''); });
function linkPicker(sn, onuName) {
  let ov = document.getElementById('linkPop'); if (ov) ov.remove();
  const users = ((S.data && S.data.state && S.data.state.users) || []).filter((u) => u.type === 'pppoe');
  const curAcc = users.find((u) => u.onuSn && rxKeyJS(u.onuSn) === rxKeyJS(sn) && u.onuManual);
  ov = document.createElement('div'); ov.id = 'linkPop'; ov.className = 'rxpop-bd';
  ov.innerHTML = `<div class="rxpop" style="max-width:440px"><div class="rxpop-h"><div class="rxpop-ti"><b>Tautkan ONU ke akun PPPoE</b><small>ONU ${esc(onuName || sn)}</small></div><button class="rxpop-x">✕</button></div>
    <div class="rxpop-body">
      ${curAcc ? `<div class="lp-cur">Saat ini tertaut ke <b>${esc(curAcc.label || curAcc.name)}</b> <button class="btn red mini" id="lpUnlink">Lepas tautan</button></div>` : ''}
      <input id="lpSearch" class="lp-search" placeholder="Cari nama akun PPPoE...">
      <div class="lp-list" id="lpList"></div>
    </div></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  ov.querySelector('.rxpop-x').onclick = close;
  const listEl = ov.querySelector('#lpList');
  const draw = (q) => {
    q = (q || '').toLowerCase();
    const rows = users.filter((u) => !q || (u.name + ' ' + (u.label || '')).toLowerCase().includes(q)).slice(0, 60)
      .map((u) => `<button class="lp-item ${u.onuSn ? 'has' : ''}" data-name="${esc(u.name)}"><span><b>${esc(u.label || u.name)}</b>${u.label ? '<small>' + esc(u.name) + '</small>' : ''}</span><span class="lp-tag">${u.online ? '🟢' : '🔴'}${u.onuSn ? ' 🔗' : ''}</span></button>`).join('');
    listEl.innerHTML = rows || '<div class="rxpop-empty">Tidak ada akun cocok.</div>';
    listEl.querySelectorAll('.lp-item').forEach((it) => { it.onclick = async () => {
      const name = it.dataset.name;
      try { const j = await api('/api/olt/link', { method: 'POST', body: { id: S.cur, name, sn } }); if (j.ok) { toast('ONU ditautkan ke ' + name); close(); S.data = null; S.keys = ''; poll(); } else toast('Gagal: ' + (j.error || '')); } catch (e) { toast('Gagal menautkan'); }
    }; });
  };
  draw('');
  ov.querySelector('#lpSearch').oninput = (e) => draw(e.target.value);
  const un = ov.querySelector('#lpUnlink'); if (un) un.onclick = async () => { try { await api('/api/olt/link', { method: 'POST', body: { id: S.cur, name: curAcc.name, clear: true } }); toast('Tautan dilepas'); close(); S.data = null; S.keys = ''; poll(); } catch (e) {} };
}
function rxKeyJS(s) { return String(s || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase(); }

/* ---------- Panel melayang Riwayat Redaman (7 hari) ---------- */
const RX_RANGES = [{ k: '1h', label: '1 Jam', ms: 3600000 }, { k: '1d', label: '1 Hari', ms: 86400000 }, { k: '7d', label: '1 Minggu', ms: 7 * 86400000 }];
async function rxPop(sn, name) {
  let ov = document.getElementById('rxPop'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'rxPop'; ov.className = 'rxpop-bd';
  ov.innerHTML = `<div class="rxpop"><div class="rxpop-h"><div class="rxpop-ti"><b>Riwayat Redaman</b><small>${esc(name || sn)}</small></div><button class="rxpop-x" aria-label="Tutup">✕</button></div><div class="rxpop-body"><div class="rxpop-empty">Memuat…</div></div></div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); document.removeEventListener('keydown', onEsc); };
  const onEsc = (e) => { if (e.key === 'Escape') close(); };
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  ov.querySelector('.rxpop-x').onclick = close; document.addEventListener('keydown', onEsc);
  try {
    const j = await api('/api/olt/rxhistory?key=' + encodeURIComponent(sn));
    const body = ov.querySelector('.rxpop-body');
    if (!j.points || !j.points.length) { body.innerHTML = '<div class="rxpop-empty">Belum ada data riwayat.<br><small>Data redaman terekam otomatis tiap menit. Buka lagi setelah aplikasi berjalan beberapa saat.</small></div>'; return; }
    const all = j.points;
    body.innerHTML = `<div class="rxpop-range">${RX_RANGES.map((r, i) => `<button data-rng="${r.k}" class="${i === 2 ? 'active' : ''}">${r.label}</button>`).join('')}</div><div class="rxpop-stat"></div><div class="rxpop-cvwrap"><canvas class="rxpop-cv"></canvas></div><div class="rxpop-leg"><span><i class="lg lg-g"></i>Baik</span><span><i class="lg lg-w"></i>Waspada</span><span><i class="lg lg-b"></i>Buruk</span><span><i class="lg lg-o"></i>Offline/LOS</span><small class="rxpop-count"></small></div>`;
    const show = (rng) => {
      const r = RX_RANGES.find((x) => x.k === rng) || RX_RANGES[2];
      const t0 = Date.now() - r.ms; const pts = all.filter((p) => p[0] >= t0);
      const vals = pts.filter((p) => p[1] != null).map((p) => p[1]);
      const stat = vals.length ? { min: Math.min(...vals), max: Math.max(...vals), avg: +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2), last: vals[vals.length - 1] } : null;
      body.querySelector('.rxpop-stat').innerHTML = rxStatChips(stat);
      body.querySelector('.rxpop-count').textContent = pts.length + ' titik · ' + r.label;
      body.querySelectorAll('.rxpop-range button').forEach((b) => b.classList.toggle('active', b.dataset.rng === rng));
      requestAnimationFrame(() => drawRx(body.querySelector('canvas'), pts, r.ms));
    };
    body.querySelector('.rxpop-range').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.rng); });
    show('7d');
  } catch (e) { ov.querySelector('.rxpop-body').innerHTML = '<div class="rxpop-empty">Gagal memuat riwayat.</div>'; }
}
function rxStatChips(s) { if (!s) return '<span class="chip" style="opacity:.6">Tak ada bacaan pada rentang ini</span>'; const c = (v) => v == null ? '' : (v >= -25 ? 'rx-good' : (v >= -27 ? 'rx-warn' : 'rx-bad')); return `<span class="chip">Terakhir <b class="${c(s.last)}">${s.last} dBm</b></span><span class="chip">Min <b class="${c(s.min)}">${s.min}</b></span><span class="chip">Max <b class="${c(s.max)}">${s.max}</b></span><span class="chip">Rata² <b class="${c(s.avg)}">${s.avg}</b></span>`; }
function drawRx(cv, pts, spanMs) {
  spanMs = spanMs || 7 * 86400000;
  const dpr = window.devicePixelRatio || 1; const W = cv.clientWidth || 600, H = 220;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
  const padL = 40, padR = 12, padT = 12, padB = 24, iw = W - padL - padR, ih = H - padT - padB;
  const now = Date.now(), t0 = now - spanMs;
  const vals = pts.filter((p) => p[1] != null).map((p) => p[1]);
  let ymin = vals.length ? Math.min(...vals) : -28, ymax = vals.length ? Math.max(...vals) : -8;
  ymin = Math.floor(ymin - 1); ymax = Math.ceil(ymax + 1); if (ymax - ymin < 6) ymin = ymax - 6;
  const X = (t) => padL + (t - t0) / (now - t0) * iw, Y = (v) => padT + (ymax - v) / (ymax - ymin) * ih;
  const p2 = (n) => (n < 10 ? '0' : '') + n;
  const fmtAxis = (t) => { const d = new Date(t); return spanMs <= 86400000 ? p2(d.getHours()) + ':' + p2(d.getMinutes()) : d.getDate() + '/' + (d.getMonth() + 1); };
  g.font = '10px system-ui';
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let v = Math.ceil(ymin / 5) * 5; v <= ymax; v += 5) { const y = Y(v); g.strokeStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke(); g.fillStyle = 'rgba(255,255,255,.45)'; g.fillText(v, padL - 6, y); }
  g.textAlign = 'center'; g.textBaseline = 'top';
  const ticks = 6; for (let i = 0; i <= ticks; i++) { const t = t0 + (spanMs * i / ticks), x = X(t); g.strokeStyle = 'rgba(255,255,255,.05)'; g.beginPath(); g.moveTo(x, padT); g.lineTo(x, H - padB); g.stroke(); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillText(fmtAxis(t), x, H - padB + 5); }
  const col = (v) => v >= -25 ? '#46f0b0' : (v >= -27 ? '#ffce54' : '#ff7584');
  g.lineWidth = 1.8; g.lineJoin = 'round'; let prev = null;
  for (const [t, v] of pts) { const x = X(t); if (v == null) { g.fillStyle = 'rgba(255,117,132,.85)'; g.fillRect(x - 1, H - padB - 3, 2, 3); prev = null; continue; } const y = Y(v); if (prev) { g.strokeStyle = col(v); g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(x, y); g.stroke(); } prev = { x, y }; }
  for (const [t, v] of pts) { if (v == null) continue; const x = X(t), y = Y(v); g.fillStyle = col(v); g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
  if (!pts.length) { g.fillStyle = 'rgba(255,255,255,.4)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Belum ada data pada rentang ini', W / 2, H / 2); }
}
function editClient(uid) {
  const u = (S.data && S.data.state && S.data.state.users || []).find((x) => x.uid === uid); if (!u) return;
  $('#modal').hidden = false; $('#modal').classList.remove('settings-modal'); $('#mTitle').textContent = 'Edit akun: ' + u.name;
  const coord = (u.lat != null && u.lng != null) ? (u.lat + ', ' + u.lng) : (u.mapUrl || ''); const syncOn = u.type === 'pppoe' && (!cfgCache || cfgCache.cmtSync !== false);
  const curProf = u.profile || '';
  const paketBlock = u.type !== 'pppoe' ? '' : `<label>Paket (profil PPPoE)</label>
    <select name="paket" id="pkSel"><option value="${esc(curProf)}" selected>${esc(curProf || '(belum ada)')}</option></select>
    <p class="hint" id="pkHint">Memuat daftar profil dari MikroTik...</p>`;
  $('#mBody').innerHTML = `<form class="frm" id="cf">
    <label>Nama tampilan (muncul di atas nama PPPoE)</label>
    <input name="label" value="${esc(u.label || '')}" placeholder="mis. Pak Budi / Toko Sembako" maxlength="40">
    ${paketBlock}
    <label>Titik koordinat rumah (Google Maps)</label>
    <input name="coord" value="${esc(coord)}" placeholder="-6.123456, 106.789012 atau link Google Maps" autocomplete="off">
    <p class="hint">Buka Google Maps → tekan lama titik rumah → koordinat muncul → salin → tempel di sini. Link <b>Bagikan</b> dari Google Maps juga bisa.</p>
    <label>Alamat</label>
    <input name="alamat" value="${esc(u.alamat || '')}" placeholder="mis. Jl. Melati 5 RT 02 RW 03" maxlength="160" autocomplete="off">
    <label>Catatan (biar tidak lupa)</label>
    <textarea name="note" rows="3" maxlength="300" placeholder="mis. patokan rumah cat hijau, no HP 08xx, jatuh tempo tgl 5, dll">${esc(u.note || '')}</textarea>
    <p class="hint">${syncOn ? '🔄 Titik lokasi (Maps), alamat & catatan disimpan ke <b>komentar PPPoE</b> di MikroTik, jadi tidak hilang walau aplikasi diinstal ulang. Jangan tulis password di sini.' : 'Catatan pribadi untuk akun ini — muncul di kartu pelanggan.'}</p>
    <div class="row"><button class="btn pri" type="submit">💾 Simpan</button><button class="btn" type="button" id="cCancel">Batal</button>${(u.label || coord || u.note || u.alamat) ? '<button class="btn red" type="button" id="cClear">Hapus lokasi/nama/catatan</button>' : ''}</div>
  </form>`;
  const base = { note: u.note || '', alamat: u.alamat || '', mapUrl: u.mapUrl || '', lat: u.lat ?? null, lng: u.lng ?? null };
  const f = $('#cf'); $('#cCancel').onclick = () => ($('#modal').hidden = true);
  if (u.type === 'pppoe') api('/api/profiles?id=' + encodeURIComponent(S.cur)).then((j) => {
    const sel = $('#pkSel'); const hint = $('#pkHint'); if (!sel) return;
    if (j.ok && j.profiles && j.profiles.length) {
      const opts = j.profiles.slice(); if (!opts.includes(curProf) && curProf) opts.unshift(curProf);
      sel.innerHTML = opts.map((pp) => `<option value="${esc(pp)}" ${pp === curProf ? 'selected' : ''}>${esc(pp)}</option>`).join('');
      hint.innerHTML = 'Pilih paket → disimpan akan <b>mengubah profil pelanggan di MikroTik</b>. (User API harus ber-izin <b>write</b>. Perubahan kecepatan berlaku saat pelanggan reconnect.)';
    } else { sel.outerHTML = `<input name="paket" value="${esc(curProf)}" placeholder="mis. 20M">`; hint.textContent = j.error ? ('Tidak bisa ambil profil: ' + j.error) : 'Daftar profil kosong — ketik manual.'; }
  }).catch(() => {});
  if ($('#cClear')) $('#cClear').onclick = async () => { if (!confirm('Hapus nama tampilan, lokasi, alamat, dan catatan akun ini?' + (syncOn ? ' Di komentar MikroTik juga ikut terhapus.' : ''))) return; const j = await api('/api/client/meta', { method: 'POST', body: { id: S.cur, name: u.name, type: u.type, base, label: '', note: '', alamat: '', lat: '', lng: '' } }); if (!j.ok) return toast(j.error || 'Gagal'); toast('Dihapus'); $('#modal').hidden = true; S.keys = ''; poll(); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(f)); let lat = '', lng = '', mapUrl = '';
    const m = String(fd.coord || '').match(/^\s*\(?\s*(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)\s*\)?\s*$/);
    if (/^\s*https?:\/\/\S*(google\.|goo\.gl)/i.test(fd.coord)) mapUrl = fd.coord.trim(); else if (m) { lat = m[1]; lng = m[2]; } else if (String(fd.coord).trim()) return toast('Format koordinat salah. Contoh: -6.12, 106.78');
    const j = await api('/api/client/meta', { method: 'POST', body: { id: S.cur, name: u.name, type: u.type, base, label: fd.label, note: fd.note, alamat: fd.alamat, mapUrl, lat, lng } });
    if (!j.ok) return toast(j.error || 'Gagal');
    const newProf = (fd.paket || '').trim();
    if (u.type === 'pppoe' && newProf && newProf !== curProf) {
      const jp = await api('/api/client/profile', { method: 'POST', body: { id: S.cur, name: u.name, profile: newProf } });
      if (!jp.ok) { toast('Paket GAGAL diubah: ' + (jp.error || '')); $('#modal').hidden = true; S.keys = ''; poll(); return; }
      toast('Paket diubah ke ' + newProf + ' ✓');
    } else toast(j.warn || (j.syn ? 'Tersimpan di NMS & komentar MikroTik ✓' : 'Tersimpan ✓'));
    $('#modal').hidden = true; S.keys = ''; poll();
  };
}

/* ---------- Pengaturan ---------- */
let cfgCache = null;
async function openSettings(goto) {
  $('#modal').hidden = false; $('#modal').classList.add('settings-modal'); $('#mTitle').textContent = 'Pengaturan'; $('#mBody').innerHTML = 'Memuat...';
  cfgCache = await api('/api/config'); S.role = cfgCache.role || S.role; document.body.classList.toggle('viewer', S.role === 'viewer');
  if (goto === 'router-new') return editRouter(null);
  showMain();
  if (goto) { const t = document.querySelector(`.set-tab[data-pane=${goto}]`); if (t) t.click(); }
}
window.openSettings = openSettings;

/* ---------- Zero Trust Tunneling (Remote Router luar jaringan) — khusus admin ---------- */
async function openZt() {
  $('#modal').hidden = false; $('#modal').classList.add('settings-modal'); $('#mBody').classList.remove('detail');
  $('#mTitle').textContent = '🛡️ Zero Trust Tunneling';
  $('#mBody').innerHTML = '<p class="hint" style="padding:8px">Memuat…</p>';
  try { cfgCache = await api('/api/config'); } catch (e) { $('#mBody').innerHTML = '<p class="hint">Gagal memuat.</p>'; return; }
  S.role = cfgCache.role || S.role;
  if (S.role !== 'admin') { $('#mBody').innerHTML = '<p class="hint">Hanya admin yang bisa membuka menu ini.</p>'; return; }
  $('#mBody').innerHTML = `<div class="sect" style="border-color:#ffb703;background:rgba(255,183,3,.09)"><h4 style="color:#ffb703">⚠️ PERINGATAN — Khusus NOC</h4>
      <p class="hint">Menu ini hanya untuk <b>NOC yang paham CGNAT dan Tunneling</b>. Anda harus paham <b>coding</b> dan <b>integrasi API Key Cloudflare</b>.</p>
      <p class="hint">• Salah setting bisa membuka akses router <b>semua pelanggan</b> ke internet.<br>• Ganti password bawaan ADMIN & Teknisi sebelum mengaktifkan.<br>• Jangan bagikan <b>API Key / Token Tunnel</b> Cloudflare ke siapa pun.<br>• Kalau belum paham, biarkan <b>OFF</b>. Remote lokal tetap jalan.</p></div>
    <div class="sect"><h4>🌍 Remote Router luar jaringan</h4><div id="rmBox"></div></div>`;
  renderRemote();
}
window.openZt = openZt;

/* ---------- Widget Setting (Ping Internet, Uptime, Bandwidth, Notif) ---------- */
async function openWidgetSetting() {
  $('#modal').hidden = false; $('#modal').classList.add('settings-modal'); $('#mBody').classList.remove('detail');
  $('#mTitle').textContent = '🧩 Widget Setting';
  $('#mBody').innerHTML = '<p class="hint" style="padding:8px">Memuat…</p>';
  if (!cfgCache) { try { cfgCache = await api('/api/config'); } catch (e) { cfgCache = {}; } }
  S.role = cfgCache.role || S.role;
  $('#mBody').innerHTML = `<div class="sect"><h4>🌐 Server Ping (widget "Ping Internet")</h4><div id="psBox"></div></div>
    <div class="sect"><h4>📈 Uptime — Ping 24/7 (maks 10 IP/domain)</h4><div id="upBox"></div></div>
    <div class="sect"><h4>📊 Monitor Bandwidth (maks 5 interface)</h4><div id="bwBox"></div></div>
    <p class="hint">Notifikasi sekarang ada di <b>⚙ Pengaturan → 🔔 Pemberitahuan</b>.</p>`;
  renderPingServers(); renderUptimeCfg(); renderBwCfg();
}
window.openWidgetSetting = openWidgetSetting;

/* ---------- Menu Aplikasi & Lisensi (dari sidebar) ---------- */
function lockHtml(fitur) {
  return `<div class="sect lock-sect"><div class="lock-ic">🔒</div><h4>${esc(fitur)} — terkunci</h4><p class="hint">Fitur ini hanya untuk pengguna <b>lisensi berbayar</b>. Versi Free tidak bisa membukanya.</p><button class="btn pri" type="button" onclick="openAbout()">Lihat paket lisensi</button></div>`;
}
async function openAbout() {
  $('#modal').hidden = false; $('#modal').classList.add('settings-modal'); $('#mBody').classList.remove('detail');
  $('#mTitle').textContent = 'ℹ️ Aplikasi & Lisensi';
  $('#mBody').innerHTML = '<p class="hint" style="padding:8px">Memuat…</p>';
  if (!cfgCache) { try { cfgCache = await api('/api/config'); } catch (e) { cfgCache = {}; } }
  S.role = cfgCache.role || S.role;
  $('#mBody').innerHTML = `<div class="sect"><div id="aboutBox"><p class="hint">Memuat…</p></div></div>`;
  renderAbout();
}
window.openAbout = openAbout;

/* ---------- Monitor Redaman SFP (MikroTik/CRS tersendiri) ---------- */
async function openSfp() {
  $('#modal').hidden = false; $('#modal').classList.add('settings-modal'); $('#mBody').classList.remove('detail');
  $('#mTitle').textContent = '🔌 Monitor Redaman SFP';
  $('#mBody').innerHTML = '<p class="hint" style="padding:8px">Memuat…</p>';
  if (!cfgCache) { try { cfgCache = await api('/api/config'); } catch (e) { cfgCache = {}; } }
  const paid = (cfgCache.licTier || 0) > 0;
  if (!paid) { $('#mBody').innerHTML = lockHtml('Monitor SFP'); return; }
  $('#mBody').innerHTML = `<div class="sect"><h4>🔌 MikroTik/CRS sumber SFP (bisa banyak — maks 10)</h4><div id="sfpRouters"><p class="hint">Memuat…</p></div></div>
    <div class="sect"><h4>📉 Hasil Redaman SFP (per MikroTik)</h4><div id="sfpList"><p class="hint">Tambah MikroTik lalu tekan Muat.</p></div></div>`;
  renderSfpRouters();
}
window.openSfp = openSfp;
async function renderSfpRouters() {
  const box = $('#sfpRouters'); if (!box) return;
  let c = {}; try { c = await api('/api/sfp/config'); } catch (e) { box.innerHTML = '<p class="hint">Gagal memuat.</p>'; return; }
  const rs = c.routers || [];
  box.innerHTML = `${rs.map((r) => `<div class="ritem"><div class="grow"><b>${esc(r.name)}</b><small>${esc(r.host + ':' + r.port)} · ${esc(r.user || '-')}</small></div><button class="btn sm" data-sfpedit="${r.id}">Ubah</button><button class="btn sm danger" data-sfpdel="${r.id}">✕</button></div>`).join('') || '<p class="hint">Belum ada MikroTik SFP.</p>'}
    <div class="row"><button class="btn pri" id="sfpAdd" type="button" style="flex:1" ${rs.length >= 10 ? 'disabled' : ''}>＋ Tambah MikroTik SFP</button><button class="btn" id="sfpLoadAll" type="button" style="flex:1">🔄 Muat Semua</button></div>
    <div id="sfpForm"></div>
    <p class="hint">MikroTik ini KHUSUS monitor SFP — tidak masuk dashboard. Hasil tiap MikroTik tampil ke bawah sesuai urutan. Data dari <code>/interface/ethernet/monitor</code>.</p>`;
  box.querySelectorAll('[data-sfpedit]').forEach((b) => b.onclick = () => sfpForm(rs.find((x) => x.id === b.dataset.sfpedit)));
  box.querySelectorAll('[data-sfpdel]').forEach((b) => b.onclick = async () => { if (!confirm('Hapus MikroTik SFP ini?')) return; await api('/api/sfp/config', { method: 'POST', body: { remove: b.dataset.sfpdel } }); renderSfpRouters(); });
  $('#sfpAdd').onclick = () => sfpForm(null);
  $('#sfpLoadAll').onclick = loadSfp;
  loadSfp();
}
function sfpForm(r) {
  const box = $('#sfpForm'); if (!box) return; r = r || {};
  box.innerHTML = `<div class="frm" style="margin-top:8px;border-top:1px solid var(--line);padding-top:10px">
    <label>Nama</label><input id="sfName" value="${esc(r.name || '')}" placeholder="CRS Backbone" autocomplete="off">
    <div class="two"><div><label>IP MikroTik</label><input id="sfHost" value="${esc(r.host || '')}" placeholder="192.168.1.1"></div><div><label>Port</label><input id="sfPort" type="number" value="${r.port || 8728}"></div></div>
    <div class="two"><div><label>User</label><input id="sfUser" value="${esc(r.user || '')}" autocomplete="off"></div><div><label>Password ${r.hasPass ? '(terisi)' : ''}</label><input id="sfPass" type="password" autocomplete="new-password" placeholder="${r.hasPass ? 'kosongkan jika tetap' : ''}"></div></div>
    <div class="row"><button class="btn pri" id="sfSave" type="button" style="flex:1">💾 Simpan</button><button class="btn" id="sfCancel" type="button">Batal</button></div>
    <div id="sfMsg" class="cpp-msg"></div></div>`;
  $('#sfCancel').onclick = () => { box.innerHTML = ''; };
  $('#sfSave').onclick = async () => { const m = $('#sfMsg'); m.className = 'cpp-msg'; m.textContent = 'Menyimpan…'; try { await api('/api/sfp/config', { method: 'POST', body: { id: r.id, name: $('#sfName').value, host: $('#sfHost').value.trim(), port: +$('#sfPort').value, user: $('#sfUser').value, password: $('#sfPass').value } }); toast('MikroTik SFP disimpan ✓'); renderSfpRouters(); } catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; } };
}
async function loadSfp() {
  const el = $('#sfpList'); if (!el) return; el.innerHTML = '<p class="hint">Memuat data SFP…</p>';
  try { const j = await api('/api/sfp'); renderSfpGroups(j); } catch (e) { el.innerHTML = '<p class="hint">Gagal: ' + esc(e.message) + '</p>'; }
}
function sfpClass(rx) { if (rx == null) return 'los'; if (rx >= -8) return 'warn'; if (rx >= -25) return 'good'; return 'bad'; }
function sfpLbl(rx) { if (rx == null) return 'LOS'; if (rx >= -8) return 'Kuat'; if (rx >= -25) return 'Baik'; return 'Lemah'; }
function sfpRowHtml(s) {
  const rx = s.rxPower, cls = sfpClass(rx);
  return `<div class="sfp-row ${s.status === 'link-ok' ? 'up' : 'down'}">
    <div class="sfp-nm"><b>${esc(s.name)}</b><small>${esc([s.vendor, s.part].filter(Boolean).join(' '))}${s.wavelength ? ' · ' + esc(s.wavelength) + 'nm' : ''}</small></div>
    <div class="sfp-rx ${cls}"><span>RX ${sfpLbl(rx)}</span><b>${rx == null ? '— LOS' : rx + ' dBm'}</b></div>
    <div class="sfp-tx"><span>TX</span><b>${s.txPower == null ? '—' : s.txPower + ' dBm'}</b></div>
    <div class="sfp-xtra">${s.temp != null ? '🌡 ' + s.temp + '°C' : ''} ${s.voltage != null ? '⚡ ' + s.voltage + 'V' : ''} ${s.bias != null ? '⇄ ' + s.bias + 'mA' : ''}</div>
  </div>`;
}
function renderSfpGroups(j) {
  const el = $('#sfpList'); if (!el) return;
  const groups = (j && j.groups) || [];
  if (!groups.length) { el.innerHTML = '<p class="hint">Belum ada MikroTik SFP.</p>'; return; }
  el.innerHTML = groups.map((g) => {
    const rows = g.sfp || [];
    const body = g.ok === false ? `<p class="hint">⚠ Gagal konek: ${esc(g.error || '')}</p>` : (rows.length ? `<div class="sfp-mon">${rows.map(sfpRowHtml).join('')}</div>` : '<p class="hint">Tidak ada port SFP terbaca di MikroTik ini.</p>');
    return `<div class="sfp-grp"><div class="sfp-grp-h"><b>${g.demo ? '📎 ' : '🔌 '}${esc(g.name)}</b><small>${esc(g.host || '')}${rows.length ? ' · ' + rows.length + ' SFP' : ''}</small></div>${body}</div>`;
  }).join('');
}

/* ---------- Script Generator ---------- */
async function openScriptGen() {
  $('#modal').hidden = false; $('#modal').classList.add('settings-modal'); $('#mBody').classList.remove('detail'); $('#mTitle').textContent = '🧰 Script Generator'; $('#mBody').innerHTML = '<p class="hint" style="padding:8px">Memuat…</p>';
  let d; try { d = await api('/api/scriptgen'); } catch (e) { $('#mBody').innerHTML = '<p class="hint">Gagal memuat.</p>'; return; }
  const all = [...d.tools.filter((t) => t.free), { id: 'redaman', free: true, icon: '🔦', name: 'Hitung Redaman Splitter', desc: 'Hitung daya tiap ODP dengan splitter rasio dan PLC, sampai ke ONU pelanggan.' }, ...d.tools.filter((t) => !t.free)];
  const home = () => { $('#mTitle').textContent = '🧰 Script Generator';
    $('#mBody').innerHTML = `<p class="hint">Isi datanya, script MikroTik langsung jadi. ${d.paid ? '' : '3 alat pertama <b>gratis</b>, sisanya untuk pengguna lisensi.'}</p><div class="sg-list">${all.map((t) => `<button type="button" class="sg-it ${t.free || d.paid ? '' : 'lock'}" data-sg="${t.id}"><span>${t.icon}</span><div><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></div><em>${d.paid ? '›' : t.free ? 'GRATIS' : '🔒'}</em></button>`).join('')}</div>`;
    $('#mBody').querySelectorAll('[data-sg]').forEach((b) => b.onclick = () => { const t = all.find((x) => x.id === b.dataset.sg); if (!t.free && !d.paid) { $('#mBody').innerHTML = back + lockHtml(t.name); bindBack(); return; } $('#mTitle').textContent = t.icon + ' ' + t.name; t.id === 'redaman' ? redaman() : form(t); const m = document.querySelector('.sheet-body'); if (m) m.scrollTop = 0; }); };
  const back = '<button type="button" class="btn sm" id="sgBack" style="margin-bottom:12px">‹ Semua alat</button>'; const bindBack = () => { $('#sgBack').onclick = home; };
  const form = (t) => {
    $('#mBody').innerHTML = back + `<div class="sect"><p class="hint">${esc(t.desc)}</p><div class="sg-f">${t.fields.map((f) => `<label class="${f.half ? 'half' : ''}" data-f="${f.k}">${esc(f.l)}${f.type === 'select' ? `<select id="sg_${f.k}">${f.opts.map((o) => `<option value="${esc(o[0])}" ${o[0] === f.def ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>` : f.type === 'area' ? `<textarea id="sg_${f.k}" rows="5" spellcheck="false">${esc(f.def || '')}</textarea>` : `<input id="sg_${f.k}" type="${f.type === 'number' ? 'number' : 'text'}" value="${esc(f.def || '')}" placeholder="${esc(f.ph || '')}" autocomplete="off" autocapitalize="off" spellcheck="false">`}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`).join('')}</div>
      <button class="btn pri" type="button" id="sgGo" style="width:100%;margin-top:14px">⚙ Buat Script</button><div id="sgMsg" class="cpp-msg"></div>
      <div id="sgOut" hidden><textarea id="sgTxt" readonly rows="16" spellcheck="false"></textarea><div class="row"><button class="btn pri" type="button" id="sgCopy" style="flex:1">📋 Salin Script</button><button class="btn" type="button" id="sgDl" style="flex:1">⬇ File .rsc</button></div><p class="hint">Winbox → <b>New Terminal</b> → klik kanan → Paste. Baris bertanda <b># !</b> wajib dibaca dulu.</p></div></div>`; bindBack();
    const val = (k) => { const e = $('#sg_' + k); return e ? e.value : ''; };
    const vis = () => t.fields.forEach((f) => { let on = !f.show || f.show.slice(1).includes(val(f.show[0])); if (f.pcc && val('mode') !== 'pcc') on = false; document.querySelector(`.sg-f [data-f="${f.k}"]`).hidden = !on; });
    vis(); const stale = () => { vis(); $('#sgOut').hidden = true; $('#sgMsg').textContent = ''; }; $('#mBody').querySelectorAll('.sg-f input,.sg-f select,.sg-f textarea').forEach((e) => { e.oninput = stale; });
    $('#sgGo').onclick = async () => { const p = {}; t.fields.forEach((f) => { p[f.k] = val(f.k); }); const m = $('#sgMsg'); m.className = 'cpp-msg'; m.textContent = 'Membuat…'; let j; try { j = await api('/api/scriptgen', { method: 'POST', body: { id: t.id, p } }); } catch (e) { j = { error: e.message }; }
      if (!j.ok) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + (j.error || 'Gagal'); $('#sgOut').hidden = true; return; } m.textContent = ''; $('#sgTxt').value = j.script; $('#sgOut').hidden = false; $('#sgOut').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    $('#sgCopy').onclick = async () => { let ok = false; try { await navigator.clipboard.writeText($('#sgTxt').value); ok = true; } catch (e) { $('#sgTxt').select(); try { ok = document.execCommand('copy'); } catch (x) {} } toast(ok ? 'Script disalin ✓' : 'Tekan lama teksnya, lalu Salin'); };
    $('#sgDl').onclick = () => saveText('nms-' + t.id + '.rsc', 'text/plain', $('#sgTxt').value.replace(/\n/g, '\r\n'));
  };
  // rasio (FBT): rugi = -10·log10(porsi) + rugi alat. PLC: nilai tipikal.
  const PLC = { 0: ['Tanpa splitter', 0], 2: ['1:2', 3.6], 4: ['1:4', 7.2], 8: ['1:8', 10.5], 16: ['1:16', 13.7], 32: ['1:32', 17], 64: ['1:64', 20.5] };
  const redaman = () => {
    let odp = [{ km: 1, r: 10, plc: 8 }, { km: 0.5, r: 20, plc: 8 }, { km: 0.5, r: 0, plc: 8 }];
    const F = [['tx', 'Daya keluar OLT (dBm)', 3], ['fo', 'Rugi kabel per km (dB)', 0.35], ['ex', 'Rugi tambahan splitter rasio (dB)', 0.3], ['sp', 'Rugi sambungan tiap ODP (dB)', 0.2], ['cn', 'Rugi konektor di pelanggan (dB)', 0.6], ['dr', 'Panjang drop core (meter)', 100]];
    $('#mBody').innerHTML = back + `<div class="sect"><p class="hint">Jalur utama berurutan dari OLT ke ODP terakhir. Tiap ODP mengambil sebagian kecil daya lewat splitter rasio, sisanya diteruskan.</p><div class="sg-f">${F.map((f) => `<label class="half">${f[1]}<input type="number" step="any" id="rd_${f[0]}" value="${f[2]}" inputmode="decimal"></label>`).join('')}</div>
      <div id="rdList"></div><button class="btn" type="button" id="rdAdd" style="width:100%;margin-top:10px">＋ Tambah ODP</button></div><div class="sect"><h4>📋 Hasil</h4><div id="rdOut"></div><p class="hint">Baik: −8 sampai −25 dBm. Waspada: sampai −27. Hasil ini perkiraan; ukur tetap pakai OPM. Panjang gelombang 1310 nm memakai 0,35 dB/km, 1490/1550 nm sekitar 0,25.</p></div>`; bindBack();
    const calc = () => { const v = {}; F.forEach((f) => { v[f[0]] = parseFloat(String($('#rd_' + f[0]).value).replace(',', '.')) || 0; }); let p = v.tx; const f1 = (x) => x.toFixed(2);
      $('#rdOut').innerHTML = odp.map((o, i) => { p -= o.km * v.fo + v.sp; const masuk = p, akhir = !o.r; const drop = akhir ? 0 : -10 * Math.log10(o.r / 100) + v.ex, terus = akhir ? null : 10 * -Math.log10(1 - o.r / 100) + v.ex; const rx = masuk - drop - PLC[o.plc][1] - v.cn - v.dr / 1000 * v.fo; if (!akhir) p -= terus; const s = rx > -8 ? ['TERLALU KUAT', '#ffb703', 'Bisa merusak ONU, tambah attenuator'] : rx >= -25 ? ['BAIK', '#2fd36b', ''] : rx >= -27 ? ['WASPADA', '#ffb703', ''] : ['BURUK', '#ff5b5b', 'ONU berisiko LOS'];
        return `<div class="rd-r" style="border-left-color:${s[1]}"><div><b>ODP ${i + 1}</b><small>Masuk ${f1(masuk)} dBm · ${akhir ? 'ODP terakhir (tanpa rasio)' : `rasio ${o.r}/${100 - o.r}: ambil −${f1(drop)}, terus −${f1(terus)}`} · PLC ${PLC[o.plc][0]}</small>${s[2] ? `<small>${s[2]}</small>` : ''}</div><div class="rd-v"><b>${f1(rx)} dBm</b><em style="color:${s[1]}">${s[0]}</em></div></div>${akhir && i < odp.length - 1 ? '<p class="cpp-msg warn">ODP di bawah ini tidak dihitung: ODP di atasnya memakai semua daya. Pilih rasio dulu.</p>' : ''}`; }).slice(0, (() => { const k = odp.findIndex((o) => !o.r); return k < 0 ? odp.length : k + 1; })()).join('') + (odp[odp.length - 1].r ? `<p class="hint">Sisa daya setelah ODP terakhir: <b>${f1(p)} dBm</b>, masih bisa diteruskan.</p>` : ''); };
    const draw = () => { $('#rdList').innerHTML = odp.map((o, i) => `<div class="rd-o"><b>ODP ${i + 1}</b>${odp.length > 1 ? `<button type="button" class="btn sm" data-x="${i}" aria-label="Hapus ODP ${i + 1}">✕</button>` : ''}<label>Jarak dari ${i ? 'ODP ' + i : 'OLT'} (km)<input type="number" step="any" min="0" value="${o.km}" data-i="${i}" data-k="km" inputmode="decimal"></label><label>Splitter rasio<select data-i="${i}" data-k="r"><option value="0">Terakhir (tanpa rasio)</option>${[1, 2, 3, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((r) => `<option value="${r}" ${r === o.r ? 'selected' : ''}>${r}/${100 - r}</option>`).join('')}</select></label><label>Splitter PLC di ODP<select data-i="${i}" data-k="plc">${Object.keys(PLC).map((k) => `<option value="${k}" ${+k === o.plc ? 'selected' : ''}>${PLC[k][0]}</option>`).join('')}</select></label></div>`).join('');
      $('#rdList').querySelectorAll('[data-k]').forEach((e) => e.oninput = () => { odp[+e.dataset.i][e.dataset.k] = Math.max(0, parseFloat(String(e.value).replace(',', '.')) || 0); calc(); }); $('#rdList').querySelectorAll('[data-x]').forEach((e) => e.onclick = () => { odp.splice(+e.dataset.x, 1); draw(); }); calc(); };
    $('#rdAdd').onclick = () => { if (odp.length >= 20) return toast('Maksimal 20 ODP'); const z = odp[odp.length - 1]; if (!z.r) z.r = 20; odp.push({ km: 0.5, r: 0, plc: 8 }); draw(); }; F.forEach((f) => { $('#rd_' + f[0]).oninput = calc; }); draw();
  };
  home();
}
window.openScriptGen = openScriptGen;
// pratinjau di dalam aplikasi, dengan tombol tutup (jendela baru tidak bisa ditutup di APK / PWA)
function previewHtml(html, title) {
  const o = document.createElement('div'); o.className = 'pv-ov'; o.innerHTML = `<div class="pv-h"><b>${esc(title)}</b><button type="button" class="btn pri">✕ Tutup</button></div><iframe sandbox title="${esc(title)}"></iframe>`; o.querySelector('iframe').srcdoc = html;
  const shut = () => { o.remove(); document.removeEventListener('keydown', key, true); }, key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } }; o.querySelector('button').onclick = shut; document.addEventListener('keydown', key, true); document.body.appendChild(o); o.querySelector('button').focus();
}
/* ---------- Diagnosis Jaringan ---------- */
async function openDiag() {
  $('#modal').hidden = false; $('#modal').classList.add('settings-modal'); $('#mBody').classList.remove('detail');
  $('#mTitle').textContent = '🩺 Diagnosis Jaringan';
  $('#mBody').innerHTML = '<p class="hint" style="padding:8px">Memuat…</p>';
  if (!cfgCache) { try { cfgCache = await api('/api/config'); } catch (e) { cfgCache = {}; } }
  if ((cfgCache.licTier || 0) <= 0) { $('#mBody').innerHTML = lockHtml('Diagnosis Jaringan'); return; }
  let d = {}; try { d = await api('/api/diagnosis'); if (d.error) { $('#mBody').innerHTML = '<p class="hint">🔒 ' + esc(d.error) + '</p>'; return; } } catch (e) { $('#mBody').innerHTML = '<p class="hint">Gagal memuat.</p>'; return; }
  const menu = [['bw', '📊', 'Bandwidth Terbanyak'], ['dc', '📉', 'PPPoE DC Terbanyak'], ['up', '💓', 'Uptime Ping Server'], ['gr', '📈', 'Graphing Trafik'], ...(cfgCache.role === 'admin' ? [['pc', '🔎', 'Port Checker']] : []), ['us', '🌐', 'Upstream Detector']];
  $('#mBody').innerHTML = `<div class="dj-nav">${menu.map((m, i) => `<button type="button" data-dj="${m[0]}" class="${i ? '' : 'active'}"><span>${m[1]}</span>${m[2]}</button>`).join('')}</div>
    <div class="dj-pane sect active" data-djp="bw"><h4>📊 Bandwidth Terbanyak</h4><div id="bwChart"></div></div>
    <div class="dj-pane sect" data-djp="dc"><h4>📉 PPPoE DC Terbanyak</h4>
      <div class="diag-tabs"><button class="diag-tab active" data-dc="daily">Harian</button><button class="diag-tab" data-dc="weekly">Mingguan</button><button class="diag-tab" data-dc="monthly">Bulanan</button></div>
      <div id="dcChart"></div></div>
    <div class="dj-pane sect" data-djp="up"><h4>💓 Uptime Ping Server</h4>${cfgCache.role === 'admin' ? '<details class="gr-set" id="upSet"><summary>⚙ Atur server (maks 10)</summary><div id="upBox" style="padding-bottom:12px"></div></details>' : ''}<div id="upChart"></div></div>
    <div class="dj-pane sect" data-djp="gr"><h4>📈 Graphing Trafik</h4><div id="grBox"></div></div>
    <div class="dj-pane sect" data-djp="pc"><h4>🔎 Port Checker</h4><div id="pcBox"></div></div>
    <div class="dj-pane sect" data-djp="us"><h4>🌐 Upstream Detector</h4><div id="usBox"></div></div>`;
  const drawDc = (k) => { $('#dcChart').innerHTML = hbar((d.dc && d.dc[k]) || [], { label: (x) => x.name, value: (x) => x.count, fmt: (v) => v + 'x', color: 'red', badge: (x) => x.type === 'static' ? 'ST' : 'PP' }); };
  drawDc('daily');
  $('#mBody').querySelectorAll('.diag-tab').forEach((b) => b.onclick = () => { $('#mBody').querySelectorAll('.diag-tab').forEach((x) => x.classList.toggle('active', x === b)); drawDc(b.dataset.dc); });
  $('#bwChart').innerHTML = hbar((d.bwTop || []), { label: (x) => x.name, value: (x) => x.total, fmt: fmtBytes, color: 'cyan', badge: (x) => x.online ? '●' : '○' });
  $('#mBody').querySelectorAll('[data-dj]').forEach((b) => b.onclick = () => {
    $('#mBody').querySelectorAll('[data-dj]').forEach((x) => x.classList.toggle('active', x === b));
    $('#mBody').querySelectorAll('[data-djp]').forEach((x) => x.classList.toggle('active', x.dataset.djp === b.dataset.dj));
    const k = b.dataset.dj; if (k === 'us' && !$('#usBox').innerHTML) renderUpstream(); if (k === 'up') { if ($('#upBox') && !$('#upBox').innerHTML) renderUptimeCfg(); renderUptime(); } if (k === 'gr') renderGraph(); if (k === 'pc' && !$('#pcBox').innerHTML) renderPortChecker();
  });
}
const UP_ROLE = { own: ['ISP Anda', '#5ef2c0'], upstream: ['Upstream langsung', '#ffb703'], transit: ['Transit', '#8a9dff'], dest: ['Tujuan', '#ff6b8a'], peer: ['Teman BGP', '#6f87b5'] };
const upFlag = (cc) => /^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) + ' ' + cc : '';
const upDot = (r) => `<i class="up-dot" style="background:${UP_ROLE[r][1]}"></i>`;
async function renderUpstream() {
  const box = $('#usBox');
  const rs = (cfgCache.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt');
  if (!rs.length) { box.innerHTML = '<p class="hint">Tambah MikroTik dulu.</p>'; return; }
  box.innerHTML = `<p class="hint">Lacak ISP upstream &amp; transit yang dilewati trafikmu — lengkap dengan whois (siapa &amp; di mana) dan teman BGP-nya, dipetakan di bola dunia. Pilih router, tekan deteksi. 🌐</p>
    <div class="up-pick"><select id="usR">${rs.map((r) => `<option value="${esc(r.id)}" ${r.id === S.cur ? 'selected' : ''}>${esc(r.name)}${r.demo ? ' (demo)' : ''}</option>`).join('')}</select><button class="btn pri" type="button" id="usGo">🔍 Deteksi</button></div>
    <div id="usMsg" class="cpp-msg"></div><div id="usOut"></div>`;
  let turn = 0;
  const load = async (start) => {
    const me = ++turn, id = $('#usR').value, m = $('#usMsg'), go = $('#usGo'); go.disabled = !!start; m.className = 'cpp-msg'; m.textContent = start ? 'Mulai…' : '';
    if (!start) $('#usOut').innerHTML = '';
    try {
      let j = start ? await api('/api/upstream', { method: 'POST', body: { id } }) : await api('/api/upstream?id=' + encodeURIComponent(id));
      if (j.result && !j.running && !start) drawUpstream(j.result);
      while (j.running) {
        if (me !== turn || !box.isConnected) return;
        go.disabled = true; m.textContent = '⏳ ' + j.stage; await new Promise((r) => setTimeout(r, 1500));
        j = await api('/api/upstream?id=' + encodeURIComponent(id)); if (!j.running) start = true;
      }
      if (me !== turn || !box.isConnected) return;
      if (j.error && !j.running) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + j.error; } else { m.textContent = ''; if (start && j.result) drawUpstream(j.result); }
    } catch (e) { if (me === turn && box.isConnected) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; } }
    if (me === turn && box.isConnected) go.disabled = false;
  };
  $('#usGo').onclick = () => load(true); $('#usR').onchange = () => load(false); load(false);
}
function drawUpstream(d) {
  const by = {}; d.nodes.forEach((n) => { by[n.asn] = n; });
  const nm = (a) => by[a] ? by[a].holder : 'AS' + a; const own = by[d.own];
  const ups = d.nodes.filter((n) => n.role === 'upstream');
  const card = (n) => { const w = [['Pemilik', n.org || n.holder], ['Nama AS', n.asname], ['Negara', upFlag(n.cc)], ['Alamat', n.address], ['Keterangan', n.descr !== n.org ? n.descr : ''], ['Lokasi peta', n.loc ? ([n.loc.city, n.loc.cc].filter(Boolean).join(', ') || '-') + (n.loc.by === 'negara' ? ' (perkiraan, dari negara)' : ' (perkiraan, dari IP)') : 'tidak diketahui'], ['Terdaftar', n.created], ['IP terlihat', n.ips.slice(0, 6).join(', ')]].filter((x) => x[1]);
    return `<details class="up-as"><summary>${upDot(n.role)}<div><b>${esc(n.holder)}</b><small>AS${n.asn} · ${UP_ROLE[n.role][0]}${n.role === 'dest' && n.direct ? ' (peering langsung)' : ''} ${upFlag(n.cc)}</small></div><small>whois ▾</small></summary><div class="up-who">${w.map((x) => `<div><span>${x[0]}</span><em>${esc(String(x[1]))}</em></div>`).join('')}</div></details>`; };
  $('#usOut').innerHTML = `${d.demo ? '<p class="hint">⚠️ <b>Data contoh</b>, bukan jaringan nyata. Pilih MikroTik Anda untuk hasil asli.</p>' : ''}
    <div class="lic-box"><div class="lic-row"><span>IP publik</span><b>${esc(d.ip || 'tidak diketahui')}</b></div>
      <div class="lic-row"><span>ISP Anda</span><b style="text-align:right">${own ? esc(own.holder) + ' (AS' + own.asn + ')' : 'tidak diketahui'}</b></div>
      <div class="lic-row"><span>Upstream langsung</span><b style="text-align:right">${ups.length ? ups.map((n) => esc(n.holder)).join('<br>') : 'tidak terlihat'}</b></div></div>
    ${d.src === 'internet STB' ? '<p class="hint">IP publik dibaca dari internet STB. Kalau MikroTik ini memakai ISP lain, nama ISP-nya bisa berbeda.</p>' : ''}
    ${d.partial ? '<p class="hint">Sebagian data gagal diambil. Coba deteksi ulang untuk hasil lengkap.</p>' : ''}
    <div class="up-globe"><canvas id="usGlobe"></canvas><div class="up-zoom"><button type="button" data-z="1.35" aria-label="Perbesar">+</button><button type="button" data-z="0.74" aria-label="Perkecil">−</button></div></div>
    <div class="up-leg">${Object.keys(UP_ROLE).map((k) => `<span>${upDot(k)}${UP_ROLE[k][0]}</span>`).join('')}</div>
    <h4 class="up-h">🏢 Jaringan yang dilewati (${d.nodes.length})</h4>${d.nodes.map(card).join('')}
    <h4 class="up-h">🛣️ Jalur trafik</h4>${d.paths.map((p) => `<details class="up-as"><summary><div><b>${esc(p.name)}</b><div class="up-path" style="margin:4px 0 0">${p.chain.map((a) => `<span class="c">${by[a] ? upDot(by[a].role) : ''}${esc(nm(a).slice(0, 34))}</span>`).join(' → ') || 'tidak terbaca'}${p.reached ? '' : ' → <small>tujuan tidak menjawab</small>'}</div></div><small>hop ▾</small></summary><div class="up-who">${p.hops.map((h) => `<div class="up-hop" style="grid-template-columns:24px minmax(0,1fr) auto"><span>${h.n}</span><em>${h.ip ? esc(h.ip) : '* tidak menjawab'}<br><small>${h.priv ? 'IP lokal / CGNAT' : h.asn ? esc(nm(h.asn)) : h.ip ? 'IP tidak diumumkan di BGP (bisa jadi IX)' : ''}</small></em><b>${h.ms == null ? '—' : h.ms + ' ms'}</b></div>`).join('')}</div></details>`).join('')}
    <h4 class="up-h">🤝 Teman BGP</h4>${d.bgp.map((b) => `<details class="up-as" ${b.asn === d.own ? 'open' : ''}><summary>${by[b.asn] ? upDot(by[b.asn].role) : ''}<div><b>${esc(nm(b.asn))}</b><small>${b.total} tetangga BGP · ${b.up} arah upstream · ${b.down} arah downstream</small></div><small>▾</small></summary><div class="up-who" style="display:block;padding-bottom:10px">${b.peers.map((x) => `<section class="up-peer"><div>${esc(x.holder)}<br><small>AS${x.asn} ${upFlag(x.cc)}</small></div><small>${x.side === 'left' ? '⬆ upstream/peer' : '⬇ downstream'}</small></section>`).join('') || '<p class="hint">Tidak ada data.</p>'}</div></details>`).join('') || '<p class="hint">Data tetangga BGP tidak tersedia.</p>'}
    <p class="hint">Dideteksi ${new Date(d.at).toLocaleString('id-ID')}. Sumber: RIPEstat dan GeoLite2 (MaxMind). Lokasi di peta adalah perkiraan, bukan letak perangkat yang pasti.</p>`;
  upGlobe($('#usGlobe'), d, by);
}
async function upGlobe(cv, d, by) {
  let land = upGlobe.land; if (!land) { try { land = upGlobe.land = await (await fetch('/land.json')).json(); } catch (e) { land = { lines: [], dots: [] }; } }
  if (!cv.isConnected) return;
  const R = Math.PI / 180, g = cv.getContext('2d'); const vec = (lat, lon) => { const a = lat * R, o = lon * R; return [Math.cos(a) * Math.cos(o), Math.cos(a) * Math.sin(o), Math.sin(a)]; };
  const dots = [], lines = []; for (let i = 0; i < land.dots.length; i += 2) dots.push(vec(land.dots[i + 1], land.dots[i]));
  for (const l of land.lines) { const p = []; for (let i = 0; i < l.length; i += 2) p.push(vec(l[i + 1], l[i])); lines.push(p); }
  // titik di kota yang sama disebar melingkar supaya tidak bertumpuk
  const pts = [], used = {}; const add = (asn, role, name, loc) => { if (!loc || pts.some((p) => p.asn === asn)) return; const k = Math.round(loc.lat / 2) + ',' + Math.round(loc.lon / 2), n = used[k] = (used[k] || 0) + 1; const a = n * 2.4, r = n > 1 ? 1.1 + n * 0.45 : 0; pts.push({ asn, role, name, v: vec(Math.max(-89, Math.min(89, loc.lat + r * Math.sin(a))), loc.lon + r * Math.cos(a)) }); };
  d.nodes.forEach((n) => add(n.asn, n.role, n.holder, n.loc)); d.bgp.forEach((b) => b.peers.forEach((p) => add(p.asn, 'peer', p.holder, p.loc)));
  const at = {}; pts.forEach((p) => { at[p.asn] = p; });
  const arc = (a, b) => { const dt = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), w = Math.acos(dt); if (w < 1e-4) return []; const o = []; for (let i = 0; i <= 40; i++) { const t = i / 40, s = Math.sin(w), p = Math.sin((1 - t) * w) / s, q = Math.sin(t * w) / s, h = 1 + Math.sin(Math.PI * t) * Math.min(0.22, w * 0.18); o.push([0, 1, 2].map((k) => (a[k] * p + b[k] * q) * h)); } return o; };
  const arcs = []; d.bgp.forEach((b) => b.peers.forEach((p) => { if (at[b.asn] && at[p.asn] && at[p.asn].role === 'peer') arcs.push({ p: arc(at[b.asn].v, at[p.asn].v), c: 'rgba(111,135,181,.45)', w: 1 }); }));
  d.edges.forEach(([a, b]) => { if (at[a] && at[b]) arcs.push({ p: arc(at[a].v, at[b].v), c: UP_ROLE[by[b].role][1], w: 2, flow: true }); });
  const c0 = (by[d.own] && by[d.own].loc) || { lat: 0, lon: 110 }; let lon = c0.lon, lat = Math.max(-50, Math.min(50, c0.lat + 8)), zoom = 1, drag = null, touched = false, W = 0, H = 0;
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let cl, sl, ca, sa, rad; const pr = (v) => { const x = v[0] * cl + v[1] * sl, y = -v[0] * sl + v[1] * cl; return [W / 2 + y * rad, H / 2 - (v[2] * ca - x * sa) * rad, x * ca + v[2] * sa]; };
  const vis = (q) => q[2] > 0 || Math.hypot(q[0] - W / 2, q[1] - H / 2) > rad;
  function draw(t) {
    const dpr = Math.min(2, window.devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; if (!W) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); rad = Math.min(W, H) * 0.42 * zoom; cl = Math.cos(lon * R); sl = Math.sin(lon * R); ca = Math.cos(lat * R); sa = Math.sin(lat * R);
    const gr = g.createRadialGradient(W / 2 - rad * 0.3, H / 2 - rad * 0.35, rad * 0.1, W / 2, H / 2, rad); gr.addColorStop(0, '#1b4076'); gr.addColorStop(1, '#0a1a36'); g.fillStyle = gr; g.beginPath(); g.arc(W / 2, H / 2, rad, 0, 7); g.fill(); g.strokeStyle = 'rgba(94,242,192,.35)'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = 'rgba(120,200,235,.6)'; const s = Math.max(1.3, 1.5 * zoom); for (const v of dots) { const q = pr(v); if (q[2] > 0 && q[0] > -5 && q[0] < W + 5 && q[1] > -5 && q[1] < H + 5) g.fillRect(q[0] - s / 2, q[1] - s / 2, s, s); }
    g.strokeStyle = 'rgba(120,200,235,.55)'; g.lineWidth = 0.8; g.beginPath(); for (const l of lines) { let on = false; for (const v of l) { const q = pr(v); if (q[2] > 0) { on ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); on = true; } else on = false; } } g.stroke();
    for (const a of arcs) { g.strokeStyle = a.c; g.lineWidth = a.w; g.setLineDash(a.flow ? [7, 5] : []); g.lineDashOffset = a.flow && !still ? -t / 45 : 0; g.beginPath(); let on = false; for (const v of a.p) { const q = pr(v); if (vis(q)) { on ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); on = true; } else on = false; } g.stroke(); } g.setLineDash([]);
    const box = []; g.font = '600 11px system-ui,sans-serif'; g.textBaseline = 'middle';
    for (const p of pts) { const q = pr(p.v); if (q[2] <= 0 || q[0] < 0 || q[0] > W || q[1] < 0 || q[1] > H) continue; const big = p.role !== 'peer'; g.fillStyle = UP_ROLE[p.role][1]; g.beginPath(); g.arc(q[0], q[1], big ? 5.5 : 3, 0, 7); g.fill(); if (big) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
      const tx = p.name.length > 24 ? p.name.slice(0, 23) + '…' : p.name, w = g.measureText(tx).width + 10; let x = q[0] + 9, y = q[1]; if (x + w > W - 2) x = q[0] - 9 - w; if (x < 2) continue;
      if (box.some((b) => x < b[0] + b[2] && x + w > b[0] && Math.abs(y - b[1]) < 17)) continue; box.push([x, y, w]); if (!big && zoom < 1.6) continue;
      g.fillStyle = 'rgba(5,11,24,.82)'; g.fillRect(x, y - 8, w, 16); g.fillStyle = '#fff'; g.fillText(tx, x + 5, y); }
  }
  let last = 0; const loop = (t) => { if (!cv.isConnected) return; if (cv.clientWidth && t - last > 33 && !document.hidden) { if (!touched && !still) lon = c0.lon + Math.sin(t / 6000) * 28; last = t; draw(t); } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  cv.onpointerdown = (e) => { touched = true; drag = [e.clientX, e.clientY, lon, lat]; try { cv.setPointerCapture(e.pointerId); } catch (x) {} };
  cv.onpointermove = (e) => { if (!drag) return; const k = 0.35 / zoom; lon = drag[2] - (e.clientX - drag[0]) * k; lat = Math.max(-80, Math.min(80, drag[3] + (e.clientY - drag[1]) * k)); };
  cv.onpointerup = cv.onpointercancel = () => { drag = null; };
  cv.parentNode.querySelectorAll('[data-z]').forEach((b) => b.onclick = () => { touched = true; zoom = Math.max(0.8, Math.min(9, zoom * +b.dataset.z)); });
}
window.openDiag = openDiag;
function hbar(items, o) {
  if (!items.length) return '<p class="hint">Belum ada data.</p>';
  const max = Math.max(1, ...items.map(o.value));
  const grad = { red: 'linear-gradient(90deg,#ff8a5c,#ff4d61)', cyan: 'linear-gradient(90deg,#14d98c,#00b8d9)', blue: 'linear-gradient(90deg,#2b6bff,#00d4a6)' };
  return '<div class="hbar-wrap">' + items.map((it, i) => {
    const v = o.value(it), w = Math.max(5, Math.round(v / max * 100));
    return `<div class="hbar-row"><div class="hbar-lbl"><b title="${esc(String(o.label(it)))}">${esc(String(o.label(it)))}</b>${o.badge ? `<span class="hbar-badge">${esc(String(o.badge(it)))}</span>` : ''}</div><div class="hbar-track"><i style="width:${w}%;background:${grad[o.color] || grad.blue};animation-delay:${i * 55}ms"></i></div><div class="hbar-val">${o.fmt(v)}</div></div>`;
  }).join('') + '</div>';
}
/* ---------- Uptime gaya Kuma: detak berjalan, diperbarui otomatis ---------- */
const lama = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' dtk' : s < 3600 ? Math.floor(s / 60) + ' mnt' : s < 86400 ? Math.floor(s / 3600) + ' jam ' + Math.floor(s % 3600 / 60) + ' mnt' : Math.floor(s / 86400) + ' hari ' + Math.floor(s % 86400 / 3600) + ' jam'; };
async function renderUptime() {
  const box = $('#upChart'); if (box._on) return; box._on = true; const seen = {};
  const pc = (v) => v == null ? '—' : v >= 99.995 ? '100%' : v.toFixed(2) + '%';
  while (box.isConnected && box.offsetParent !== null) {
    let d; try { d = await api('/api/diag/uptime'); if (d.error) throw new Error(d.error); } catch (e) { box.innerHTML = '<p class="hint">Gagal memuat: ' + esc(e.message) + '</p>'; break; }
    const t = d.targets; if (!t.length) { box.innerHTML = '<p class="hint">Belum ada server. Buka <b>⚙ Atur server</b> di atas, tekan ＋ Tambah, lalu Simpan.</p>'; const us = $('#upSet'); if (us) us.open = true; break; }
    const down = t.filter((x) => x.up === false), wait = t.some((x) => x.up == null), n = Math.max(12, Math.floor((box.clientWidth - 30) / 10));
    const open = new Set([...box.querySelectorAll('.ku-log[open]')].map((x) => x.dataset.h));
    box.innerHTML = `<div class="ku-sum ${down.length ? 'down' : ''}"><i></i>${down.length ? down.length + ' server DOWN: ' + down.map((x) => esc(x.label)).join(', ') : wait ? 'Menunggu hasil ping pertama…' : 'Semua server normal'}</div>` + t.map((x) => {
      const c = x.up == null ? 'wait' : x.up ? 'up' : 'down', h = x.hist.slice(-n), first = h.find((b) => b.t), fresh = seen[x.host] !== undefined && seen[x.host] !== x.at; seen[x.host] = x.at;
      const beats = '<i class="n"></i>'.repeat(n - h.length) + h.map((b) => `<i class="${!b.up ? 'x' : b.ms > 150 ? 's' : ''}" title="${b.t ? new Date(b.t).toLocaleTimeString('id-ID') + ' · ' : ''}${b.up ? (b.ms == null ? 'UP' : b.ms + ' ms') : 'DOWN'}"></i>`).join('');
      return `<div class="ku ${c}"><div class="ku-h"><span class="ku-dot"></span><div><b>${esc(x.label)}</b><small>${esc(x.host)}${x.since && x.up != null ? ' · ' + (x.up ? 'nyala ' : 'mati ') + lama(d.now - x.since) : ''}</small></div><span class="ku-pill">${x.up == null ? 'CEK…' : x.up ? 'UP' : 'DOWN'}</span></div>
        <div class="ku-beats ${fresh ? 'go' : ''}">${beats}</div><div class="ku-t"><span>${first ? lama(d.now - first.t) + ' lalu' : ''}</span><span>sekarang</span></div>
        <div class="ku-st"><div><b>${x.up && x.ms != null ? x.ms + ' ms' : '—'}</b><span>Ping</span></div><div><b>${x.avg == null ? '—' : x.avg + ' ms'}</b><span>Rata 24 jam</span></div><div><b>${pc(x.p24)}</b><span>24 jam</span></div><div><b>${pc(x.p30)}</b><span>30 hari</span></div></div>
        ${x.log.length ? `<details class="ku-log" data-h="${esc(x.host)}" ${open.has(x.host) ? 'open' : ''}><summary>Riwayat gangguan</summary>${x.log.map((l) => `<p>${l.up ? '🟢 Nyala lagi' : '🔴 Mati'} ${new Date(l.t).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${l.up ? ' (mati selama ' + lama(l.dur) + ')' : ''}</p>`).join('')}</details>` : ''}</div>`;
    }).join('') + '<p class="hint">Tiap garis = 1 kali ping (20 detik). Hijau normal, kuning di atas 150 ms, merah tidak menjawab.</p>';
    await new Promise((r) => setTimeout(r, 5000));
  }
  box._on = false;
}
/* ---------- Graphing trafik ---------- */
const bps = (v) => { if (v == null) return '—'; const u = ['bps', 'Kbps', 'Mbps', 'Gbps']; let i = 0; while (v >= 1000 && i < 3) { v /= 1000; i++; } return (v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i]; };
async function renderGraph() {
  const box = $('#grBox'), admin = cfgCache.role === 'admin'; if (box._on) return; box._on = true;
  if (!box.innerHTML) {
    box.innerHTML = `${admin ? '<details class="gr-set" id="grSet"><summary>⚙ Pilih interface (maks 3)</summary><div id="grPick"></div></details>' : ''}<div class="diag-tabs">${[['d', 'Harian'], ['w', 'Mingguan'], ['m', 'Bulanan']].map((x) => `<button class="gr-tab diag-tab ${x[0] === 'd' ? 'active' : ''}" data-g="${x[0]}">${x[1]}</button>`).join('')}</div><div id="grOut"><p class="hint">Memuat…</p></div>`;
    box._r = 'd'; box.querySelectorAll('.gr-tab').forEach((b) => b.onclick = () => { box._r = b.dataset.g; box.querySelectorAll('.gr-tab').forEach((x) => x.classList.toggle('active', x === b)); box._load(true); });
    if (admin) $('#grSet').ontoggle = () => { if ($('#grSet').open && !$('#grPick').innerHTML) graphPick(box); };
  }
  let turn = 0;
  box._load = async (anim) => {
    const me = ++turn, range = box._r; let d; try { d = await api('/api/graph?range=' + range); if (d.error) throw new Error(d.error); } catch (e) { if (me === turn) $('#grOut').innerHTML = '<p class="hint">Gagal memuat: ' + esc(e.message) + '</p>'; return; }
    if (me !== turn || !box.isConnected) return; box._list = d.list; const out = $('#grOut');
    if (!anim && out.querySelector('.gr-tip:not([hidden])')) return;
    const open = [...out.querySelectorAll('.gr details')].map((x) => x.open);
    if (!d.list.length) { out.innerHTML = `<p class="hint">${admin ? 'Belum ada interface. Buka <b>⚙ Pilih interface</b> di atas, centang maksimal 3, lalu Simpan.' : 'Belum ada interface yang dipilih admin.'}</p>`; if (admin) $('#grSet').open = true; return; }
    out.innerHTML = d.list.map((s, i) => { const l = s.live || {}, st = (k) => { const v = s.pts.map((p) => p[k]); return v.length ? { max: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length, tot: v.reduce((a, b) => a + b, 0) * d.step / 8000 } : { max: null, avg: null, tot: null }; }, a = st(1), b = st(2);
      return `<div class="gr ${anim ? 'gr-new' : ''}"><div class="gr-h"><div><b>${esc(s.name)}</b><small>${esc(s.router)}${s.demo ? ' · data contoh' : ''}</small></div><small>${l.err ? '⚠️ ' + esc(l.err) : l.up === false ? '🔴 link mati' : l.up ? '🟢 aktif' : 'menunggu data…'}</small></div>
        <div class="gr-lg"><div><i style="background:var(--rx)"></i>RX (masuk)<strong>${bps(l.rx)}</strong></div><div><i style="background:var(--tx)"></i>TX (keluar)<strong>${bps(l.tx)}</strong></div></div>
        <div class="gr-p" data-i="${i}">${s.pts.length > 1 ? '' : '<p class="hint" style="padding:22px 0;text-align:center">Data sedang dikumpulkan. Grafik muncul setelah beberapa menit dan makin lengkap seiring waktu.</p>'}</div>
        <details ${open[i] ? 'open' : ''}><summary class="hint" style="cursor:pointer">Tabel ringkasan</summary><table><tr><th></th><th>Rata-rata</th><th>Puncak</th><th>Total</th></tr><tr><td>RX</td><td>${bps(a.avg)}</td><td>${bps(a.max)}</td><td>${a.tot == null ? '—' : fmtBytes(a.tot)}</td></tr><tr><td>TX</td><td>${bps(b.avg)}</td><td>${bps(b.max)}</td><td>${b.tot == null ? '—' : fmtBytes(b.tot)}</td></tr></table></details></div>`; }).join('')
      + `<p class="hint">Tiap titik = rata-rata ${{ d: '5 menit', w: '30 menit', m: '2 jam' }[range]}. RX/TX dilihat dari sisi interface MikroTik: di port WAN, RX = download.</p>`;
    out.querySelectorAll('.gr-p').forEach((el) => { const s = d.list[+el.dataset.i]; if (s.pts.length > 1) graphDraw(el, s.pts, d, range); });
  };
  let first = true; while (box.isConnected && box.offsetParent !== null) { await box._load(first); first = false; await new Promise((r) => setTimeout(r, 15000)); }
  box._on = false;
}
function graphDraw(el, pts, d, range) {
  const W = el.clientWidth, H = 210, L = 46, R = 8, T = 12, B = 24, t1 = d.now, t0 = t1 - d.keep, id = 'gc' + Math.random().toString(36).slice(2);
  const top = Math.max(1000, ...pts.map((p) => Math.max(p[1], p[2]))); const mag = Math.pow(10, Math.floor(Math.log10(top / 4))), st = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].map((k) => k * mag).find((k) => k * 4 >= top), ym = st * 4;
  const X = (t) => L + Math.max(0, (t - t0) / (t1 - t0)) * (W - L - R), Y = (v) => H - B - v / ym * (H - T - B);
  const seg = []; pts.forEach((p, i) => { if (!i || p[0] - pts[i - 1][0] > d.step * 2.5) seg.push([]); seg[seg.length - 1].push(p); }); // data kosong = garis terputus
  const line = (k) => seg.map((s) => 'M' + s.map((p) => X(p[0]).toFixed(1) + ' ' + Y(p[k]).toFixed(1)).join('L')).join('');
  const area = (k) => seg.map((s) => 'M' + X(s[0][0]).toFixed(1) + ' ' + Y(0) + 'L' + s.map((p) => X(p[0]).toFixed(1) + ' ' + Y(p[k]).toFixed(1)).join('L') + 'L' + X(s[s.length - 1][0]).toFixed(1) + ' ' + Y(0) + 'Z').join('');
  const fx = (t) => new Date(t).toLocaleString('id-ID', range === 'd' ? { hour: '2-digit', minute: '2-digit' } : range === 'w' ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
  const ax = [], z = new Date(t0); z.setMinutes(0, 0, 0); if (range === 'd') z.setHours(Math.ceil((z.getHours() + 1) / 6) * 6); else { z.setHours(0); z.setDate(z.getDate() + 1); }
  while (z.getTime() < t1) { const x = X(z.getTime()); if (x > L + 12 && x < W - 18) ax.push([x, fx(z.getTime())]); if (range === 'd') z.setHours(z.getHours() + 6); else z.setDate(z.getDate() + (range === 'w' ? 1 : 6)); }
  const yl = (v) => bps(v).replace(' ', '').replace('bps', '').replace('.0', '') || '0';
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik trafik RX dan TX"><defs><clipPath id="${id}"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--rx)" stop-opacity=".38"/><stop offset="1" stop-color="var(--rx)" stop-opacity=".03"/></linearGradient></defs>
    ${[0, 1, 2, 3, 4].map((i) => `<line class="gl" x1="${L}" x2="${W - R}" y1="${Y(st * i)}" y2="${Y(st * i)}"/><text x="${L - 6}" y="${Y(st * i) + 4}" text-anchor="end">${yl(st * i)}</text>`).join('')}${ax.map((a) => `<text x="${a[0]}" y="${H - 6}" text-anchor="middle">${a[1]}</text>`).join('')}
    <g clip-path="url(#${id})"><path d="${area(1)}" fill="url(#${id}g)"/><path d="${line(1)}" fill="none" stroke="var(--rx)" stroke-width="2" stroke-linejoin="round"/><path d="${line(2)}" fill="none" stroke="var(--tx)" stroke-width="2" stroke-linejoin="round"/></g>
    <g class="cr" visibility="hidden"><line y1="${T}" y2="${H - B}" stroke="var(--mut)"/><circle r="4.5" fill="var(--rx)" stroke="var(--card)" stroke-width="2"/><circle r="4.5" fill="var(--tx)" stroke="var(--card)" stroke-width="2"/></g></svg><div class="gr-tip" hidden></div>`;
  const svg = el.querySelector('svg'), cr = el.querySelector('.cr'), tip = el.querySelector('.gr-tip'), c = cr.querySelectorAll('circle');
  const show = (e) => { const x = e.clientX - svg.getBoundingClientRect().left; let p = pts[0]; for (const q of pts) if (Math.abs(X(q[0]) - x) < Math.abs(X(p[0]) - x)) p = q; const px = X(p[0]); cr.setAttribute('visibility', 'visible'); cr.querySelector('line').setAttribute('x1', px); cr.querySelector('line').setAttribute('x2', px); c.forEach((o, i) => { o.setAttribute('cx', px); o.setAttribute('cy', Y(p[i + 1])); });
    tip.hidden = false; tip.innerHTML = `<b>${new Date(p[0]).toLocaleString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b><br><i style="background:var(--rx)"></i>RX ${bps(p[1])}<br><i style="background:var(--tx)"></i>TX ${bps(p[2])}`; const w = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(W - w, px + (px > W / 2 ? -w - 12 : 12))) + 'px'; };
  const hide = () => { cr.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  svg.onpointermove = svg.onpointerdown = show; svg.onpointerleave = svg.onpointercancel = hide;
}
function graphPick(box) {
  const rs = (cfgCache.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt'), p = $('#grPick'); if (!rs.length) { p.innerHTML = '<p class="hint">Tambah MikroTik dulu.</p>'; return; }
  let sel = (box._list || []).map((s) => ({ routerId: s.routerId, name: s.name }));
  p.innerHTML = `<select id="grR">${rs.map((r) => `<option value="${esc(r.id)}" ${r.id === S.cur ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select><div class="gr-ls" id="grLs"></div><p class="hint" id="grCnt"></p><button class="btn pri" type="button" id="grSave" style="width:100%;margin-bottom:13px">Simpan</button>`;
  const cnt = () => { $('#grCnt').innerHTML = `Dipilih ${sel.length}/3${sel.length ? ': <b>' + sel.map((s) => esc(s.name)).join(', ') + '</b>' : ''}`; };
  const load = async () => { const id = $('#grR').value, ls = $('#grLs'); ls.innerHTML = '<p class="hint" style="padding:12px">Membaca interface…</p>'; let j; try { j = await api('/api/graph/ifaces?id=' + encodeURIComponent(id)); } catch (e) { j = { error: e.message }; } if (!ls.isConnected || $('#grR').value !== id) return;
    if (j.error) { ls.innerHTML = '<p class="hint" style="padding:12px">✗ ' + esc(j.error) + '</p>'; return; }
    ls.innerHTML = j.ifaces.map((f, i) => `<label><input type="checkbox" data-i="${i}" ${sel.some((s) => s.routerId === id && s.name === f.name) ? 'checked' : ''}>${esc(f.name)}<small>${f.running ? '🟢' : '⚪'} ${esc(f.type || '')}</small></label>`).join('');
    ls.querySelectorAll('input').forEach((c) => c.onchange = () => { const n = j.ifaces[+c.dataset.i].name; if (c.checked) { if (sel.length >= 3) { c.checked = false; toast('Maksimal 3 interface. Hapus centang yang lain dulu.'); return; } sel.push({ routerId: id, name: n }); } else sel = sel.filter((s) => !(s.routerId === id && s.name === n)); cnt(); }); };
  $('#grR').onchange = load; load(); cnt();
  $('#grSave').onclick = async () => { const j = await api('/api/graph', { method: 'POST', body: { list: sel } }); if (!j.ok) { if (!j.demo) toast(j.error || 'Gagal'); return; } toast('Interface disimpan ✓'); $('#grSet').open = false; box._load(true); };
}
/* ---------- Port Checker: port, ping, remote IP lokal ---------- */
function renderPortChecker() {
  const box = $('#pcBox'), rs = (cfgCache.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt'); let last = ''; try { last = localStorage.getItem('nms_ip') || ''; } catch (e) {}
  const ipIn = (id, ph) => `<label class="lbl">IP lokal</label><input type="text" id="${id}" class="nt-ip" placeholder="${ph}" value="${esc(id === 'rmIp' ? last : last.split(':')[0])}" inputmode="decimal" autocapitalize="off" autocomplete="off">`;
  box.innerHTML = `<div class="diag-tabs">${[['p', 'Cek Port'], ['g', 'Ping IP'], ['r', 'Remote IP Lokal']].map((x, i) => `<button class="nt-tab diag-tab ${i ? '' : 'active'}" data-n="${x[0]}">${x[1]}</button>`).join('')}</div>
    <div class="nt" data-np="p">${ipIn('ntIp', 'contoh: 192.168.50.20 atau 10.10.1.5')}<label class="lbl">Port (pisah koma, maks 20)</label><input type="text" id="ntPorts" value="80,443,8080" autocomplete="off"><div class="nt-ch">${[['ONU / Web', '80,443,8080'], ['MikroTik', '21,22,23,80,8291,8728'], ['CCTV', '80,554,8000,37777'], ['TR-069', '7547']].map((x) => `<button type="button" data-ps="${x[1]}">${x[0]}</button>`).join('')}</div><button class="btn pri" type="button" id="ntGo" style="width:100%">🔎 Cek Port</button><div id="ntOut"></div></div>
    <div class="nt" data-np="g" hidden>${ipIn('pgIp', 'contoh: 192.168.50.20 atau 10.10.1.5')}<label class="lbl">Ping dari</label><select id="pgVia"><option value="stb">STB</option>${rs.map((r) => `<option value="${esc(r.id)}">MikroTik: ${esc(r.name)}</option>`).join('')}</select><button class="btn pri" type="button" id="pgGo" style="width:100%;margin-top:12px">📡 Ping</button><div id="pgOut"></div></div>
    <div class="nt" data-np="r" hidden><p class="hint">Buka web perangkat lokal apa saja: CCTV, NAS, ONU, OLT, router, server. Ketik IP-nya, tambah <b>:port</b> kalau bukan 80.</p>${ipIn('rmIp', 'contoh: 10.10.1.5 atau 172.16.5.9:8080')}<div class="nt-ch">${[['CCTV / ONU', '', 0], ['NAS Synology', 5000, 0], ['NAS QNAP', 8080, 0], ['Proxmox', 8006, 1], ['HTTPS', 443, 1]].map((x) => `<button type="button" data-rp="${x[1]}" data-rs="${x[2]}">${x[0]}${x[1] ? ' :' + x[1] : ''}</button>`).join('')}</div><label class="chk" style="margin-top:10px"><input type="checkbox" id="rmTls"> Pakai HTTPS</label><button class="btn pri" type="button" id="rmGo" style="width:100%;margin-top:10px">🌍 Buka</button><div id="rmInfo"></div></div>`;
  const rmInfo = () => { const on = !!(cfgCache.remoteEnabled && cfgCache.remoteUrl); $('#rmInfo').innerHTML = `<p class="hint" style="margin-top:12px">${isLanPage() ? '📶 Anda membuka NMS lewat IP lokal, jadi perangkat dibuka langsung.' : on ? '🟢 Zero Trust ON: bisa dibuka dari luar jaringan.' : '🔴 Zero Trust OFF: IP lokal hanya bisa dibuka kalau HP satu jaringan.'}</p>${!isLanPage() && !on ? '<button class="btn" type="button" id="rmZt">🛡️ Buka Zero Trust Tunneling</button>' : ''}`; const z = $('#rmZt'); if (z) z.onclick = () => openZt(); };
  const err = (el, m) => { el.innerHTML = `<p class="cpp-msg bad" style="margin-top:12px">✗ ${esc(m)}</p>`; }; const keep = (ip) => { try { localStorage.setItem('nms_ip', ip); } catch (e) {} };
  const run = (btn, el, fn) => async () => { btn.disabled = true; el.innerHTML = '<p class="hint" style="margin-top:12px">⏳ Memeriksa…</p>'; try { await fn(); } catch (e) { err(el, e.message); } btn.disabled = false; };
  box.querySelectorAll('.nt-tab').forEach((b) => b.onclick = () => { const cur = box.querySelector('.nt:not([hidden]) .nt-ip').value.trim(); box.querySelectorAll('.nt-tab').forEach((x) => x.classList.toggle('active', x === b)); box.querySelectorAll('.nt').forEach((x) => { x.hidden = x.dataset.np !== b.dataset.n; }); const i = box.querySelector('.nt:not([hidden]) .nt-ip'); if (cur) i.value = b.dataset.n === 'r' ? cur : cur.split(':')[0]; });
  box.querySelectorAll('[data-rp]').forEach((b) => b.onclick = () => { const i = $('#rmIp'), ip = i.value.trim().replace(/^https?:\/\//i, '').split(/[:/]/)[0]; $('#rmTls').checked = b.dataset.rs === '1'; if (!ip) { toast('Ketik IP dulu, lalu pilih jenis perangkat'); i.focus(); return; } i.value = ip + (b.dataset.rp ? ':' + b.dataset.rp : ''); });
  box.querySelectorAll('[data-ps]').forEach((b) => b.onclick = () => { $('#ntPorts').value = b.dataset.ps; });
  $('#ntGo').onclick = run($('#ntGo'), $('#ntOut'), async () => { const ip = $('#ntIp').value.trim(), j = await api('/api/net/port', { method: 'POST', body: { ip, ports: $('#ntPorts').value } }); if (!j.ok) return err($('#ntOut'), j.error); keep(ip); const L = { open: ['TERBUKA', 'g'], closed: ['TERTUTUP', 'r'], timeout: ['TIDAK MENJAWAB', ''] };
    $('#ntOut').innerHTML = `<p class="hint" style="margin-top:12px"><b>${esc(j.ip)}</b>: ${j.ports.filter((x) => x.state === 'open').length} dari ${j.ports.length} port terbuka</p>` + j.ports.map((x) => `<div class="nt-r"><div><b>${x.port}</b><small>${esc(x.name || 'tidak dikenal')}${x.ms != null ? ' · ' + x.ms + ' ms' : ''}${x.note ? ' · ' + esc(x.note) : ''}</small></div><em class="${L[x.state][1]}">${L[x.state][0]}</em></div>`).join('') + '<p class="hint">Tertutup = perangkat hidup tapi port mati. Tidak menjawab = perangkat mati, diblokir firewall, atau tidak ada rute.</p>'; });
  $('#pgGo').onclick = run($('#pgGo'), $('#pgOut'), async () => { const ip = $('#pgIp').value.trim(), j = await api('/api/net/ping', { method: 'POST', body: { ip, via: $('#pgVia').value } }); if (!j.ok) return err($('#pgOut'), j.error); keep(ip);
    $('#pgOut').innerHTML = `<div class="nt-r" style="margin-top:8px"><div><b>${j.received}/${j.sent} dijawab</b><small>loss ${j.loss}% · rata-rata ${j.avg == null ? '—' : j.avg + ' ms'}</small></div><em class="${j.received ? 'g' : 'r'}">${j.received ? 'HIDUP' : 'TIDAK MENJAWAB'}</em></div>` + j.replies.map((x) => `<div class="nt-r"><div>Ping ${x.seq}</div><b>${x.timeout ? 'timeout' : x.ms == null ? 'dijawab' : x.ms + ' ms'}</b></div>`).join(''); });
  $('#rmGo').onclick = async () => {
    const tls0 = $('#rmTls').checked, m = $('#rmIp').value.trim().match(/^(?:(https?):\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?\/?$/i); if (!m) return err($('#rmInfo'), 'IP tidak valid. Contoh: 10.10.1.5 atau 172.16.5.9:8080');
    const tls = m[1] ? m[1].toLowerCase() === 'https' : tls0 || m[3] === '443', ip = m[2]; rmInfo(); keep($('#rmIp').value.trim().replace(/^https?:\/\//i, '').replace(/\/$/, ''));
    if (isLanPage()) { const url = (tls ? 'https://' : 'http://') + ip + (m[3] ? ':' + m[3] : ''); if (window.AndroidApp) { if (AndroidApp.openInApp) AndroidApp.openInApp(url); else AndroidApp.openExternal(url); } else window.open(url, '_blank', 'noopener'); return; }
    const j = await openRemote(ip, { port: m[3] ? +m[3] : 0, https: tls }); if (j && j.error) { err($('#rmInfo'), j.error); if (j.zt) $('#rmInfo').insertAdjacentHTML('beforeend', '<button class="btn" type="button" onclick="openZt()">🛡️ Buka Zero Trust Tunneling</button>'); }
  };
  rmInfo();
}
function showMain() {
  const c = cfgCache; const admin = c.role === 'admin';
  const mks = c.routers.filter((r) => (r.kind || 'mikrotik') !== 'olt'); const olts = c.routers.filter((r) => (r.kind || '') === 'olt');
  const real = mks.filter((r) => !r.demo).length;
  $('#mTitle').textContent = 'Pengaturan';
  const oltSect = `<div class="sect"><h4>🔆 OLT (integrasi redaman)</h4>
      <div class="rlist">${olts.map((r) => `<div class="ritem"><div class="grow"><b>${esc(r.name)}</b><small>${r.demo ? 'Demo' : esc(r.host || '')}</small></div><button class="btn sm" data-edit="${r.id}">Ubah</button></div>`).join('') || '<p class="hint">Belum ada OLT. Tambahkan untuk integrasi redaman ke kartu PPPoE.</p>'}</div>
      <div class="row" style="margin-top:0"><button class="btn pri" id="addOlt" style="flex:1;background:linear-gradient(135deg,#ff8c1a,#ffb703)" ${(olts.filter((r) => !r.demo).length >= (c.maxOlt || 0)) ? 'disabled' : ''}>${(c.maxOlt || 0) <= 0 ? '🔒 OLT perlu lisensi' : (olts.filter((r) => !r.demo).length >= (c.maxOlt || 0) ? '＋ OLT (batas ' + c.maxOlt + ')' : '＋ OLT (SNMP)')}</button></div>${(c.maxOlt || 0) <= 0 ? '<p class="hint">Fitur OLT terkunci di versi Free. Beli lisensi di menu ℹ️ Aplikasi.</p>' : ''}</div>
    <div class="sect"><h4>🔗 Gabung OLT ↔ PPPoE (redaman via MAC)</h4><div id="msBox"></div></div>`;
  const tampilSect = `<div class="sect"><h4>🎚️ Tampilan</h4><label class="chk"><input type="checkbox" id="ambChk"> Animasi <b>ambient</b> di kartu akun</label><p class="hint">Efek cahaya halus bergerak di tiap kartu. Matikan jika ingin tampilan statis.</p><button class="btn" style="margin-top:6px" onclick="$('#modal').hidden=true;$('#btnTheme').click()">Buka pemilih tema</button></div>`;
  const notifPane = '<div class="sect"><h4>🔔 Pemberitahuan</h4><div id="notifBox"></div></div>';
  const tabsBar = (tabs) => `<div class="set-tabs" id="setTabs">${tabs.map((t, i) => `<button class="set-tab ${i === 0 ? 'active' : ''}" data-pane="${t.id}">${t.label}</button>`).join('')}</div>`;
  const pane = (id, html, active) => `<div class="set-pane ${active ? 'active' : ''}" data-pane="${id}">${html}</div>`;
  if (!admin) {
    const tabs = [{ id: 'net', label: '🔆 OLT' }, { id: 'notif', label: '🔔 Pemberitahuan' }, { id: 'tampil', label: '🎨 Tema' }, { id: 'about', label: 'ℹ️ Aplikasi' }];
    $('#mBody').innerHTML = `<p class="hint">Masuk sebagai <b>Teknisi</b>. Anda bisa kelola OLT, tautkan ONU, atur widget & tampilan. Pengaturan MikroTik & akun login hanya untuk Admin.</p>${tabsBar(tabs)}${pane('net', oltSect, true)}${pane('notif', notifPane)}${pane('tampil', tampilSect, false)}${pane('about', '<div class="sect"><h4>ℹ️ Aplikasi & Lisensi</h4><div id="aboutBox"><p class="hint">Memuat…</p></div></div>')}`;
    wireSetTabs(); renderMacSync(); wireAmbient(); renderAbout(); return;
  }
  const paid = (c.licTier || 0) > 0;
  const lockPane = (fitur) => lockHtml(fitur);
  const mikPane = `<div class="sect"><h4>📡 MikroTik (${real}/${c.maxRouters})</h4>
      <div class="rlist">${mks.map((r) => `<div class="ritem"><div class="grow"><b>${esc(r.name)}</b><small>${r.demo ? 'Demo' : esc(r.host + ':' + r.port)} • ${[r.monPppoe ? 'PPPoE' : '', r.monStatic ? 'Static' : ''].filter(Boolean).join('+') || '-'}</small></div><button class="btn sm" data-edit="${r.id}">Ubah</button></div>`).join('') || '<p class="hint">Belum ada.</p>'}</div>
      <div class="row" style="margin-top:0"><button class="btn pri" id="addR" ${real >= c.maxRouters ? 'disabled' : ''} style="flex:1">＋ MikroTik</button></div>
      <label style="margin-top:12px;display:block" class="lbl">Interval refresh (detik)</label>
      <div class="row" style="margin-top:4px"><input id="ivl" type="number" min="2" max="60" value="${c.pollInterval}" style="flex:1"><button class="btn" id="saveIvl">Simpan</button></div>
      <label style="margin-top:12px;display:block" class="lbl">Jumlah akun di widget "DC Hari Ini" (maks 20)</label>
      <div class="row" style="margin-top:4px"><input id="dcLimit" type="number" min="1" max="20" value="${c.dcLimit || 6}" style="flex:1"><button class="btn" id="saveDc">Simpan</button></div>
    </div>`;
  const oltPane = oltSect;
  const pppoePane = `<div class="diag-tabs">${[['buat', '➕ Buat Akun'], ['iso', '🔒 Cek Isolir'], ['hapus', '🗑 Hapus Akun']].map((x, i) => `<button type="button" class="diag-tab pp-tab ${i ? '' : 'active'}" data-pp="${x[0]}">${x[1]}</button>`).join('')}</div>
    <div class="sect" data-ppp="buat"><h4>➕ Buat Akun PPPoE</h4><div id="cppBox"></div></div>
    <div data-ppp="iso" hidden><div class="sect"><h4>🔒 Cek Isolir</h4><div id="isoBox"></div></div>
      <details class="gr-set"><summary>⚙ Address-list &amp; script redirect MikroTik</summary><div id="isoCfgBox" style="padding-bottom:12px"></div></details>
      <details class="gr-set"><summary>📄 Halaman isolir (HTML) untuk pelanggan</summary><div id="isoHtmlBox" style="padding-bottom:12px"></div></details></div>
    <div class="sect" data-ppp="hapus" hidden><h4>🗑 Hapus Akun PPPoE</h4><div id="delBox"></div></div>`;
  const pingPane = `<div class="sect"><h4>🌐 Server ping (widget internet)</h4><div id="psBox"></div></div>
    <div class="sect"><h4>📈 Uptime — Ping 24/7 (maks 10 IP/domain)</h4><div id="upBox"></div></div>
    <div class="sect"><h4>📊 Monitor Bandwidth (maks 5 interface)</h4><div id="bwBox"></div></div>`;
  const akunPane = `<div class="sect"><h4>👤 Akun login</h4><div id="accBox"></div></div>
    <div class="sect"><h4>🔐 Keamanan 2 Langkah — Google Authenticator</h4><div id="tfaBox"><p class="hint">Memuat…</p></div></div>`;
  const tampilPane = `<div class="sect"><h4>🏷️ Merek: Nama & Ikon</h4><div id="brandBox"></div></div>${tampilSect}`;
  const backupPane = `<div class="sect"><h4>💾 Backup MikroTik (harian)</h4><div id="bakBox"><p class="hint">Memuat…</p></div></div>
    <div class="sect"><h4>📦 Backup Data Aplikasi</h4><p class="hint">Simpan SEMUA setelan aplikasi (MikroTik, OLT, akun, lisensi, SFP, dll) ke 1 file. Berguna saat pindah STB / install ulang.</p><a class="btn pri" href="/api/backup/data" download style="display:block;text-align:center;text-decoration:none">⬇ Download Backup Data</a></div>
    <div class="sect"><h4>♻️ Restore Data Aplikasi</h4><p class="hint">Pulihkan dari file backup (.json). <b>Semua setelan sekarang akan DITIMPA</b> dan aplikasi restart.</p><input type="file" id="restoreFile" accept=".json,application/json" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--bg2);color:var(--txt);margin-bottom:8px"><button class="btn" id="restoreBtn" type="button">♻️ Restore dari File</button><div id="restoreMsg" class="cpp-msg"></div></div>`;
  const updatePane = `<div class="sect"><h4>🔄 Update Aplikasi & Sistem</h4><div id="updBox"><p class="hint">Memuat…</p></div></div>`;
  const aboutPane = `<div class="sect"><h4>ℹ️ Aplikasi & Lisensi</h4><div id="aboutBox"><p class="hint">Memuat…</p></div></div>`;
  const tabs = [{ id: 'pppoe', label: '➕ Buat PPPoE' }, { id: 'mik', label: '📡 MikroTik' }, { id: 'olt', label: '🔆 OLT' }, { id: 'notif', label: '🔔 Pemberitahuan' }, { id: 'tampil', label: '🎨 Tema' }, { id: 'akun', label: '👤 Akun' }, { id: 'backup', label: '💾 Backup' }, { id: 'update', label: '🔄 Update' }];
  $('#mBody').innerHTML = tabsBar(tabs) + pane('pppoe', pppoePane, true) + pane('mik', mikPane, false) + pane('olt', oltPane) + pane('notif', notifPane) + pane('tampil', tampilPane) + pane('akun', akunPane) + pane('backup', backupPane) + pane('update', updatePane);
  wireSetTabs();
  $('#mBody').querySelectorAll('.pp-tab').forEach((b) => b.onclick = () => { $('#mBody').querySelectorAll('.pp-tab').forEach((x) => x.classList.toggle('active', x === b)); $('#mBody').querySelectorAll('[data-ppp]').forEach((x) => { x.hidden = x.dataset.ppp !== b.dataset.pp; }); if (b.dataset.pp === 'iso' && !$('#isoBox').innerHTML) { renderIsolirList(); if ((cfgCache.licTier || 0) > 0) { renderIsolirConfig(); renderIsolirHtml(); } else $('#isoBox').closest('[data-ppp]').querySelectorAll('details').forEach((x) => { x.hidden = true; }); } });
  renderAcc(); render2FA(); renderBranding(); renderMacSync(); wireAmbient(); renderCreatePppoe(); renderDeletePppoe(); renderBackup(); renderDataBackup(); renderUpdate();
}
function renderCreatePppoe() {
  const box = $('#cppBox'); if (!box) return;
  const mks = (cfgCache.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt' && !r.demo);
  const all = (cfgCache.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt');
  const list = mks.length ? mks : all;
  if (!list.length) { box.innerHTML = '<p class="hint">Tambah MikroTik dulu untuk membuat akun PPPoE.</p>'; return; }
  const gwFromRemote = (ip) => { const m = String(ip || '').trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/); return m ? `${m[1]}.${m[2]}.${m[3]}.1` : ''; };
  box.innerHTML = `<div class="frm">
    <label>MikroTik tujuan</label><select id="cppR">${list.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}${r.demo ? ' (demo)' : ''}</option>`).join('')}</select>
    <label>Nama / ID PPPoE</label><input id="cppName" placeholder="mis. budi-rt05" autocomplete="off">
    <label>Password</label><input id="cppPass" placeholder="password akun" autocomplete="off">
    <label>IP Remote (IP pelanggan) — opsional</label><input id="cppRemote" placeholder="mis. 192.168.2.3" autocomplete="off">
    <div class="hint" id="cppGw">Gateway (IP lokal) otomatis dari IP remote (akhiran .1).</div>
    <label>Paket (profil PPPoE)</label><select id="cppProf"><option value="">— memuat profil… —</option></select>
    <div id="cppMsg" class="cpp-msg"></div>
    <div class="row"><button class="btn" id="cppCek" style="flex:1">🔎 Cek dobel</button><button class="btn pri" id="cppSave" style="flex:1">💾 Simpan ke MikroTik</button></div>
    <p class="hint">Cek dulu memastikan nama & IP remote belum dipakai secret lain, lalu Simpan — akun dibuat langsung di MikroTik (service pppoe). Gateway diisi otomatis, mis. IP remote <b>192.168.2.3</b> → gateway <b>192.168.2.1</b>.</p></div>`;
  const rId = () => $('#cppR').value;
  const msg = (t, cls) => { const m = $('#cppMsg'); m.className = 'cpp-msg ' + (cls || ''); m.textContent = t; };
  const updGw = () => { const gw = gwFromRemote($('#cppRemote').value); $('#cppGw').innerHTML = gw ? `Gateway (IP lokal) otomatis: <b style="color:#5ef2c0">${esc(gw)}</b>` : 'Gateway (IP lokal) otomatis dari IP remote (akhiran .1).'; };
  $('#cppRemote').oninput = updGw;
  const loadProf = async () => { const sel = $('#cppProf'); sel.innerHTML = '<option value="">— memuat profil… —</option>'; try { const j = await api('/api/pppoe/profiles?id=' + encodeURIComponent(rId())); sel.innerHTML = '<option value="">(tanpa profil)</option>' + (j.profiles || []).map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join(''); } catch (e) { sel.innerHTML = '<option value="">(gagal memuat profil)</option>'; } };
  loadProf(); $('#cppR').onchange = () => { loadProf(); msg('', ''); };
  $('#cppCek').onclick = async () => {
    const name = $('#cppName').value.trim(), remoteIp = $('#cppRemote').value.trim();
    if (!name && !remoteIp) { msg('Isi Nama atau IP Remote dulu.', 'warn'); return; }
    msg('Mengecek…', '');
    try { const c = await api('/api/pppoe/check', { method: 'POST', body: { id: rId(), name, remoteIp } }); const pr = []; if (c.nameExists) pr.push('Nama "' + name + '" SUDAH ADA'); if (c.ipExists) pr.push('IP remote dipakai "' + c.ipExists + '"'); if (pr.length) msg('⚠ ' + pr.join(' · '), 'bad'); else msg('✓ Aman — nama & IP belum dipakai.', 'ok'); }
    catch (e) { msg('Gagal cek: ' + e.message, 'bad'); }
  };
  $('#cppSave').onclick = async () => {
    const name = $('#cppName').value.trim(); if (!name) { msg('Nama wajib diisi.', 'warn'); return; }
    const remoteIp = $('#cppRemote').value.trim(); const localIp = gwFromRemote(remoteIp);
    msg('Menyimpan…', ''); const btn = $('#cppSave'); btn.disabled = true;
    try { const j = await api('/api/pppoe/create', { method: 'POST', body: { id: rId(), name, password: $('#cppPass').value, localIp, remoteIp, profile: $('#cppProf').value } }); msg('✓ Akun PPPoE "' + name + '" dibuat' + (j.demo ? ' (demo)' : '') + (localIp ? ' · gateway ' + localIp : '') + '.', 'ok'); toast('Akun PPPoE dibuat ✓'); ['cppName', 'cppPass', 'cppRemote'].forEach((k) => { const el = $('#' + k); if (el) el.value = ''; }); updGw(); }
    catch (e) { msg('✗ ' + e.message, 'bad'); }
    btn.disabled = false;
  };
}
function renderDeletePppoe() {
  const box = $('#delBox'); if (!box) return;
  const list = (cfgCache.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt');
  if (!list.length) { box.innerHTML = '<p class="hint">Tambah MikroTik dulu.</p>'; return; }
  box.innerHTML = `<div class="frm"><label>MikroTik</label><select id="delR">${list.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}${r.demo ? ' (demo)' : ''}</option>`).join('')}</select>
    <div class="row" style="margin-top:6px"><input id="delName" placeholder="cari / ketik nama akun" autocomplete="off" style="flex:1"><button class="btn" id="delLoad">🔄 Muat daftar</button></div>
    <div id="delList" class="rlist" style="margin-top:6px;max-height:260px;overflow:auto"><p class="hint">Tekan Muat daftar untuk menampilkan akun PPPoE.</p></div>
    <div id="delMsg" class="cpp-msg"></div></div>`;
  const rId = () => $('#delR').value;
  const draw = () => { const q = $('#delName').value.trim().toLowerCase(); const dl = $('#delList'); const arr = (box._secs || []).filter((s) => s.type !== 'static' && (!q || s.name.toLowerCase().includes(q) || (s.remote || '').includes(q))); dl.innerHTML = arr.length ? arr.slice(0, 300).map((s) => `<div class="ritem"><div class="grow"><b>${esc(s.name)}</b><small>${esc(s.remote || '-')}${s.profile ? ' · ' + esc(s.profile) : ''}</small></div><button class="btn sm danger" data-del="${esc(s.name)}">🗑 Hapus</button></div>`).join('') : '<p class="hint">Tidak ada akun PPPoE cocok.</p>'; dl.querySelectorAll('[data-del]').forEach((btn) => btn.onclick = () => doDel(btn.dataset.del)); };
  const load = async () => { const dl = $('#delList'); dl.innerHTML = '<p class="hint">Memuat…</p>'; try { const j = await api('/api/pppoe/list?id=' + encodeURIComponent(rId())); box._secs = j.secrets || []; draw(); } catch (e) { dl.innerHTML = '<p class="hint">Gagal: ' + esc(e.message) + '</p>'; } };
  const doDel = async (name) => { if (!confirm('HAPUS akun PPPoE "' + name + '" dari MikroTik?\nAkun & sesi aktifnya akan dihapus permanen.')) return; const m = $('#delMsg'); m.className = 'cpp-msg'; m.textContent = 'Menghapus…'; try { await api('/api/pppoe/delete', { method: 'POST', body: { id: rId(), name } }); m.className = 'cpp-msg ok'; m.textContent = '✓ Akun "' + name + '" dihapus'; toast('Akun dihapus ✓'); box._secs = (box._secs || []).filter((s) => s.name !== name); draw(); } catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; } };
  $('#delLoad').onclick = load; $('#delName').oninput = draw; $('#delR').onchange = () => { box._secs = []; draw(); };
}
function isolirScript(list, ip, port) {
  return `# ==== NMS ISOLIR REDIRECT — paste di New Terminal MikroTik ====
# Semua IP di address-list "${list}" diarahkan ke halaman isolir ${ip}:${port}
# Aman dijalankan ulang (hapus rule lama dulu, lalu buat baru).
/ip firewall nat remove [find comment="NMS-ISOLIR"]
/ip firewall filter remove [find comment="NMS-ISOLIR-ALLOW"]
/ip firewall filter remove [find comment="NMS-ISOLIR-DNS"]
/ip firewall filter remove [find comment="NMS-ISOLIR-DROP"]
/ip firewall nat add chain=dstnat src-address-list="${list}" protocol=tcp dst-port=80 action=dst-nat to-addresses=${ip} to-ports=${port} comment="NMS-ISOLIR"
/ip firewall filter add chain=forward src-address-list="${list}" dst-address=${ip} action=accept comment="NMS-ISOLIR-ALLOW"
/ip firewall filter add chain=forward src-address-list="${list}" protocol=udp dst-port=53 action=accept comment="NMS-ISOLIR-DNS"
/ip firewall filter add chain=forward src-address-list="${list}" protocol=tcp dst-port=53 action=accept comment="NMS-ISOLIR-DNS"
/ip firewall filter add chain=forward src-address-list="${list}" action=drop comment="NMS-ISOLIR-DROP"
# Selesai. Pelanggan yang di-Isolir masuk address-list di atas & diarahkan ke halaman isolir.`;
}
function isolirPageHtml(o) {
  const wa = String(o.wa || '').replace(/[^0-9]/g, '');
  const waLink = wa ? ('https://wa.me/' + (wa.startsWith('0') ? '62' + wa.slice(1) : wa)) : '#';
  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(o.title || 'Terisolir')}</title>
<style>*{box-sizing:border-box;margin:0;padding:0}body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1020;color:#e6ebff;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;padding:24px;text-align:center}
.bg{position:fixed;inset:0;overflow:hidden;z-index:0}.bg span{position:absolute;border-radius:50%;filter:blur(70px);opacity:.5}.bg span:nth-child(1){width:320px;height:320px;background:#ff4d61;top:-80px;left:-60px}.bg span:nth-child(2){width:300px;height:300px;background:#ff8c1a;bottom:-70px;right:-50px}
.box{position:relative;z-index:1;max-width:440px}.ic{font-size:70px;margin:6px 0 4px}.logo{width:76px;height:76px;margin:0 auto 16px;border-radius:20px;background:linear-gradient(135deg,#2b6bff,#00d4a6);display:grid;place-items:center;font-weight:800;font-size:23px;color:#fff;box-shadow:0 10px 30px rgba(43,107,255,.5)}
h1{font-size:26px;color:#ff8a5c;margin-bottom:12px}p{color:#c7d0ea;font-size:16px;line-height:1.6;margin-bottom:10px}.wa{display:inline-flex;align-items:center;gap:8px;margin-top:18px;padding:14px 22px;border-radius:14px;background:#25d366;color:#07310f;font-weight:800;font-size:17px;text-decoration:none}.ftr{margin-top:26px;color:#5f6c92;font-size:12px;letter-spacing:1px}</style></head>
<body><div class="bg"><span></span><span></span></div><div class="box">
<div class="logo">${esc((o.appName || 'NMS').replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'NMS')}</div>
<div class="ic">🚫</div>
<h1>${esc(o.title || 'Internet Anda Terisolir')}</h1>
<p>${esc(o.msg || '')}</p>
<p>Silakan hubungi admin untuk mengaktifkan kembali layanan Anda.</p>
<a class="wa" href="${waLink}" target="_blank" rel="noopener">💬 Hubungi Admin / Bayar</a>
<div class="ftr">${esc(o.appName || 'NMS MONITOR NETWORK')}</div>
</div></body></html>`;
}
async function renderIsolirConfig() {
  const box = $('#isoCfgBox'); if (!box) return;
  let cfg = {}; try { cfg = await api('/api/isolir/config'); } catch (e) {}
  box.innerHTML = `<div class="frm">
    <label>Nama Address-List (IP Pool Isolir)</label><input id="isoList" value="${esc(cfg.list || 'ADRESS IP POOL ISOLIR')}" autocomplete="off">
    <label>IP Akses halaman isolir (tujuan redirect)</label><input id="isoIp" value="${esc(cfg.accessIp || '')}" placeholder="mis. 192.168.1.50" autocomplete="off">
    <label>Port halaman isolir</label><input id="isoPort" type="number" value="${cfg.port || 8088}">
    <div class="row"><button class="btn pri" id="isoGen" type="button" style="flex:1">⚙️ Simpan & Buat Config</button></div>
    <div id="isoCfgMsg" class="cpp-msg"></div>
    <label style="margin-top:8px">Script MikroTik (salin → paste di New Terminal)</label>
    <textarea id="isoScript" readonly rows="11" style="width:100%;font-family:Consolas,monospace;font-size:12px;background:var(--bg2);color:var(--txt);border:1px solid var(--line);border-radius:10px;padding:10px;resize:vertical"></textarea>
    <div class="row"><button class="btn" id="isoCopy" type="button" style="flex:1">📋 Salin Script</button></div>
    <p class="hint">Cara kerja: IP pelanggan yang Anda <b>Isolir</b> otomatis masuk ke address-list di atas. Script ini mengarahkan semua trafik web mereka ke halaman isolir di IP:Port tujuan. Jalankan sekali di tiap MikroTik.</p>
  </div>`;
  const gen = () => { $('#isoScript').value = isolirScript(($('#isoList').value.trim() || 'ADRESS IP POOL ISOLIR'), ($('#isoIp').value.trim() || 'IP-SERVER'), (+$('#isoPort').value || 8088)); };
  gen();
  $('#isoGen').onclick = async () => { const m = $('#isoCfgMsg'); m.className = 'cpp-msg'; m.textContent = 'Menyimpan…'; try { const r = await api('/api/isolir/config', { method: 'POST', body: { list: $('#isoList').value.trim(), accessIp: $('#isoIp').value.trim(), port: +$('#isoPort').value } }); if (!r.ok) throw new Error(r.error || 'Gagal menyimpan'); renderIsolirList(); if (cfgCache) cfgCache.isolirList = r.list; gen(); m.className = 'cpp-msg ok'; m.textContent = '✓ Tersimpan. Salin script & paste di MikroTik.'; toast('Setelan isolir disimpan ✓'); } catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; } };
  $('#isoCopy').onclick = () => { const t = $('#isoScript'); try { navigator.clipboard.writeText(t.value); } catch (e) { try { t.select(); document.execCommand('copy'); } catch (x) {} } toast('Script disalin ✓'); };
  ['isoList', 'isoIp', 'isoPort'].forEach((id) => { const el = $('#' + id); if (el) el.oninput = gen; });
}
function renderIsolirHtml() {
  const box = $('#isoHtmlBox'); if (!box) return;
  const nm = (cfgCache && cfgCache.appName) || 'NMS MONITOR NETWORK';
  box.innerHTML = `<div class="frm">
    <label>Judul halaman</label><input id="ihTitle" value="Internet Anda Terisolir" autocomplete="off">
    <label>Pesan</label><input id="ihMsg" value="Layanan internet Anda dinonaktifkan sementara karena tagihan belum dibayar." autocomplete="off">
    <label>Nomor WhatsApp admin</label><input id="ihWa" value="0816794650" autocomplete="off">
    <div class="row"><button class="btn" id="ihPrev" type="button" style="flex:1">👁 Pratinjau</button><button class="btn pri" id="ihDl" type="button" style="flex:1">⬇ Download HTML</button></div>
    <p class="hint">Simpan file <b>isolir.html</b> ini di server/STB pada <b>IP:Port tujuan</b> (sama dengan config di atas). Halaman inilah yang dilihat pelanggan saat terisolir.</p>
  </div>`;
  const build = () => isolirPageHtml({ title: $('#ihTitle').value, msg: $('#ihMsg').value, wa: $('#ihWa').value, appName: nm });
  $('#ihDl').onclick = () => { saveText('isolir.html', 'text/html', build()); toast('isolir.html diunduh ✓'); };
  $('#ihPrev').onclick = () => previewHtml(build(), 'Pratinjau halaman isolir');
}
// alamat di address-list bisa 1 IP, subnet (/24), atau rentang (a-b)
function ipCocok(ip, addr) {
  const n = (x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x) ? x.split('.').reduce((a, b) => a * 256 + +b, 0) : NaN; const v = n(ip); if (isNaN(v)) return false; addr = String(addr || '');
  if (addr.includes('-')) { const [a, b] = addr.split('-').map(n); return v >= a && v <= b; }
  const [a, m] = addr.split('/'); const s = 2 ** (32 - (m === undefined ? 32 : +m)); return Math.floor(v / s) === Math.floor(n(a) / s);
}
function renderIsolirList() {
  const box = $('#isoBox'); if (!box) return;
  if ((cfgCache.licTier || 0) <= 0) { box.innerHTML = lockHtml('Cek Isolir'); return; }
  const list = (cfgCache.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt');
  if (!list.length) { box.innerHTML = '<p class="hint">Tambah MikroTik dulu.</p>'; return; }
  box.innerHTML = `<div class="frm"><label>MikroTik</label><select id="isoR">${list.map((r) => `<option value="${esc(r.id)}" ${r.id === S.cur ? 'selected' : ''}>${esc(r.name)}${r.demo ? ' (demo)' : ''}</option>`).join('')}</select>
    <label>Cek nama akun atau IP pelanggan</label><input id="isoSearch" placeholder="contoh: budi atau 192.168.50.20" autocomplete="off" autocapitalize="off">
    <p class="hint" style="margin-top:4px">Dicek langsung ke MikroTik: IP → Firewall → Address Lists → <b id="isoLn">…</b></p>
    <div id="isoMsg" class="cpp-msg"></div>
    <div id="isoSecrets" class="rlist" style="max-height:300px;overflow:auto"></div>
    <div class="iso-cur-head" style="display:flex;align-items:center;gap:8px"><span style="flex:1">🔒 Sedang diisolir <span id="isoN"></span></span><button class="btn sm" id="isoLoad" type="button">🔄 Muat ulang</button></div>
    <div id="isoCurrent" class="rlist" style="max-height:300px;overflow:auto"></div></div>`;
  const rId = () => $('#isoR').value, say = (t, c) => { const m = $('#isoMsg'); if (m) { m.className = 'cpp-msg ' + (c || ''); m.textContent = t; } };
  const kena = (ip) => ip && (box._iso || []).find((x) => ipCocok(ip, x.address));
  const tag = (t) => t === 'static' ? '<span class="iso-tag st">Static</span>' : t === 'pppoe' ? '<span class="iso-tag pp">PPPoE</span>' : '';
  const drawSecrets = () => {
    const q = $('#isoSearch').value.trim().toLowerCase(), dl = $('#isoSecrets'); if (!q) { dl.innerHTML = ''; return; } if (!box._secs) return;
    const arr = box._secs.filter((s) => s.name.toLowerCase().includes(q) || (s.remote || '').includes(q));
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(q) && !arr.some((s) => s.remote === q)) arr.unshift({ name: q, remote: q, type: '', ip: true });
    dl.innerHTML = arr.length ? arr.slice(0, 60).map((s) => { const ip = s.remote || '', on = kena(ip), luas = on && /[-/]/.test(on.address) && !/\/32$/.test(on.address);
      return `<div class="ritem"><div class="grow"><b>${s.ip ? 'IP ' : ''}${esc(s.name)}</b>${tag(s.type)}<small>${esc(ip || 'IP belum diketahui (offline & tanpa Remote Address)')}${s.dyn ? ' · IP dinamis' : ''}</small><small style="font-weight:800;color:${on ? '#ff7a7a' : ip ? '#45e6b0' : 'inherit'}">${on ? '🔒 TERISOLIR' + (luas ? ' (lewat ' + esc(on.address) + ')' : '') : ip ? '🟢 Tidak diisolir' : ''}</small></div>${on ? (luas ? '' : `<button class="btn sm" data-off="${esc(ip)}" data-nm="${esc(s.ip ? '' : s.name)}">🔓 Buka</button>`) : `<button class="btn sm danger" data-on="${esc(ip)}" data-nm="${esc(s.ip ? '' : s.name)}" data-dyn="${s.dyn ? 1 : ''}" ${ip ? '' : 'disabled'}>🔒 Isolir</button>`}</div>`; }).join('') : '<p class="hint">Tidak ada akun yang cocok.</p>'; bind(dl);
  };
  const drawCurrent = () => { const dl = $('#isoCurrent'), arr = box._iso || []; $('#isoN').textContent = '(' + arr.length + ')'; dl.innerHTML = arr.length ? arr.map((x) => { const ip = String(x.address).replace(/\/32$/, ''), nm = x.name || x.comment || ''; return `<div class="ritem"><div class="grow"><b>${esc(nm || '(nama tak dikenal)')}</b>${tag(x.type)}<small>${esc(ip)}</small></div><button class="btn sm" data-off="${esc(ip)}" data-nm="${esc(nm)}">🔓 Buka</button></div>`; }).join('') : '<p class="hint">Belum ada pelanggan diisolir.</p>'; bind(dl); };
  const bind = (dl) => { dl.querySelectorAll('[data-on]').forEach((b) => b.onclick = () => toggle(b.dataset.on, b.dataset.nm, true, b.dataset.dyn)); dl.querySelectorAll('[data-off]').forEach((b) => b.onclick = () => toggle(b.dataset.off, b.dataset.nm, false)); };
  let turn = 0;
  const loadAll = async (quiet) => { const me = ++turn; if (!quiet) say('Membaca address-list dari MikroTik…');
    try { const [a, c] = await Promise.all([api('/api/pppoe/list?id=' + encodeURIComponent(rId())), api('/api/pppoe/isolir?id=' + encodeURIComponent(rId()))]); if (me !== turn || !box.isConnected) return; if (a.error || c.error) throw new Error(c.error || a.error); box._secs = a.secrets || []; box._iso = c.list || []; $('#isoLn').textContent = c.name || ''; if (!quiet) say(''); drawSecrets(); drawCurrent(); }
    catch (e) { if (me !== turn || !box.isConnected) return; box._secs = null; box._iso = []; $('#isoSecrets').innerHTML = $('#isoCurrent').innerHTML = ''; $('#isoN').textContent = ''; say('✗ Gagal membaca MikroTik: ' + e.message, 'bad'); } };
  const toggle = async (ip, nm, on, dyn) => {
    const s = (nm ? '"' + nm + '" ' : '') + ip; if (!confirm(on ? 'Isolir ' + s + '?\nIP ini dimasukkan ke address-list "' + $('#isoLn').textContent + '".' + (dyn ? '\n\nPerhatian: IP akun ini dinamis. Kalau pelanggan reconnect dan IP-nya berubah, isolirnya lepas.' : '') : 'Buka isolir ' + s + '?')) return;
    say(on ? 'Mengisolir…' : 'Membuka isolir…');
    try { const j = await api('/api/pppoe/isolir', { method: 'POST', body: { id: rId(), ip, name: nm, on } }); if (!j.ok) throw new Error(j.error || 'Ditolak MikroTik'); S.keys = ''; await loadAll(true); say(on ? '✓ ' + s + ' diisolir' : '✓ Isolir ' + s + ' dibuka', 'ok'); } catch (e) { say('✗ ' + e.message, 'bad'); } };
  $('#isoLoad').onclick = () => loadAll(); $('#isoR').onchange = () => loadAll(); $('#isoSearch').oninput = drawSecrets; loadAll();
}
// Link WhatsApp: di APK dibuka lewat aplikasi WA, di browser lewat tab baru
window.openWa = function (e, url) { if (window.AndroidApp && AndroidApp.openExternal) { e.preventDefault(); AndroidApp.openExternal(url); return false; } return true; };
async function renderAbout() {
  const box = $('#aboutBox'); if (!box) return;
  let d = {}; try { d = await api('/api/license'); } catch (e) { box.innerHTML = '<p class="hint">Gagal memuat.</p>'; return; }
  const admin = cfgCache.role === 'admin';
  const lim = (n) => (n >= 99999 ? '∞' : n);
  const waUrl = 'https://wa.me/62' + String(d.dev.wa).replace(/^0/, '');
  const waOrder = (paket, harga) => waUrl + '?text=' + encodeURIComponent('Halo ' + d.dev.name + ', saya mau beli ' + paket + '.\n\nHarga: ' + harga + '\nID Aplikasi: ' + d.appId + '\nVersi: v' + (d.version || '?') + '\n\nMohon info cara pembayarannya. Terima kasih.');
  const pakai = (n, max) => `<div class="lx-use"><div><span>${n[0]}</span><b>${n[1]} / ${lim(max)}</b></div><i><u style="width:${max >= 99999 ? Math.min(100, n[1] ? 8 : 0) : Math.min(100, max ? n[1] / max * 100 : 0)}%"></u></i></div>`;
  const web = 'http://nmsmonitor.my.id';
  box.innerHTML = `
    <div class="lx-top ${d.tier > 0 ? 'on' : ''}"><div class="lx-st"><span>${d.tier > 0 ? '✅' : '🆓'}</span><div><small>Status lisensi</small><b>${esc(d.tierName)}</b></div><em>v${esc(d.version || '?')}</em></div>
      <div class="lx-uses">${pakai(['📡 MikroTik', d.counts.mik], d.mik)}${pakai(['🔆 OLT', d.counts.olt], d.olt)}</div></div>
    <div class="lx-act"><div class="lx-key">🔑</div><h3>${admin ? 'Masukkan Lisensi' : 'ID Aplikasi'}</h3>
      ${admin ? '<p>Kirim ID Aplikasi ini ke penjual, lalu masukkan kode lisensi yang Anda terima.</p>' : ''}
      <button type="button" class="lx-id" id="copyAppId" title="Ketuk untuk menyalin"><small>ID Aplikasi · ketuk untuk salin</small><b id="appIdVal">${esc(d.appId)}</b><span>📋</span></button>
      ${admin ? `<input id="licKey" placeholder="NMS-XXXXX-XXXXX-XXXXX-XXXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Kode lisensi"><button class="btn pri" type="button" id="licAct">Aktifkan Lisensi</button><div id="licMsg" class="cpp-msg"></div>` : ''}
    </div>
    ${admin ? `<div class="lx-warn" id="licBak"><b>⚠️ Perhatian: segera backup lisensi Anda</b><p>Setelah memasukkan lisensi, langsung backup di menu <b>💾 Backup</b>. Kalau server NMS error atau diinstall ulang, key lisensi Anda tidak hilang.</p><div class="lx-row"><a class="btn" href="/api/backup/data" download>⬇ Backup sekarang</a><button class="btn" type="button" id="licGoBak">Buka menu Backup</button></div></div>` : ''}
    <a class="lx-apk" href="/api/apk" download><span>📱</span><div><b>Download Aplikasi Android (APK)</b><small>Pasang di HP, lalu isi alamat server, contoh: IP-SERVER:8088. Kalau muncul "aplikasi tidak terpasang", hapus dulu APK versi lama.</small></div><em>⬇</em></a>
    <h4 class="lx-h">🛒 Beli lisensi</h4>
    <div class="lx-info"><b>ℹ️ Sebelum membeli lisensi, cek update terbaru dulu</b><p>Versi terpasang: <b>v${esc(d.version || '?')}</b>. Pembaruan bisa dicek di menu Update atau di website.</p><a class="btn" href="${web}" target="_blank" rel="noopener" onclick="return openWa(event,this.href)">🌐 nmsmonitor.my.id</a></div>
    <p class="hint">Ketuk paket untuk pesan. WhatsApp terbuka dengan pesan berisi paket, harga, dan ID Aplikasi Anda, tinggal kirim.</p>
    <div class="lx-grid">${(d.prices || []).map((p) => `<a class="lic-buy ${p.tier === d.tier ? 'cur' : ''}" href="${esc(waOrder('Lisensi ' + p.name, p.price))}" target="_blank" rel="noopener" onclick="return openWa(event,this.href)">${p.tier === d.tier ? '<i>Paket Anda</i>' : ''}<small>${esc(p.name)}</small><b>${esc(p.price)}</b><span>💬 Pesan</span></a>`).join('')}</div>
    <div class="stb-offer">
      <div class="stb-badge">PRE ORDER</div>
      <b>📦 Paket STB Armbian + Lisensi NAS Unlimited</b>
      <div class="stb-price">Rp 1.000.000</div>
      <p>STB siap pakai (Armbian) + aplikasi sudah terpasang + lisensi <b>NAS Unlimited</b> (MikroTik &amp; OLT tanpa batas). Tinggal colok & isi IP MikroTik.</p>
      <p>🛡️ <b>Fitur Zero Trust sudah terpasang</b> — remote router pelanggan dari mana saja, <b>tanpa perlu langganan IP Publik, ZeroTier, dan WireGuard</b>.</p>
      <p>🎁 <b>BONUS Billing GRATIS</b> — bisa <b>isolir otomatis</b> pelanggan menunggak, <b>tinggal colok tanpa config</b>.</p>
      <a class="btn pri" href="${esc(waOrder('PRE ORDER Paket STB Armbian + Lisensi NAS Unlimited (Zero Trust terpasang)', 'Rp 1.000.000'))}" onclick="return openWa(event,this.href)" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none">💬 Pesan Sekarang (Pre Order)</a>
    </div>
    <div class="lx-dev"><span>👨‍💻</span><div><b>${esc(d.dev.name)}</b><small>Pembuat aplikasi · FB ${esc(d.dev.fb)}</small></div><a class="btn" href="${waUrl}" target="_blank" rel="noopener" onclick="return openWa(event,this.href)">💬 ${esc(d.dev.wa)}</a></div>
    <div class="lx-ab"><b>🤖 Tentang aplikasi ini</b>
      <p>Aplikasi ini dibuat dengan bantuan <b>Copilot</b>, <b>S_AI</b>, dan <b>DeepAI</b>, dengan bahasa pemrograman <b>Python</b> &amp; <b>Node.js</b>.</p></div>
    <div class="lx-ab sec"><b>🛡️ Keamanan: terpasang di server lokal Anda sendiri</b>
      <ul><li><b>Data tetap di tempat Anda.</b> Akun, password MikroTik, dan data pelanggan disimpan di STB/PC Anda, tidak dikirim ke pembuat aplikasi.</li>
      <li><b>Wajib login.</b> Hak Admin dan Teknisi terpisah, dan menu Teknisi bisa dibatasi.</li>
      <li><b>Remote dari luar mati sejak awal.</b> Hanya aktif kalau Anda nyalakan sendiri di Zero Trust Tunneling.</li>
      <li><b>Internet hanya dipakai seperlunya,</b> misalnya cek update, Upstream Detector, dan ping server.</li></ul>
      <details><summary>🔥 Pengaturan firewall yang disarankan</summary><ol>
      <li>Ganti password bawaan Admin dan Teknisi.</li>
      <li>Jangan buka port <code>8088</code> langsung ke internet. Dari luar, pakai VPN atau Cloudflare Tunnel (HTTPS).</li>
      <li>Buat user API khusus di MikroTik, dan isi <b>Allowed Address</b> dengan IP server NMS saja.</li>
      <li>Batasi port API: <code>/ip service set api address=IP-SERVER-NMS/32</code></li>
      <li>Backup data rutin, dan simpan filenya di tempat aman karena berisi password.</li></ol></details></div>
    <details class="guide" style="margin-top:12px"><summary>📖 Cara Install Aplikasi (Armbian · CasaOS · Windows · Proxmox)</summary><div class="guide-body">
      <b>A. Armbian / STB lewat WinSCP — SATU PERINTAH (disarankan)</b>
      <ol><li>Upload file <code>NMS-FIBER-TRANS-NET.zip</code> ke <code>/root</code> (tidak perlu di-extract manual).</li>
      <li>WinSCP → menu <b>Commands → Open Terminal</b> (New Terminal).</li>
      <li>Tempel <b>satu baris</b> ini lalu Enter:<br><code>cd /root &amp;&amp; apt-get install -y unzip &amp;&amp; unzip -o NMS-FIBER-TRANS-NET*.zip &amp;&amp; cd nms-fiber-trans-net &amp;&amp; bash install.sh</code></li>
      <li>Selesai — otomatis extract, pasang Node.js, buat service auto-nyala, app jalan.</li>
      <li>Buka <code>http://IP-STB:8088</code>.</li></ol>
      <b>B. CasaOS</b>
      <ol><li>Files → upload zip di <code>/DATA</code>.</li>
      <li>Terminal CasaOS, tempel satu baris:<br><code>cd /DATA &amp;&amp; unzip -o NMS-FIBER-TRANS-NET*.zip &amp;&amp; cd nms-fiber-trans-net &amp;&amp; bash install.sh</code></li>
      <li>Buka <code>http://IP-STB:8088</code>.</li></ol>
      <b>C. Windows</b>
      <ol><li>Install <b>Node.js</b> dari nodejs.org.</li>
      <li>Dobel-klik <code>START-WINDOWS.bat</code> di folder aplikasi.</li>
      <li>Buka <code>http://localhost:8088</code>.</li></ol>
      <b>D. Proxmox (VE)</b>
      <ol><li>Buat <b>Container LXC</b> (Debian 12 / Ubuntu), start.</li>
      <li>Masuk console: di Proxmox pilih container → <b>Console</b>, atau <code>pct enter &lt;ID&gt;</code> (atau SSH ke IP container).</li>
      <li>Upload zip ke <code>/root</code>, lalu tempel di New Terminal:<br><code>cd /root &amp;&amp; apt-get update &amp;&amp; apt-get install -y unzip &amp;&amp; unzip -o NMS-FIBER-TRANS-NET*.zip &amp;&amp; cd nms-fiber-trans-net &amp;&amp; bash install.sh</code></li>
      <li>Buka <code>http://IP-CONTAINER:8088</code>.</li></ol>
      <p><b>Update:</b> menu ⚙ → Update → <b>Pasang sekarang</b> kalau ada pembaruan, atau pilih file <code>UPDATE-NMS-xxx.zip</code> (data/setelan tetap aman).</p>
      <p>Login pertama: <b>ADMIN</b> / <b>1234</b>. Semua pengaturan tersimpan di server (folder <code>data/</code>) — saat update jangan hapus folder itu. Perintah: <code>systemctl restart pppoe-monitor</code>.</p>
    </div></details>`;
  const cp = $('#copyAppId'); if (cp) cp.onclick = async () => {
    let ok = false; try { await navigator.clipboard.writeText(d.appId); ok = true; } catch (e) { // alamat http://IP: clipboard modern tidak tersedia
      const t = document.createElement('textarea'); t.value = d.appId; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select(); try { ok = document.execCommand('copy'); } catch (x) {} t.remove(); }
    toast(ok ? 'ID Aplikasi disalin ✓' : 'Gagal menyalin. Tekan lama ID-nya lalu salin manual.');
  };
  const gb = $('#licGoBak'); if (gb) gb.onclick = () => openSettings('backup');
  if (admin) { const act = $('#licAct'); if (act) act.onclick = async () => {
    const key = $('#licKey').value.trim(); const m = $('#licMsg'); if (!key) { m.className = 'cpp-msg warn'; m.textContent = 'Masukkan kode dulu.'; return; }
    m.className = 'cpp-msg'; m.textContent = 'Memeriksa…';
    try {
      const j = await api('/api/license/activate', { method: 'POST', body: { key } });
      if (!j.ok) throw new Error(j.error || 'Kode lisensi tidak valid');
      const chk = await api('/api/license').catch(() => ({ tier: 0 }));
      if (chk.tier > 0) {
        m.className = 'cpp-msg ok'; m.innerHTML = '✓ Lisensi aktif: <b>' + esc(j.tierName) + '</b>. Sekarang backup dulu, lalu tekan Selesai.'; toast('✓ Lisensi aktif: ' + j.tierName);
        const w = $('#licBak'); w.classList.add('now'); w.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (!$('#licDone')) { w.querySelector('.lx-row').insertAdjacentHTML('beforeend', '<button class="btn pri" type="button" id="licDone">✓ Selesai</button>'); $('#licDone').onclick = () => location.reload(); }
      } else {
        m.className = 'cpp-msg warn'; m.textContent = 'Lisensi tersimpan tapi status belum berubah.';
        alert('Lisensi TERSIMPAN, tapi status belum berubah.\n\nBiasanya karena aplikasi belum jalan di versi terbaru. Restart aplikasi lalu buka lagi:\n\nsystemctl restart pppoe-monitor\n\n(atau reboot STB).');
      }
    } catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; alert('Lisensi GAGAL: ' + e.message + '\n\nPastikan KEY dibuat untuk ID Aplikasi yang sama persis dengan yang tampil di menu ini. Tekan "Salin ID Aplikasi" lalu kirim ke penjual (SODIK GAGEGO) untuk dibuatkan KEY.'); }
  }; }
}
function wireSetTabs() {
  renderNotif();
  const bar = $('#setTabs'); if (!bar) return;
  const mb = document.getElementById('mBody');
  // Tombol "kembali ke menu" — hanya tampil di HP saat isi dibuka lebar penuh
  if (mb) {
    mb.classList.remove('detail'); // buka pengaturan selalu mulai dari daftar menu
    let back = mb.querySelector('.set-back');
    if (!back) { back = document.createElement('button'); back.className = 'set-back'; mb.insertBefore(back, mb.firstChild); }
    back.innerHTML = '‹ Menu';
    back.onclick = () => { mb.classList.remove('detail'); const sb = document.querySelector('.sheet-body'); if (sb) sb.scrollTop = 0; };
  }
  bar.onclick = (e) => {
    const b = e.target.closest('.set-tab'); if (!b) return;
    const id = b.dataset.pane;
    bar.querySelectorAll('.set-tab').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('#mBody .set-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === id));
    if (mb) { mb.classList.add('detail'); const bk = mb.querySelector('.set-back'); if (bk) bk.innerHTML = '‹ Menu · <b>' + b.textContent.trim() + '</b>'; }
    const body = document.querySelector('.sheet-body'); if (body) body.scrollTop = 0;
  };
}
async function renderBackup() {
  const box = $('#bakBox'); if (!box) return;
  let d = {}; try { d = await api('/api/mtbackup'); } catch (e) { box.innerHTML = '<p class="hint">Gagal memuat.</p>'; return; }
  const fmtAt = (ms) => { if (!ms) return '-'; const x = new Date(ms); return x.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const kb = (n) => n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
  const bks = d.backups || [];
  const allR = d.allRouters || [];
  const sel = Array.isArray(d.routers) ? d.routers : null; // null = semua
  const isSel = (id) => sel === null || sel.includes(id);
  box.innerHTML = `
    <p class="hint">Backup konfigurasi (.rsc) ditarik dari MikroTik via API lalu diunduh lewat FTP. <b>User & password diambil otomatis dari setelan tiap MikroTik</b> — tidak perlu isi lagi. Pastikan user API MikroTik punya hak: read, ftp, sensitive, policy.</p>
    <label class="lbl" style="display:block;margin-top:10px">Pilih MikroTik yang dibackup</label>
    <div class="rlist" style="margin-top:4px">${allR.length ? allR.map((r) => `<label class="ritem" style="cursor:pointer"><input type="checkbox" class="bakR" value="${esc(r.id)}" ${isSel(r.id) ? 'checked' : ''} style="margin-right:10px"><div class="grow"><b>${esc(r.name)}</b>${r.hasCred ? '' : '<small style="color:#ff8a9a">user API belum diisi</small>'}</div></label>`).join('') : '<p class="hint">Belum ada MikroTik asli ditambahkan.</p>'}</div>
    <div class="row" style="margin-top:10px">
      <label class="lbl" style="flex:1">Frekuensi<select id="bakFreq" style="width:100%"><option value="daily" ${d.freq !== 'weekly' ? 'selected' : ''}>Harian</option><option value="weekly" ${d.freq === 'weekly' ? 'selected' : ''}>Mingguan (tiap Minggu)</option></select></label>
      <label class="lbl" style="flex:1">Jam<input id="bakTime" type="time" value="${esc(d.time || '02:00')}" style="width:100%"></label>
    </div>
    <div class="row" style="margin-top:6px">
      <label class="lbl" style="flex:1">Port FTP<input id="bakPort" type="number" value="${esc(String(d.ftpPort || 21))}" style="width:100%"></label>
      <label class="lbl" style="flex:1">Simpan terakhir (per router)<input id="bakKeep" type="number" value="${esc(String(d.keep || 7))}" style="width:100%"></label>
    </div>
    <label class="lbl" style="display:flex;align-items:center;gap:8px;margin-top:10px"><input type="checkbox" id="bakEn" ${d.enabled ? 'checked' : ''}> Aktifkan backup otomatis terjadwal</label>
    <div class="row" style="margin-top:10px"><button class="btn pri" id="bakSave" style="flex:1">💾 Simpan</button><button class="btn" id="bakRun" style="flex:1" ${d.running ? 'disabled' : ''}>${d.running ? '⏳ Berjalan…' : '▶ Backup sekarang'}</button></div>
    <label class="lbl" style="display:block;margin-top:14px">Hasil backup</label>
    <div class="rlist" style="margin-top:4px;max-height:260px;overflow:auto">${bks.length ? bks.map((b) => `<div class="ritem"><div class="grow"><b>${esc(b.file)}</b><small>${fmtAt(b.at)} • ${kb(b.size)}</small></div><a class="btn sm" href="/api/mtbackup/file?f=${encodeURIComponent(b.router + '/' + b.file)}" download>⬇</a><button class="btn sm" data-bdel="${esc(b.router + '/' + b.file)}">🗑</button></div>`).join('') : '<p class="hint">Belum ada file backup. Centang MikroTik lalu tekan “Backup sekarang”.</p>'}</div>
    ${(d.log && d.log.length) ? '<label class="lbl" style="display:block;margin-top:12px">Log</label><div class="rlist" style="max-height:150px;overflow:auto">' + d.log.map((l) => `<div class="ritem"><small>${fmtAt(l.at)} — ${esc(l.msg)}</small></div>`).join('') + '</div>' : ''}`;
  const pickedRouters = () => { const all = [...box.querySelectorAll('.bakR')]; const on = all.filter((c) => c.checked).map((c) => c.value); return (on.length === all.length) ? null : on; };
  $('#bakSave').onclick = async () => {
    const body = { enabled: $('#bakEn').checked, freq: $('#bakFreq').value, time: $('#bakTime').value, keep: +$('#bakKeep').value, ftpPort: +$('#bakPort').value, routers: pickedRouters() };
    try { await api('/api/mtbackup/config', { method: 'POST', body }); toast('Pengaturan backup disimpan ✓'); renderBackup(); } catch (e) { toast('Gagal: ' + e.message); }
  };
  $('#bakRun').onclick = async () => {
    const picked = [...box.querySelectorAll('.bakR:checked')].map((c) => c.value);
    if (!picked.length) { toast('Centang minimal satu MikroTik'); return; }
    toast('Menjalankan backup… (bisa beberapa detik)'); $('#bakRun').disabled = true; $('#bakRun').textContent = '⏳ Berjalan…';
    try { const r = await api('/api/mtbackup/run', { method: 'POST', body: { ids: picked } }); const ok = (r.results || []).filter((x) => x.ok).length, gagal = (r.results || []).filter((x) => !x.ok); toast(gagal.length ? ('Selesai: ' + ok + ' ok, ' + gagal.length + ' gagal') : ('Backup selesai: ' + ok + ' router ✓')); if (gagal.length) alert('Gagal:\n' + gagal.map((x) => '• ' + x.routerName + ': ' + x.error).join('\n')); }
    catch (e) { toast('Gagal: ' + e.message); }
    renderBackup();
  };
  box.querySelectorAll('[data-bdel]').forEach((btn) => { btn.onclick = async () => { if (!confirm('Hapus file backup ini?')) return; try { await api('/api/mtbackup/delete', { method: 'POST', body: { f: btn.dataset.bdel } }); renderBackup(); } catch (e) { toast('Gagal'); } }; });
}
function renderDataBackup() {
  const btn = $('#restoreBtn'); if (!btn) return;
  btn.onclick = async () => {
    const fi = $('#restoreFile'); const m = $('#restoreMsg'); const f = fi && fi.files[0];
    if (!f) { m.className = 'cpp-msg warn'; m.textContent = 'Pilih file backup (.json) dulu.'; return; }
    if (!confirm('Restore akan MENIMPA semua setelan sekarang & merestart aplikasi. Lanjut?')) return;
    m.className = 'cpp-msg'; m.textContent = 'Mengunggah & restore…';
    try { const txt = await f.text(); const r = await fetch('/api/restore/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: txt }); const j = await r.json().catch(() => ({})); if (r.ok) { m.className = 'cpp-msg ok'; m.textContent = '✓ Restore berhasil. Aplikasi restart…'; toast('Restore berhasil ✓'); setTimeout(() => location.reload(), 2800); } else { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + (j.error || 'gagal'); } } catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; }
  };
}
async function renderUpdate() {
  const box = $('#updBox'); if (!box) return;
  let info = {}; try { info = await api('/api/update/info'); } catch (e) { box.innerHTML = '<p class="hint">Gagal memuat info update.</p>'; return; }
  const bks = info.backups || [];
  const fmtAt = (ms) => { if (!ms) return '-'; const d = new Date(ms); return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  box.innerHTML = `
    <div class="ou" id="ouBox"></div>
    <div class="upd-warn"><b>⚠️ Backup data dulu sebelum update!</b><p>Buka menu <b>💾 Backup → Download Backup Data</b>, atau tekan tombol ini. Simpan filenya di HP/PC.</p><a class="btn" href="/api/backup/data" download>⬇ Backup data sekarang</a><label class="chk"><input type="checkbox" id="updOk"> Saya sudah backup data</label></div>
    <button class="btn pri" type="button" id="ouGo" hidden></button>
    <details class="gr-set" style="margin-top:12px"><summary>📁 Pasang manual dari file .zip</summary><div style="padding-bottom:12px"><div class="row" style="margin-top:4px"><input type="file" id="updFile" accept=".zip,application/zip" style="flex:1"><button class="btn pri" id="updApply" disabled>⬆ Pasang</button></div></div></details>
    <p class="hint">Pengaturan Anda (MikroTik, OLT, akun, widget, catatan) aman — tidak ikut tertimpa. Versi lama dibackup otomatis untuk jaga-jaga.</p>
    <div class="row" style="margin-top:10px"><button class="btn" id="sysRestart" style="flex:1">🔁 Restart Aplikasi</button></div>
    <label class="lbl" style="display:block;margin-top:14px">Kembali ke versi sebelumnya (jika update error)</label>
    <div class="rlist" style="margin-top:4px">${bks.length ? bks.map((b) => `<div class="ritem"><div class="grow"><b>v${esc(b.replacedVersion)}</b><small>${fmtAt(b.at)} • ${b.count} file</small></div><button class="btn sm" data-rb="${esc(b.id)}">Pulihkan</button></div>`).join('') : '<p class="hint">Belum ada backup. Backup dibuat otomatis setiap kali Anda memasang update.</p>'}</div>`;
  $('#updOk').onchange = (e) => { $('#updApply').disabled = $('#ouGo').disabled = !e.target.checked; };
  $('#ouGo').disabled = true; onlineBox(info.version, false);
  $('#updApply').onclick = () => { const f = $('#updFile').files[0]; if (!f) { toast('Pilih file .zip dulu'); return; } if (!/\.zip$/i.test(f.name)) { toast('File harus .zip'); return; } if (!confirm('Pasang update dari "' + f.name + '"? Aplikasi akan restart setelah terpasang.')) return; doUpdate(f); };
  $('#sysRestart').onclick = () => { if (!confirm('Restart aplikasi sekarang?')) return; fetch('/api/restart', { method: 'POST' }).then(() => waitRestart('Aplikasi sedang restart…')).catch(() => waitRestart('Aplikasi sedang restart…')); };
  box.querySelectorAll('[data-rb]').forEach((btn) => { btn.onclick = () => { if (!confirm('Kembalikan ke versi v' + (bks.find((x) => x.id === btn.dataset.rb) || {}).replacedVersion + '? Aplikasi akan restart.')) return; doRollback(btn.dataset.rb); }; });
}
// cek update di website resmi
async function onlineBox(ver, force) {
  const box = $('#ouBox'), go = $('#ouGo'); if (!box) return; go.hidden = true;
  box.className = 'ou'; box.innerHTML = `<div class="ou-h"><span>🔄</span><div><small>Versi terpasang</small><b>v${esc(ver || '?')}</b></div></div><p class="hint">Memeriksa pembaruan…</p>`;
  let d; try { d = await api('/api/update/check' + (force ? '?force=1' : '')); } catch (e) { d = { error: e.message }; } if (!box.isConnected) return;
  verChip(d); const site = String(d.site || '').replace(/^https?:\/\//, '');
  box.className = 'ou ' + (d.available ? 'new' : d.error ? 'bad' : 'ok');
  box.innerHTML = `<div class="ou-h"><span>${d.available ? '🚀' : d.error ? '⚠️' : '✅'}</span><div><small>Versi terpasang v${esc(ver || '?')}</small><b>${d.available ? 'Pembaruan v' + esc(d.latest) + ' tersedia' : d.error ? 'Tidak bisa memeriksa pembaruan' : 'Sudah versi terbaru'}</b></div><button class="btn sm" type="button" id="ouChk">Cek lagi</button></div>
    ${d.error ? `<p class="hint">${esc(d.error)}</p>` : ''}${d.available && d.notes ? `<div class="ou-n">${esc(d.notes)}</div>` : ''}<p class="hint">Sumber: ${esc(site)}${d.available && d.size ? ' · ' + fmtBytes(d.size) : ''}</p>`;
  $('#ouChk').onclick = () => onlineBox(ver, true);
  if (d.available && !d.error) { go.hidden = false; go.textContent = '⬆ Pasang v' + d.latest + ' sekarang';
    go.onclick = async () => { if (!confirm('Pasang update v' + d.latest + '? Aplikasi akan restart.')) return; go.disabled = true; go.textContent = '⏳ Mengunduh & memasang…'; let j; try { j = await api('/api/update/online', { method: 'POST', body: {} }); } catch (e) { j = { error: e.message }; }
      if (j.ok) return waitRestart('Update v' + j.version + ' terpasang. Aplikasi restart…'); if (!j.demo) toast(j.error || 'Gagal'); go.disabled = !$('#updOk').checked; go.textContent = '⬆ Pasang v' + d.latest + ' sekarang'; }; }
}
// versi di samping tanggal; menyala kalau ada pembaruan
function verChip(d) {
  const c = $('#verChip'); if (!c || !d) return; const v = d.current || c.dataset.v; if (!v) return; c.dataset.v = v; c.hidden = false;
  c.classList.toggle('new', !!d.available); c.textContent = d.available ? '🚀 v' + v + ' → v' + d.latest : 'v' + v; c.title = d.available ? 'Ada pembaruan. Klik untuk memasang.' : 'Versi aplikasi';
  c.onclick = S.role === 'viewer' ? null : () => openSettings('update');
}
async function verStart() {
  try { const l = await api('/api/license'); verChip({ current: l.version }); } catch (e) {}
  if (S.role === 'viewer') return; const cek = async () => { try { const d = await api('/api/update/check'); if (!d.error) verChip(d); } catch (e) {} }; setTimeout(cek, 2500); setInterval(cek, 3600e3);
}
async function doUpdate(file) {
  toast('Mengunggah & memasang update…');
  try {
    const r = await fetch('/api/update', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file });
    const j = await r.json();
    if (!j.ok) { toast(j.error || 'Gagal memasang update'); return; }
    waitRestart('Update terpasang (' + j.changed + ' file). Aplikasi restart…');
  } catch (e) { toast('Gagal mengunggah: ' + e.message); }
}
async function doRollback(id) {
  try {
    const r = await fetch('/api/update/rollback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    const j = await r.json();
    if (!j.ok) { toast(j.error || 'Gagal'); return; }
    waitRestart('Mengembalikan versi… Aplikasi restart…');
  } catch (e) { toast('Gagal: ' + e.message); }
}
function waitRestart(msg) {
  try { $('#modal').hidden = true; } catch (e) {}
  let ov = document.getElementById('restartOv');
  if (!ov) { ov = document.createElement('div'); ov.id = 'restartOv'; ov.className = 'restart-ov'; document.body.appendChild(ov); }
  ov.innerHTML = `<div class="ro-box"><div class="ro-spin"></div><p>${esc(msg)}</p><small>Tunggu sebentar, halaman dimuat ulang otomatis…</small></div>`;
  ov.style.display = 'flex';
  let tries = 0;
  const poll = () => { tries++; fetch('/api/me', { cache: 'no-store' }).then(() => location.reload()).catch(() => { if (tries < 90) setTimeout(poll, 1000); else ov.innerHTML = '<div class="ro-box"><p>Masih memulai ulang…</p><button class="btn pri" onclick="location.reload()">Muat ulang sekarang</button></div>'; }); };
  setTimeout(poll, 3500);
}
function renderRemote() {
  const box = $('#rmBox'); if (!box) return;
  if ((cfgCache.licTier || 0) <= 0) {
    box.innerHTML = `<label class="chk" style="opacity:.6"><input type="checkbox" disabled> 🔒 Remote dari <b>luar jaringan</b></label>
      <p class="hint">Khusus pengguna <b>lisensi berbayar</b>. Versi Free tetap bisa <b>Buka Router</b> selama HP satu jaringan (IP lokal).</p>
      <button class="btn pri" type="button" onclick="openAbout()">Lihat paket lisensi</button>`;
    return;
  }
  const on = !!cfgCache.remoteEnabled;
  box.innerHTML = `<label class="chk"><input type="checkbox" id="rmOn" ${on ? 'checked' : ''}> Remote dari <b>luar jaringan</b>: <b id="rmSt"></b></label>
    <p class="hint"><b>OFF</b> = Buka Router pakai IP lokal, HP harus satu jaringan.<br><b>ON</b> = Buka Router bisa juga lewat internet/GSM.</p>
    <label class="lbl">Subdomain khusus remote</label>
    <div class="row" style="margin-top:4px"><input id="rmUrl" placeholder="https://remote.domainanda.com" value="${esc(cfgCache.remoteUrl || '')}" autocapitalize="off" autocomplete="off" style="flex:1;min-width:0;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg2);color:var(--txt);font-size:15px"><button class="btn pri" id="rmSave">Simpan</button></div>
    <p class="hint">Di Cloudflare Tunnel, tambah hostname ini dengan service <b>http://localhost:8088</b> (sama dengan NMS). Akun Teknisi hanya bisa remote kalau dicentang <b>Remote Router</b> di menu Akun.</p>`;
  const chk = box.querySelector('#rmOn');
  const label = () => { const t = $('#rmSt'); t.textContent = chk.checked ? 'ON' : 'OFF'; t.style.color = chk.checked ? '#5ef2c0' : '#ff8a9a'; }; label();
  const save = async () => {
    const j = await api('/api/config/remote', { method: 'POST', body: { enabled: chk.checked, url: $('#rmUrl').value.trim() } });
    if (j.ok) { toast(j.enabled ? 'Remote luar jaringan ON ✓' : 'Remote luar jaringan OFF — pakai IP lokal'); cfgCache = await api('/api/config'); renderRemote(); if (S.data) S.data.remote = j.enabled && !!j.url; }
    else { toast(j.error || 'Gagal'); chk.checked = !!cfgCache.remoteEnabled; label(); }
  };
  chk.onchange = () => { label(); save(); };
  box.querySelector('#rmSave').onclick = save;
}
let _qrLoad = null;
function loadQR() {
  if (window.qrcode) return Promise.resolve();
  if (_qrLoad) return _qrLoad;
  _qrLoad = new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/qrcode.js'; s.onload = () => res(); s.onerror = () => { _qrLoad = null; rej(new Error('qr')); }; document.head.appendChild(s); });
  return _qrLoad;
}
async function render2FA() {
  const box = $('#tfaBox'); if (!box) return;
  let st = {}; try { st = await api('/api/2fa/status'); } catch (e) { box.innerHTML = '<p class="hint">Gagal memuat status 2FA.</p>'; return; }
  if (st.enabled) {
    box.innerHTML = `<p class="hint" style="color:#46f0b0">✔ <b>2FA AKTIF.</b> Login admin wajib password <b>+ kode 6 digit</b> dari Google Authenticator. Walau password bocor, tanpa HP Anda tak bisa masuk.</p>
      <label>Masukkan kode 6 digit yang aktif untuk menonaktifkan</label>
      <input id="tfaOff" inputmode="numeric" maxlength="6" placeholder="000000" style="width:100%;text-align:center;letter-spacing:4px;font-size:17px">
      <div class="row"><button class="btn red" type="button" id="tfaDisBtn">Nonaktifkan 2FA</button></div>
      <div id="tfaMsg" class="cpp-msg"></div>`;
    $('#tfaDisBtn').onclick = async () => {
      const m = $('#tfaMsg'); m.className = 'cpp-msg'; m.textContent = 'Memproses…';
      try { await api('/api/2fa/disable', { method: 'POST', body: { otp: ($('#tfaOff').value || '').trim() } }); toast('2FA dinonaktifkan'); render2FA(); }
      catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; }
    };
    return;
  }
  box.innerHTML = `<p class="hint">Keamanan tambahan untuk <b>login admin</b>: selain password, diminta kode 6 digit yang berganti tiap 30 detik dari HP Anda.</p>
    <ol style="margin:6px 0 2px 18px;padding:0;font-size:12.5px;line-height:1.7">
      <li>Pasang aplikasi <b>Google Authenticator</b> (atau Authy) di HP.</li>
      <li>Tekan <b>①&nbsp;Buat Kunci</b> di bawah — muncul <b>QR code</b>.</li>
      <li>Di HP: buka Authenticator → <b>＋</b> → <b>Scan a QR code</b> → arahkan kamera ke QR di layar.</li>
      <li>Ketik 6 digit yang muncul di aplikasi ke kolom ② lalu tekan <b>③ Aktifkan</b>.</li>
    </ol>
    <p class="hint" style="font-size:11.5px">QR dibuat di dalam aplikasi (offline, aman — kunci tak dikirim ke mana pun). Tak bisa scan? Pakai kunci manual di bawah QR.</p>
    <div class="row"><button class="btn pri" type="button" id="tfaStart">① Buat Kunci</button></div>
    <div id="tfaSetup" hidden>
      <div style="text-align:center;margin:10px 0"><div id="tfaQR" style="display:inline-block;background:#fff;padding:10px;border-radius:12px;line-height:0"></div></div>
      <details style="margin:6px 0"><summary style="cursor:pointer;font-size:12.5px;color:var(--mut,#93a4c2)">Tidak bisa scan? Ketik kunci manual</summary>
        <div style="background:var(--bg2,#0a0f1a);border:1px solid var(--line);border-radius:10px;padding:10px;text-align:center;margin:8px 0">
          <small class="hint">KUNCI RAHASIA (Authenticator → Enter a setup key, Time based):</small><br>
          <b id="tfaSecret" style="font-family:monospace;letter-spacing:2px;color:#46f0b0;word-break:break-all;font-size:15px"></b>
          <div style="margin-top:6px"><button class="btn sm" type="button" id="tfaCopy">📋 Salin kunci</button></div>
        </div>
      </details>
      <label>② Ketik 6 digit dari Google Authenticator</label>
      <input id="tfaOtp" inputmode="numeric" maxlength="6" placeholder="000000" style="width:100%;text-align:center;letter-spacing:4px;font-size:17px">
      <div class="row"><button class="btn pri" type="button" id="tfaEnable">③ Aktifkan 2FA</button></div>
    </div>
    <div id="tfaMsg" class="cpp-msg"></div>`;
  $('#tfaStart').onclick = async () => {
    const m = $('#tfaMsg'); m.className = 'cpp-msg'; m.textContent = 'Membuat kunci…';
    try {
      const j = await api('/api/2fa/setup', { method: 'POST' });
      $('#tfaSecret').textContent = j.secret; $('#tfaSetup').hidden = false; $('#tfaStart').hidden = true; m.textContent = '';
      try { await loadQR(); const qr = qrcode(0, 'M'); qr.addData(j.uri); qr.make(); $('#tfaQR').innerHTML = qr.createImgTag(5, 2); }
      catch (e2) { $('#tfaQR').closest('div').innerHTML = '<p class="hint" style="font-size:11.5px">QR gagal dimuat — pakai kunci manual di bawah.</p>'; const d = $('#tfaBox').querySelector('details'); if (d) d.open = true; }
      $('#tfaOtp').focus();
    }
    catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; }
  };
  $('#tfaCopy').onclick = () => { const s = $('#tfaSecret').textContent; try { navigator.clipboard.writeText(s); } catch (e) {} toast('Kunci disalin'); };
  $('#tfaEnable').onclick = async () => {
    const m = $('#tfaMsg'); m.className = 'cpp-msg'; m.textContent = 'Memverifikasi…';
    try { await api('/api/2fa/enable', { method: 'POST', body: { otp: ($('#tfaOtp').value || '').trim() } }); toast('2FA aktif ✓'); render2FA(); }
    catch (e) { m.className = 'cpp-msg bad'; m.textContent = '✗ ' + e.message; }
  };
}
async function renderCmtSync() {
  const box = $('#csBox'); if (!box) return; let d; try { d = await api('/api/cmtsync'); } catch (e) { d = { error: e.message }; } if (d.error) { box.innerHTML = `<p class="hint">${esc(d.error)}</p>`; return; }
  box.innerHTML = `<label class="chk"><input type="checkbox" id="csOn" ${d.on ? 'checked' : ''}> <b>Simpan maps, alamat, dan catatan di komentar PPPoE</b></label>
    <p class="hint">Diisi di Billing, muncul di NMS. Diisi di NMS, terbaca di Billing. User API MikroTik perlu izin <b>write</b>. Bentuk komentarnya:</p>
    <pre class="cs-ex">MAPS: -6.123456,106.789012\nALAMAT: Jl. Melati 5 RT 02\nCATATAN: rumah cat hijau</pre>
    <p class="hint">Teks lain di komentar tidak diubah.</p>
    ${d.on ? d.routers.map((r) => `<div class="ritem"><div class="grow"><b>${esc(r.name)}</b><small>${r.filled} akun sudah terisi di komentar${r.left ? ` • ${r.left} data lama belum dikirim` : ''}</small></div>${r.left ? `<button class="btn sm pri" data-cs="${esc(r.id)}" data-n="${r.left}">Kirim ${r.left}</button>` : ''}</div>`).join('') : ''}<div id="csMsg" class="cpp-msg"></div>`;
  $('#csOn').onchange = async (e) => { const j = await api('/api/cmtsync', { method: 'POST', body: { on: e.target.checked } }); if (j.ok) { cfgCache.cmtSync = e.target.checked; toast(e.target.checked ? 'Sinkron aktif' : 'Sinkron dimatikan'); } else toast(j.error || 'Gagal'); renderCmtSync(); };
  box.querySelectorAll('[data-cs]').forEach((b) => b.onclick = async () => {
    if (!confirm(`Tulis maps & catatan ${b.dataset.n} akun ke komentar PPPoE di MikroTik? Teks komentar yang sudah ada tidak dihapus. Sebaiknya backup MikroTik dulu.`)) return;
    b.disabled = true; let n = 0, gagal = [], j; const m = $('#csMsg');
    do { m.className = 'cpp-msg'; m.textContent = `Mengirim… ${n} akun selesai`; j = await api('/api/cmtsync', { method: 'POST', body: { id: b.dataset.cs } }); n += j.done || 0; gagal = gagal.concat(j.gagal || []); } while (j.ok && j.left && (j.done || (j.gagal || []).length));
    await renderCmtSync(); const x = $('#csMsg'); if (!x) return; x.className = 'cpp-msg ' + (j.ok ? (gagal.length ? 'warn' : 'ok') : 'bad'); x.textContent = j.ok ? `✓ ${n} akun terkirim` + (gagal.length ? `. Dilewati: ${gagal.slice(0, 10).join(', ')}${gagal.length > 10 ? ' …' : ''}` : '') : `✗ ${j.error}` + (n ? ` (${n} akun sudah terkirim)` : ''); S.keys = '';
  });
}
function renderMacSync() {
  const box = $('#msBox'); if (!box) return; const m = cfgCache.macSync || { enabled: true, trimEnd: 2, trimFront: 0 };
  box.innerHTML = `<label class="chk"><input type="checkbox" id="msEn" ${m.enabled !== false ? 'checked' : ''}> Tempel <b>redaman OLT</b> ke kartu PPPoE</label>
    <div class="two" style="margin-top:8px"><div><label>Buang digit belakang MAC</label><input id="msTE" type="number" min="0" max="10" value="${m.trimEnd != null ? m.trimEnd : 2}"></div><div><label>Buang digit depan MAC</label><input id="msTF" type="number" min="0" max="10" value="${m.trimFront != null ? m.trimFront : 0}"></div></div>
    <div class="row"><button class="btn pri" id="msSave">💾 Simpan</button></div>
    <p class="hint">MAC ONU (dari OLT, OID <b>SN</b>) dan MAC PPPoE (caller-id) biasanya beda di <b>byte terakhir</b> → buang <b>2 digit belakang</b>. Sisa MAC yang sama = pelanggan yang sama, redaman otomatis muncul di kartu PPPoE-nya. Syarat: OLT & MikroTik sama-sama ditambahkan, dan OID SN ONU berisi MAC.</p>`;
  box.querySelector('#msSave').onclick = async () => { const j = await api('/api/config/macsync', { method: 'POST', body: { enabled: $('#msEn').checked, trimEnd: +$('#msTE').value, trimFront: +$('#msTF').value } }); if (j.ok) { toast('Sinkron MAC disimpan'); cfgCache = await api('/api/config'); S.keys = ''; } else toast(j.error || 'Gagal'); };
}
function renderPingServers() {
  const box = $('#psBox'); if (!box) return; const list = cfgCache.pingServers || [];
  box.innerHTML = `<div id="psList">${list.map((s, i) => psRow(s, i)).join('')}</div><button class="btn sm" id="psAdd">＋ Tambah server</button><div class="row"><button class="btn pri" id="psSave">💾 Simpan server ping</button></div><p class="hint">Server yang diping di widget "Ping Internet" (maks 8). Diping dari MikroTik tiap 5 detik.</p>`;
  box.querySelector('#psAdd').onclick = () => { box.querySelector('#psList').insertAdjacentHTML('beforeend', psRow({ host: '', name: '' }, Date.now())); };
  box.querySelector('#psList').addEventListener('click', (e) => { if (e.target.closest('.psdel')) e.target.closest('.psrow').remove(); });
  box.querySelector('#psSave').onclick = async () => {
    const servers = [...box.querySelectorAll('.psrow')].map((r) => ({ host: r.querySelector('.psh').value.trim(), name: r.querySelector('.psn').value.trim() })).filter((s) => s.host);
    const j = await api('/api/config/pingservers', { method: 'POST', body: { servers } }); if (j.ok) { toast('Server ping disimpan'); cfgCache = await api('/api/config'); } else toast(j.error || 'Gagal');
  };
}
function psRow(s, i) { return `<div class="psrow"><input class="psh" placeholder="host/domain/IP" value="${esc(s.host)}"><input class="psn" placeholder="nama" value="${esc(s.name)}"><button class="psdel" title="Hapus">✕</button></div>`; }
function upCfgRow(t) { return `<div class="psrow"><input class="uph" placeholder="IP / domain (mis. 8.8.8.8)" value="${esc((t && t.host) || '')}" autocapitalize="off"><input class="upl" placeholder="nama (mis. Google DNS)" value="${esc((t && t.label) || '')}"><button class="psdel" title="Hapus">✕</button></div>`; }
function renderUptimeCfg() {
  const box = $('#upBox'); if (!box) return; const admin = cfgCache.role === 'admin'; const list = cfgCache.uptimeTargets || [];
  if (!admin) { box.innerHTML = '<p class="hint">Hanya admin yang bisa mengatur target uptime.</p>'; return; }
  box.innerHTML = `<div id="upList">${(list.length ? list : []).map(upCfgRow).join('')}</div>
    <button class="btn sm" id="upAdd">＋ Tambah target</button>
    <div class="row"><button class="btn pri" id="upSave">💾 Simpan target</button><button class="btn" id="upReset">↺ Reset %</button></div>
    <p class="hint">Server NMS ping tiap target terus-menerus (tiap 20 detik) dan menghitung <b>% uptime</b>. Tampil di widget <b>Uptime (Ping 24/7)</b> di dashboard. Maks 10. Pakai ICMP, otomatis coba TCP 443/80 bila ICMP diblok.</p>`;
  const listEl = box.querySelector('#upList');
  box.querySelector('#upAdd').onclick = () => { if (listEl.querySelectorAll('.psrow').length >= 10) return toast('Maksimal 10 target'); listEl.insertAdjacentHTML('beforeend', upCfgRow(null)); };
  listEl.addEventListener('click', (e) => { if (e.target.closest('.psdel')) e.target.closest('.psrow').remove(); });
  box.querySelector('#upSave').onclick = async () => {
    const targets = [...listEl.querySelectorAll('.psrow')].map((r) => ({ host: r.querySelector('.uph').value.trim(), label: r.querySelector('.upl').value.trim() })).filter((t) => t.host);
    const j = await api('/api/uptime', { method: 'POST', body: { targets } }); if (j.ok) { toast('Target uptime disimpan ✓'); cfgCache = await api('/api/config'); refreshUptime(); const us = $('#upSet'); if (us) { us.open = false; renderUptimeCfg(); renderUptime(); } } else if (!j.demo) toast(j.error || 'Gagal');
  };
  box.querySelector('#upReset').onclick = async () => { if (!confirm('Reset semua persentase uptime ke 0?')) return; const j = await api('/api/uptime/reset', { method: 'POST', body: {} }); if (j.ok) { toast('Persentase direset'); refreshUptime(); } };
}
function renderBwCfg() {
  const box = $('#bwBox'); if (!box) return; const admin = cfgCache.role === 'admin';
  if (!admin) { box.innerHTML = '<p class="hint">Hanya admin yang bisa mengatur monitor bandwidth.</p>'; return; }
  const routers = (S.routers || []).filter((r) => (r.kind || 'mikrotik') !== 'olt');
  if (!routers.length) { box.innerHTML = '<p class="hint">Tambah MikroTik dulu.</p>'; return; }
  const list = cfgCache.bwIfaces || [];
  const rowHtml = (t) => { const id = 'bwdl' + Math.random().toString(36).slice(2, 7); return `<div class="psrow bwcfg"><select class="bwR">${routers.map((r) => `<option value="${esc(r.id)}" ${t && t.routerId === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select><input class="bwN" list="${id}" placeholder="interface (mis. ether1)" value="${esc((t && t.name) || '')}" autocapitalize="off"><datalist id="${id}"></datalist><input class="bwL" placeholder="nama (opsional)" value="${esc((t && t.label) || '')}"><button class="psdel" title="Hapus">✕</button></div>`; };
  box.innerHTML = `<div id="bwList">${(list.length ? list : []).map(rowHtml).join('')}</div><button class="btn sm" id="bwAdd">＋ Tambah interface</button><div class="row"><button class="btn pri" id="bwSave">💾 Simpan</button></div><p class="hint">Pantau pemakaian bandwidth <b>real-time</b> hingga 5 interface MikroTik di widget <b>Monitor Bandwidth</b>. Pilih MikroTik → interface-nya (bisa beda MikroTik tiap baris).</p>`;
  const listEl = box.querySelector('#bwList');
  const loadIf = async (rowEl) => { const rid = rowEl.querySelector('.bwR').value; const dl = rowEl.querySelector('datalist'); try { const j = await api('/api/interfaces', { method: 'POST', body: { id: rid } }); if (j.ok) dl.innerHTML = (j.interfaces || []).map((i) => `<option value="${esc(i.name)}">${esc(i.type)}${i.running ? ' • running' : ''}</option>`).join(''); } catch (e) {} };
  listEl.querySelectorAll('.bwcfg').forEach(loadIf);
  listEl.addEventListener('change', (e) => { if (e.target.classList.contains('bwR')) loadIf(e.target.closest('.bwcfg')); });
  listEl.addEventListener('click', (e) => { if (e.target.closest('.psdel')) e.target.closest('.psrow').remove(); });
  box.querySelector('#bwAdd').onclick = () => { if (listEl.querySelectorAll('.bwcfg').length >= 5) return toast('Maksimal 5 interface'); listEl.insertAdjacentHTML('beforeend', rowHtml(null)); loadIf(listEl.lastElementChild); };
  box.querySelector('#bwSave').onclick = async () => { const ifaces = [...listEl.querySelectorAll('.bwcfg')].map((r) => ({ routerId: r.querySelector('.bwR').value, name: r.querySelector('.bwN').value.trim(), label: r.querySelector('.bwL').value.trim() })).filter((t) => t.name); const j = await api('/api/bwifaces', { method: 'POST', body: { ifaces } }); if (j.ok) { toast('Monitor bandwidth disimpan ✓'); cfgCache = await api('/api/config'); refreshBw(); } else toast(j.error || 'Gagal'); };
}
function renderNotif() {
  const box = $('#notifBox'); if (!box) return; const n = cfgCache.notify || {}; const admin = cfgCache.role === 'admin';
  const st = notifState();
  const permBtn = st === 'granted' ? '<button class="btn" id="nfPerm">✔ Notifikasi HP aktif</button>'
    : st === 'denied' ? '<button class="btn" id="nfPerm">✖ Izin ditolak — atur di setelan HP</button>'
    : st === 'unsupported' ? '<button class="btn" id="nfPerm">Browser tidak mendukung — pakai APK</button>'
    : '<button class="btn pri" id="nfPerm">🔔 Aktifkan notifikasi HP</button>';
  box.innerHTML = `
    <label class="chk"><input type="checkbox" id="nfConnect" ${n.connect ? 'checked' : ''} ${admin ? '' : 'disabled'}> Beri tahu saat PPPoE <b>terhubung</b></label>
    <label class="chk"><input type="checkbox" id="nfDown" ${n.down ? 'checked' : ''} ${admin ? '' : 'disabled'}> Beri tahu saat PPPoE <b>gangguan/putus</b></label>
    ${admin ? `<label class="lbl" style="margin-top:8px">Jeda minimal notifikasi per akun (detik)</label><div class="row" style="margin-top:4px"><input id="nfGap" type="number" min="5" max="3600" value="${n.minGapSec || 60}" style="flex:1"><button class="btn" id="nfSave">Simpan</button></div>` : ''}
    <hr class="sep"><label class="chk"><input type="checkbox" id="nfSound" ${Notify.sound ? 'checked' : ''}> 🔊 <b>Suara</b> saat ada notifikasi (di perangkat ini)</label>
    <div class="row" style="margin-top:8px"><button class="btn" type="button" id="nfTestUp">▶ Tes: terhubung</button><button class="btn" type="button" id="nfTestDown">▶ Tes: gangguan</button></div>
    <p class="hint">Suara jalan selama halaman NMS terbuka. Setelah halaman dimuat ulang, klik sekali di mana saja supaya browser mengizinkan suara.</p>
    <div class="row" style="margin-top:10px">${permBtn}</div>
    ${NOTIF_NATIVE ? '<p class="hint">✔ Mode APK: notifikasi muncul langsung di HP (bar notifikasi Android).</p>' : '<p class="hint">Catatan: di aplikasi web/Chrome, notifikasi HP kadang tidak didukung. Agar pop-up notifikasi HP berjalan andal, pakai <b>APK NMS FIBER</b>.</p>'}
    <p class="hint"><b>Bypass baterai (penting):</b> Setelan Android → Aplikasi → NMS FIBER (atau Chrome) → Baterai → <b>Tidak dibatasi / Jangan optimalkan</b>, supaya notifikasi tetap jalan saat layar mati.</p>`;
  box.querySelector('#nfSound').onchange = (e) => Notify.setSound(e.target.checked);
  const tes = (down) => { Notify.unlock(); setTimeout(() => { Notify.pop([{ kind: down ? 'down' : 'up', name: 'TES', router: 'Contoh notifikasi' }]); if (!Notify.chime(down)) toast(Notify.sound ? 'Browser belum mengizinkan suara' : 'Suara sedang dimatikan'); }, 150); };
  box.querySelector('#nfTestUp').onclick = () => tes(false); box.querySelector('#nfTestDown').onclick = () => tes(true);
  box.querySelector('#nfPerm').onclick = async () => { const p = await notifEnable(); renderNotif(); if (p === 'granted') Notify.show('Notifikasi aktif', (cfgCache && cfgCache.appName) || 'Monitor aktif'); else if (p === 'unsupported') toast('Browser tidak mendukung — pakai APK'); };
  if (admin) {
    const save = async () => { const j = await api('/api/config/notify', { method: 'POST', body: { connect: $('#nfConnect').checked, down: $('#nfDown').checked, minGapSec: +$('#nfGap').value } }); if (j.ok) { toast('Notifikasi disimpan'); cfgCache = await api('/api/config'); } };
    box.querySelector('#nfSave').onclick = save; box.querySelector('#nfConnect').onchange = save; box.querySelector('#nfDown').onchange = save;
  }
}
function renderAcc() {
  const box = $('#accBox'); if (!box) return; const a = cfgCache.admin || {}; const vs = cfgCache.viewers || []; const max = cfgCache.maxViewers || 10;
  const allLoc = [...new Set((S.routers || []).map((r) => String(r.location || '').trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'id'));
  const vrow = (v, i) => {
    const sel = new Set((v && (Array.isArray(v.locations) ? v.locations : (v.location ? [v.location] : []))) || []);
    const chips = allLoc.length ? allLoc.map((l) => `<button type="button" class="vlchip ${sel.has(l) ? 'on' : ''}" data-loc="${esc(l)}">${esc(l)}</button>`).join('') : '<span class="hint" style="font-size:11px">Belum ada lokasi — isi kolom Lokasi di MikroTik/OLT dulu.</span>';
    const pm = (v && v.perms) || {};
    const pbox = (key, label) => `<label class="vp-chk"><input type="checkbox" class="vp" data-p="${key}" ${pm[key] ? 'checked' : ''}><span>${label}</span></label>`;
    return `<div class="vrow" data-i="${i}">
      <div class="vrow-top"><label class="chk"><input type="checkbox" class="vEn" ${(!v || v.enabled !== false) ? 'checked' : ''}> aktif</label><input class="vUser" placeholder="username teknisi" value="${esc((v && v.user) || '')}" autocapitalize="characters"><input class="vPass" type="password" placeholder="${v && v.user ? 'password baru (opsional)' : 'password'}"><button class="btn sm vDel" title="Hapus">✕</button></div>
      <div class="vloc"><small>📍 Lokasi (pilih 1 atau lebih; kosong = semua):</small><div class="vlchips">${chips}</div></div>
      <div class="vperm"><small>👁 Boleh melihat menu:</small><div class="vperm-grid">${pbox('custCount', '👥 Jumlah Pelanggan')}${pbox('settings', '⚙ Pengaturan')}${pbox('sfp', '🔌 Monitor SFP')}${pbox('diag', '🩺 Diagnosis Jaringan')}${pbox('remote', '🌍 Remote Router')}</div><small class="vperm-note">ℹ Daftar pelanggan tetap bisa dilihat akun teknisi. Centang <b>Jumlah Pelanggan</b> = angka jumlahnya tampil; tidak dicentang = angka disensor jadi •••</small></div>
    </div>`;
  };
  box.innerHTML = `
    <div class="frm"><label class="lbl">🔑 Akun Admin</label>
    <label>Username</label><input id="acAU" value="${esc(a.user)}" autocapitalize="characters" autocomplete="username">
    <label>Password baru</label><input id="acAP" type="password" placeholder="(kosongkan jika tidak diubah)" autocomplete="new-password">
    <label>Ulangi password baru</label><input id="acAP2" type="password" autocomplete="new-password">
    <label class="chk"><input type="checkbox" id="acShow"> Tampilkan password</label>
    <div class="row"><button class="btn pri" type="button" id="acSaveAdmin">💾 Simpan akun admin</button></div>
    <hr class="sep"><label class="lbl">🔧 Akun Teknisi (maks ${max}) — hanya MELIHAT & monitor, tidak bisa mengubah apa pun</label>
    <div id="vList">${(vs.length ? vs : []).map(vrow).join('')}</div>
    <button class="btn sm" id="vAdd">＋ Tambah akun teknisi</button>
    <div class="row"><button class="btn pri" id="acSave">💾 Simpan akun teknisi</button></div>
    <p class="hint">Akun Teknisi <b>read-only</b>: bisa lihat dashboard, kartu, redaman & monitor bandwidth, tapi <b>tidak bisa edit</b> MikroTik/OLT/akun/PPPoE/ONU. Pilih <b>lokasi</b> (boleh lebih dari satu) agar akun itu hanya melihat lokasi tersebut; kosong = semua lokasi.</p></div>`;
  const listEl = box.querySelector('#vList');
  box.querySelector('#vAdd').onclick = () => { if (listEl.querySelectorAll('.vrow').length >= max) return toast('Maksimal ' + max + ' akun teknisi'); listEl.insertAdjacentHTML('beforeend', vrow(null, Date.now())); bindDel(); };
  listEl.addEventListener('click', (e) => { const c = e.target.closest('.vlchip'); if (c) { c.classList.toggle('on'); } });
  const bindDel = () => listEl.querySelectorAll('.vDel').forEach((b) => b.onclick = () => b.closest('.vrow').remove());
  bindDel();
  box.querySelector('#acShow').onchange = (e) => ['#acAP', '#acAP2'].forEach((q) => { $(q).type = e.target.checked ? 'text' : 'password'; });
  box.querySelector('#acSaveAdmin').onclick = async () => {
    const u = $('#acAU').value.trim(), p = $('#acAP').value; if (!u) return toast('Username admin tidak boleh kosong'); if (p !== $('#acAP2').value) return toast('Ulangi password belum sama'); if (p && p.length < 4) return toast('Password minimal 4 karakter');
    const j = await api('/api/config/users', { method: 'POST', body: { adminUser: u, adminPass: p } }); if (j.ok) { toast(p ? 'Password admin diganti ✓' : 'Akun admin disimpan ✓'); cfgCache.admin = { ...(cfgCache.admin || {}), user: u }; $('#acAP').value = $('#acAP2').value = ''; } else if (!j.demo) toast(j.error || 'Gagal');
  };
  box.querySelector('#acSave').onclick = async () => {
    const viewers = [...listEl.querySelectorAll('.vrow')].map((r) => { const pr = {}; r.querySelectorAll('.vp').forEach((c) => pr[c.dataset.p] = c.checked); return { user: r.querySelector('.vUser').value.trim(), pass: r.querySelector('.vPass').value, enabled: r.querySelector('.vEn').checked, locations: [...r.querySelectorAll('.vlchip.on')].map((c) => c.dataset.loc), perms: pr }; }).filter((v) => v.user);
    const body = { viewers };
    const j = await api('/api/config/users', { method: 'POST', body }); if (j.ok) { toast('Akun teknisi disimpan ✓'); cfgCache = await api('/api/config'); renderAcc(); } else toast(j.error || 'Gagal');
  };
}
function wireAmbient() { const c = $('#ambChk'); if (!c) return; c.checked = localStorage.getItem('ppmonAmbient') === '1'; c.onchange = () => applyAmbient(c.checked); }
function renderBranding() {
  const box = $('#brandBox'); if (!box) return;
  if ((cfgCache.licTier || 0) <= 0) { box.innerHTML = lockHtml('Ganti Nama &amp; Logo'); return; }
  let pick = cfgCache.appIcon || 'wifi'; let logo = cfgCache.appLogo || '';
  box.innerHTML = `<div class="frm"><label>Nama aplikasi (tampil di header & login)</label><input id="apN" value="${esc(cfgCache.appName || '')}" maxlength="40" placeholder="NMS MONITOR">
    <label style="margin-top:14px">Logo custom (gambar) — tampil di header & halaman login</label>
    <div class="logo-up"><div class="logo-prev" id="apLogoPrev">${logo ? `<img src="${esc(logo)}" alt="logo">` : '<span>tidak ada</span>'}</div>
      <div class="logo-btns"><label class="btn sm" style="cursor:pointer">📁 Pilih gambar<input type="file" id="apLogoFile" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden></label><button type="button" class="btn sm" id="apLogoClear">🗑 Hapus logo</button></div></div>
    <p class="hint" style="margin-top:2px">PNG/JPG/SVG, maks 300 KB. Jika logo diisi, ikon di bawah diabaikan.</p>
    <label style="margin-top:12px">Atau pilih ikon bawaan</label><div class="iconpick" id="apIcons">${LOGO_LIST.map((k) => `<button type="button" class="ic-opt ${pick === k ? 'active' : ''}" data-ic="${k}">${LOGOS[k]}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="btn pri" id="apSave">💾 Simpan merek</button></div>
    <p class="hint">Merek (nama, logo, ikon) untuk usaha Anda sendiri, tampil di header, judul, dan halaman login. Download APK sekarang ada di menu <b>Aplikasi &amp; Lisensi</b>.</p></div>`;
  box.querySelector('#apIcons').addEventListener('click', (e) => { const b = e.target.closest('.ic-opt'); if (!b) return; pick = b.dataset.ic; logo = ''; box.querySelector('#apLogoPrev').innerHTML = '<span>tidak ada</span>'; box.querySelectorAll('.ic-opt').forEach((x) => x.classList.toggle('active', x === b)); applyBranding(null, pick, ''); });
  box.querySelector('#apLogoFile').onchange = (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    if (f.size > 300000) return toast('Gambar terlalu besar (maks 300 KB)');
    const rd = new FileReader(); rd.onload = () => { logo = String(rd.result); box.querySelector('#apLogoPrev').innerHTML = `<img src="${esc(logo)}" alt="logo">`; applyBranding(null, pick, logo); }; rd.readAsDataURL(f);
  };
  box.querySelector('#apLogoClear').onclick = () => { logo = ''; box.querySelector('#apLogoPrev').innerHTML = '<span>tidak ada</span>'; applyBranding(null, pick, ''); };
  box.querySelector('#apSave').onclick = async () => { const nm = $('#apN').value.trim(); const j = await api('/api/config/app', { method: 'POST', body: { appName: nm, appIcon: pick, appLogo: logo } }); if (j.ok) { cfgCache.appName = nm || cfgCache.appName; cfgCache.appIcon = pick; cfgCache.appLogo = logo; applyBranding(cfgCache.appName, pick, logo); toast('Merek disimpan ✓'); } else toast(j.error || 'Gagal'); };
}
$('#mBody').addEventListener('click', async (e) => {
  const t = e.target;
  if (t.dataset.edit) return editRouter(cfgCache.routers.find((r) => r.id === t.dataset.edit));
  if (t.id === 'addR') return editRouter(null, 'mikrotik');
  if (t.id === 'addOlt') return editRouter(null, 'olt');
  if (t.id === 'saveIvl') { await api('/api/config/interval', { method: 'POST', body: { pollInterval: +$('#ivl').value } }); S.interval = Math.min(60, Math.max(2, +$('#ivl').value)); toast('Interval disimpan'); }
  if (t.id === 'saveDc') { let v = Math.min(20, Math.max(1, +$('#dcLimit').value || 6)); await api('/api/config/interval', { method: 'POST', body: { pollInterval: +$('#ivl').value, dcLimit: v } }); if (cfgCache) cfgCache.dcLimit = v; toast('Jumlah DC disimpan (' + v + ')'); }
});
function editRouter(r, kind) {
  const n = !r; const _k = n ? (kind || 'mikrotik') : (r.kind || 'mikrotik');
  if (_k === 'olt') return editOlt(r, n);
  r = r || { port: 8728, onuPort: 80, monPppoe: true, monStatic: false };
  $('#mTitle').textContent = n ? 'Tambah MikroTik' : 'Ubah: ' + r.name;
  $('#mBody').classList.remove('detail');
  $('#mBody').innerHTML = `<form class="frm" id="rf">
    <label>Nama MikroTik (bebas)</label><input name="name" value="${esc(r.name || '')}" placeholder="Contoh: Server RT 05" required>
    <label>Lokasi / Grup (untuk filter dashboard)</label><input name="location" value="${esc(r.location || '')}" list="locList" placeholder="Contoh: Juwana · Pati Kota" autocapitalize="words" autocomplete="off">${locListHTML()}
    ${r.demo ? '<p class="hint">Router contoh. Hapus setelah menambah MikroTik asli.</p>' : `
    <div class="two"><div><label>IP / Host</label><input name="host" value="${esc(r.host || '')}" placeholder="192.168.88.1" required></div><div><label>Port API</label><input name="port" type="number" value="${r.port || 8728}"></div></div>
    <div class="two"><div><label>User API</label><input name="user" value="${esc(r.user || '')}" placeholder="monitor" autocapitalize="off"></div><div><label>Password API</label><input name="password" type="password" placeholder="${r.hasPassword ? '(tidak diubah)' : ''}"></div></div>
    <div class="warnbox" style="border:1px solid #e0a800;background:rgba(224,168,0,.10);border-radius:10px;padding:10px 12px;margin:8px 0;font-size:12.5px;line-height:1.55">
      <b style="color:#e0a800">⚠ WAJIB pakai akun API khusus hak <u>READ</u> saja</b><br>
      Buat user baru di MikroTik dengan <b>group read</b>, jangan pakai akun <b>full</b>/admin.
      Contoh di MikroTik:<br>
      <code style="display:block;background:rgba(0,0,0,.25);padding:6px 8px;border-radius:6px;margin:5px 0;word-break:break-all">/user group add name=nms policy=read,api,winbox,test<br>/user add name=monitor group=nms password=ISI-SANDI</code>
      Kalau Anda tetap memakai akun <b>Full</b>, segala risiko ada pada Anda —
      <b>kami TIDAK bertanggung jawab atas kehilangan/perubahan data, walau aplikasi ini sudah terenkripsi dan dilengkapi 2FA Google Authenticator.</b>
    </div>
    <label class="chk"><input type="checkbox" name="ssl" ${r.ssl ? 'checked' : ''}> Pakai API-SSL (port 8729)</label>
    <div class="row" style="margin-top:2px"><button type="button" class="btn" id="rtTestBtn" style="flex:1">🔌 Uji Koneksi MikroTik</button></div>
    <p class="hint" id="rtTestHint">Cek IP, user & password sebelum simpan. Pastikan di MikroTik: <b>IP → Services → api</b> aktif (port 8728).</p>`}
    <div class="monbox"><b>Yang dimonitor:</b>
      <label class="chk"><input type="checkbox" name="monPppoe" ${r.monPppoe !== false ? 'checked' : ''}> Client <b>PPPoE</b> (dari PPP Secret/Active)</label>
      <label class="chk"><input type="checkbox" name="monStatic" ${r.monStatic ? 'checked' : ''}> Client <b>Static</b> (dari Simple Queue, status via ping)</label>
    </div>
    <label>Interface trafik (WAN/uplink)</label>
    <div class="row" style="margin-top:0"><input name="wanInterface" id="wanIf" list="ifl" value="${esc(r.wanInterface || '')}" placeholder="ether1" style="flex:1"><datalist id="ifl"></datalist><button type="button" class="btn" id="getIf">Ambil</button></div>
    <p class="hint" id="ifHint">Tekan "Ambil" untuk tes koneksi & memilih ethernet.</p>
    <div class="two"><div><label>Port web ONU</label><input name="onuPort" type="number" value="${r.onuPort || 80}"></div><div><label>&nbsp;</label><label class="chk" style="margin-top:8px"><input type="checkbox" name="onuHttps" ${r.onuHttps ? 'checked' : ''}> HTTPS</label></div></div>
    <div class="row"><button class="btn pri" type="submit">💾 Simpan</button><button class="btn" type="button" id="back">Kembali</button>${n ? '' : '<button class="btn red" type="button" id="del">Hapus</button>'}</div>
  </form>`;
  const f = $('#rf'); $('#back').onclick = showMain;
  if (!n) $('#del').onclick = async () => { if (!confirm('Hapus MikroTik "' + r.name + '"?')) return; await api('/api/config/router?id=' + r.id, { method: 'DELETE' }); toast('Dihapus'); cfgCache = await api('/api/config'); showMain(); await loadRouters(); S.data = null; S.keys = ''; poll(); };
  const rtb = $('#rtTestBtn'); if (rtb) rtb.onclick = async () => {
    const fd = Object.fromEntries(new FormData(f)); if (!fd.host) return toast('Isi IP MikroTik dulu');
    const h = $('#rtTestHint'); h.innerHTML = 'Menghubungi MikroTik...';
    const j = await api('/api/router/test', { method: 'POST', body: { id: r.id, host: fd.host, port: +fd.port, user: fd.user, password: fd.password, ssl: !!fd.ssl } });
    if (j.ok) h.innerHTML = `<span style="color:#46f0b0">✔ Terhubung!</span> ${esc(j.identity || '')} ${j.version ? '· RouterOS ' + esc(j.version) : ''}${j.board ? ' · ' + esc(j.board) : ''}${j.pppActive != null ? ' · PPPoE aktif: ' + j.pppActive : ''}`;
    else h.innerHTML = `<span style="color:#ff7584">✖ ${esc(j.error || 'Gagal terhubung')}</span>`;
  };
  $('#getIf').onclick = async () => {
    const fd = Object.fromEntries(new FormData(f)); $('#ifHint').textContent = 'Menghubungkan...';
    const j = await api('/api/interfaces', { method: 'POST', body: { id: r.id, host: fd.host, port: +fd.port, user: fd.user, password: fd.password, ssl: !!fd.ssl } });
    if (!j.ok) { $('#ifHint').innerHTML = '<span style="color:#ff7584">✖ Gagal: ' + esc(j.error) + '</span>'; return; }
    $('#ifl').innerHTML = j.interfaces.map((i) => `<option value="${esc(i.name)}">${esc(i.type)}${i.running ? ' • running' : ''}</option>`).join('');
    $('#ifHint').innerHTML = '<span style="color:#46f0b0">✔ Terhubung.</span> Pilih: ' + j.interfaces.map((i) => `<a href="#" data-if="${esc(i.name)}" style="color:#8bb8ff">${esc(i.name)}</a>`).join(', ');
  };
  $('#ifHint').onclick = (e) => { const a = e.target.closest('[data-if]'); if (a) { e.preventDefault(); $('#wanIf').value = a.dataset.if; } };
  f.onsubmit = async (e) => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(f));
    const body = { ...fd, id: r.id, port: +fd.port || 8728, onuPort: +fd.onuPort || 80, ssl: !!fd.ssl, onuHttps: !!fd.onuHttps, monPppoe: !!fd.monPppoe, monStatic: !!fd.monStatic };
    const j = await api('/api/config/router', { method: 'POST', body }); if (!j.ok) return toast(j.error || 'Gagal');
    toast('Tersimpan ✓'); S.cur = j.id; localStorage.setItem('curRouter', S.cur); S.data = null; S.keys = ''; chart.reset();
    $('#modal').hidden = true; await loadRouters(); $('#list').innerHTML = skel(); setTimeout(poll, 1500);
  };
}
function editOlt(r, n) {
  r = r || { snmpPort: 161, snmpVersion: '2c', community: 'public', rxDivisor: 0, oids: {} };
  const o = r.oids || {};
  $('#mTitle').textContent = n ? 'Tambah OLT (SNMP)' : 'Ubah OLT: ' + r.name;
  $('#mBody').classList.remove('detail');
  $('#mBody').innerHTML = `<form class="frm" id="of">
    <label>Nama OLT (bebas)</label><input name="name" value="${esc(r.name || '')}" placeholder="Contoh: OLT HSGQ Pusat" required>
    <label>Lokasi / Grup (untuk filter dashboard)</label><input name="location" value="${esc(r.location || '')}" list="locList" placeholder="Contoh: Juwana · Pati Kota" autocapitalize="words" autocomplete="off">${locListHTML()}
    ${r.demo ? '<p class="hint">OLT contoh (demo). Hapus setelah menambah OLT asli.</p>' : `
    <label>Tipe / Merk OLT</label><select name="profileType" id="oltType">
      <option value="auto">Auto (deteksi otomatis — disarankan)</option>
      <optgroup label="EPON">
        <option value="hsgq_epon">HSGQ EPON</option>
        <option value="hioso_epon">HIOSO EPON</option>
        <option value="vsol_epon">VSOL EPON</option>
        <option value="cdata_epon">C-Data EPON</option>
        <option value="bdcom_epon">BDCOM / Realtek EPON</option>
        <option value="jolink_epon">Jolink EPON</option>
        <option value="global_epon">Global EPON</option>
        <option value="hsairpo_epon">HSAIRPO EPON</option>
        <option value="fujitomo_epon">Fujitomo EPON</option>
        <option value="hifocus_epon">Hi-Focus EPON</option>
        <option value="zisa_epon">ZiSA EPON</option>
        <option value="ceres_epon">Ceres EPON</option>
        <option value="zlt_epon">ZLT EPON</option>
        <option value="techil_epon">Techil EPON</option>
        <option value="ruiyan_epon">Ruiyan EPON</option>
        <option value="netlink_epon">Netlink EPON</option>
        <option value="xpon_epon">XPON / Realtek EPON</option>
        <option value="epon_other">EPON lainnya (Realtek)</option>
      </optgroup>
      <optgroup label="GPON">
        <option value="fiberhome_gpon">Fiberhome GPON</option>
        <option value="vsol_gpon">VSOL GPON</option>
        <option value="cdata_gpon">C-Data GPON</option>
        <option value="bdcom_gpon">BDCOM GPON</option>
        <option value="zisa_gpon">ZiSA GPON</option>
        <option value="global_gpon">Global GPON</option>
        <option value="hsairpo_gpon">HSAIRPO GPON</option>
        <option value="jolink_gpon">Jolink GPON</option>
        <option value="realtek_gpon">Realtek GPON</option>
        <option value="gpon_other">GPON lainnya</option>
      </optgroup>
      <option value="custom">Custom (isi OID manual)</option>
    </select>
    <p class="hint" id="oltTypeHint">Biarkan <b>Auto</b> — aplikasi mendeteksi merk & OID otomatis (EPON/GPON). Redaman belum muncul? tekan <b>Scan Dalam</b>. (ZTE belum didukung.)</p>
    <div class="two"><div><label>IP OLT</label><input name="host" value="${esc(r.host || '')}" placeholder="192.168.1.1" required></div><div><label>Port SNMP</label><input name="snmpPort" type="number" value="${r.snmpPort || 161}"></div></div>
    <div class="two"><div><label>Community</label><input name="community" value="${esc(r.community || 'public')}" autocapitalize="off"></div><div><label>Versi</label><select name="snmpVersion"><option value="2c" ${r.snmpVersion !== '1' ? 'selected' : ''}>v2c</option><option value="1" ${r.snmpVersion === '1' ? 'selected' : ''}>v1</option></select></div></div>
    <div class="row" style="margin-top:0;gap:6px"><button type="button" class="btn" id="snmpTestBtn" style="flex:1">🩺 Diagnosa</button><button type="button" class="btn" id="snmpScanBtn" style="flex:1">🔎 Cari OID redaman</button></div>
    <div class="row" style="margin-top:6px"><button type="button" class="btn" id="snmpDeepBtn" style="flex:1">🧬 Scan Dalam (temukan OID merk apa pun)</button></div>
    <p class="hint" id="snmpHint">Redaman tak terbaca? Tekan <b>Scan Dalam</b> — menelusuri seluruh OID OLT & menemukan kolom redaman otomatis (HSGQ/HIOSO/HSAIRPO/BDCOM/VSOL/C-Data/Jolink/Global), lalu klik Gunakan.</p>
    <div class="hint note-box">📌 <b>Jika redaman tidak tampil</b>, silakan cari <b>kode OID OLT Anda</b> (tombol Scan Dalam, atau isi manual di "OID & skala").<br>⚙ <b>Wajib cek SNMP di OLT</b>: SNMP harus <b>AKTIF</b>, community <b>public</b> (atau sesuai), akses <b>read/view</b> (dan <b>write</b> bila perlu reboot ONU). Pastikan versi (v2c/v1) & community cocok dengan isian di atas.</div>
    <div class="snmp-res" id="snmpRes" hidden></div>
    <details class="oid-adv" id="oidAdv"><summary>OID & skala (otomatis sesuai Tipe OLT — ubah hanya bila Custom)</summary>
      <label>OID Status ONU (1=up)</label><input name="oid_status" value="${esc(o.status || '')}" placeholder="1.3.6.1.4.1.50224.3.3.2.1.9">
      <label>OID Redaman / RX power</label><input name="oid_rxPower" value="${esc(o.rxPower || '')}" placeholder="1.3.6.1.4.1.50224.3.3.3.1.4">
      <label>OID Nama ONU</label><input name="oid_name" value="${esc(o.name || '')}">
      <label>OID SN/MAC ONU</label><input name="oid_sn" value="${esc(o.sn || '')}">
      <label>OID Jarak ONU</label><input name="oid_distance" value="${esc(o.distance || '')}">
      <label>Pembagi RX power (0 / auto = deteksi otomatis; atau 10 / 100)</label><input name="rxDivisor" value="${esc(r.rxDivisor != null ? r.rxDivisor : 0)}" placeholder="0">
    </details>`}
    <div class="row"><button class="btn pri" type="submit">💾 Simpan OLT</button><button class="btn" type="button" id="backO">Kembali</button>${n ? '' : '<button class="btn red" type="button" id="delO">Hapus</button>'}</div>
  </form>`;
  const f = $('#of'); $('#backO').onclick = showMain;
  if (!r.demo) (async () => {
    let presets = {}; try { const pj = await api('/api/olt/profiles'); (pj.profiles || []).forEach((p) => { presets[p.key] = p.oids; }); } catch (e) {}
    const sel = $('#oltType'); if (!sel) return;
    sel.value = r.profileType || 'auto';
    const fill = (key) => { const od = presets[key]; if (!od) return; for (const k of ['status', 'rxPower', 'name', 'sn', 'distance']) { const inp = f['oid_' + k]; if (inp) inp.value = od[k] || ''; } };
    const VLAB = { hsgq_epon: 'HSGQ', hioso_epon: 'HIOSO', vsol_epon: 'VSOL', cdata_epon: 'C-Data', bdcom_epon: 'BDCOM/Realtek', jolink_epon: 'Jolink', global_epon: 'Global', hsairpo_epon: 'HSAIRPO', fujitomo_epon: 'Fujitomo', hifocus_epon: 'Hi-Focus', zisa_epon: 'ZiSA', ceres_epon: 'Ceres', zlt_epon: 'ZLT', techil_epon: 'Techil', ruiyan_epon: 'Ruiyan', netlink_epon: 'Netlink', xpon_epon: 'XPON/Realtek', epon_other: 'EPON Realtek', fiberhome_gpon: 'Fiberhome GPON', vsol_gpon: 'VSOL GPON', cdata_gpon: 'C-Data GPON', bdcom_gpon: 'BDCOM GPON', zisa_gpon: 'ZiSA GPON', global_gpon: 'Global GPON', hsairpo_gpon: 'HSAIRPO GPON', jolink_gpon: 'Jolink GPON', realtek_gpon: 'Realtek GPON', gpon_other: 'GPON lainnya' };
    const sync = () => { const v = sel.value; const adv = $('#oidAdv'); const h = $('#oltTypeHint'); if (v === 'custom') { if (adv) adv.open = true; h.textContent = 'Mode Custom — isi OID manual di bawah.'; } else if (v === 'auto') { h.textContent = 'Auto — merk & OID dideteksi otomatis saat polling (EPON/GPON). Tekan Diagnosa untuk cek.'; } else { fill(v); h.textContent = 'OID ' + (VLAB[v] || v) + ' dipakai otomatis. Jika redaman belum muncul, tekan Scan Dalam.'; } };
    if (!o.status && sel.value && sel.value !== 'auto' && sel.value !== 'custom') fill(sel.value);
    sel.onchange = sync;
  })();
  if (!n) $('#delO').onclick = async () => { if (!confirm('Hapus OLT "' + r.name + '"?')) return; await api('/api/config/router?id=' + r.id, { method: 'DELETE' }); toast('Dihapus'); cfgCache = await api('/api/config'); showMain(); await loadRouters(); S.data = null; S.keys = ''; poll(); };
  const tb = $('#snmpTestBtn'); if (tb) tb.onclick = async () => {
    const fd = Object.fromEntries(new FormData(f)); if (!fd.host) return toast('Isi IP OLT dulu');
    const oids = {}; for (const key of ['status', 'rxPower', 'name', 'sn', 'distance']) if (fd['oid_' + key]) oids[key] = fd['oid_' + key].trim();
    $('#snmpHint').textContent = 'Menghubungi OLT via SNMP...'; const box = $('#snmpRes'); box.hidden = true;
    const j = await api('/api/olt/diag', { method: 'POST', body: { host: fd.host, community: fd.community, snmpVersion: fd.snmpVersion, snmpPort: +fd.snmpPort, profileType: fd.profileType, rxDivisor: fd.rxDivisor, oids } });
    if (!j.ok) { $('#snmpHint').innerHTML = '<span style="color:#ff7584">✖ ' + esc(j.error || 'SNMP gagal') + '</span>'; return; }
    const sg = j.suggest ? j.suggest.replace(/_epon$/, ' EPON').replace(/_gpon$/, ' GPON').replace(/_/g, ' ').toUpperCase() : null;
    // auto pilih tipe bila terdeteksi & user masih Auto
    const sel = $('#oltType'); if (sel && sel.value === 'auto' && j.suggest) { /* tetap auto, cuma tampilkan */ }
    $('#snmpHint').innerHTML = '<span style="color:#46f0b0">✔ SNMP OK</span> · Merk terdeteksi: <b>' + (sg || 'tidak dikenal') + '</b> · dipakai: <b>' + esc(j.used) + '</b>';
    const rows = [];
    rows.push('<div class="sr" style="opacity:.8"><code>sysDescr</code><span>' + esc((j.sys.descr || '-').slice(0, 40)) + '</span></div>');
    const rxs = (j.samples.rxPower || []); const sns = (j.samples.sn || []); const sts = (j.samples.status || []);
    const pick = (arr, i) => arr[i] || {};
    const n = Math.max(rxs.length, 1);
    if (j.samples.rxVia) rows.push('<div class="sr" style="color:#46f0b0"><code>redaman via</code><span>' + esc(j.samples.rxVia) + ' (NMS/BDCOM)</span></div>');
    if (!rxs.length) rows.push('<div class="sr"><code style="color:#ff7584">OID redaman kosong</code><span>tak ada bacaan — kirim baris di bawah ke admin</span></div>');
    for (let i = 0; i < Math.min(n, 6); i++) { const rx = pick(rxs, i), sn = pick(sns, i), stt = pick(sts, i); rows.push('<div class="sr"><code>idx ' + esc(rx.idx || sn.idx || stt.idx || '?') + '</code><span>redaman: <b>' + (rx.power != null ? rx.power + ' dBm' : '—') + '</b> <small style="opacity:.6">(mentah ' + esc(rx.raw != null ? rx.raw : '-') + ')</small> · stat:' + esc(stt.raw != null ? stt.raw : '-') + ' · mac:' + esc(sn.raw != null ? sn.raw : '-') + '</span></div>'); }
    box.hidden = false; box.innerHTML = rows.join('');
  };
  const sb = $('#snmpScanBtn'); if (sb) sb.onclick = async () => {
    const fd = Object.fromEntries(new FormData(f)); if (!fd.host) return toast('Isi IP OLT dulu');
    $('#snmpHint').textContent = 'Memindai OID redaman di OLT (bisa 10-20 detik)...'; const box = $('#snmpRes'); box.hidden = true;
    const j = await api('/api/olt/scan', { method: 'POST', body: { host: fd.host, community: fd.community, snmpVersion: fd.snmpVersion, snmpPort: +fd.snmpPort, rxDivisor: fd.rxDivisor, currentRx: fd.oid_rxPower } });
    if (!j.ok) { $('#snmpHint').innerHTML = '<span style="color:#ff7584">✖ ' + esc(j.error || 'gagal') + '</span>'; return; }
    const sg = j.suggest ? (j.suggest === 'hsgq_epon' ? 'HSGQ' : 'HIOSO') : 'tidak dikenal';
    $('#snmpHint').innerHTML = j.best ? '<span style="color:#46f0b0">✔ Ketemu OID redaman!</span> Klik <b>Gunakan</b> di baris hijau, lalu Simpan.' : '<span style="color:#ffce54">⚠ Belum ada OID redaman yang balas data.</span> Merk: ' + sg;
    const rows = (j.rx || []).map((r) => {
      const good = r.ok > 0; const sm = (r.samples || []).map((s) => s.dBm + 'dBm').slice(0, 3).join(', ');
      return `<div class="sr" style="${good ? 'background:rgba(70,240,176,.08)' : 'opacity:.6'}"><div style="flex:1;min-width:0"><code style="font-size:10.5px">${esc(r.oid)}</code><br><small style="opacity:.7">${esc(r.note)} · ${r.ok}/${r.rows} bacaan${sm ? ' · ' + esc(sm) : ''}</small></div>${good ? `<button type="button" class="btn mini useRx" data-oid="${esc(r.oid)}">Gunakan</button>` : ''}</div>`;
    });
    if (j.bestMac) rows.push(`<div class="sr" style="opacity:.8"><div style="flex:1"><small>MAC ONU terbaca di <code>${esc(j.bestMac)}</code> — pencocokan PPPoE siap</small></div></div>`);
    box.hidden = false; box.innerHTML = rows.join('');
    box.querySelectorAll('.useRx').forEach((btn) => { btn.onclick = () => { const oid = btn.getAttribute('data-oid'); const adv = $('#oidAdv'); if (adv) adv.open = true; if (f.oid_rxPower) f.oid_rxPower.value = oid; $('#oltTypeHint').textContent = 'OID redaman dipakai: ' + oid + ' (nama/MAC tetap dari deteksi merk) — tekan Simpan.'; toast('OID redaman dipakai, tekan Simpan'); }; });
  };
  const db = $('#snmpDeepBtn'); if (db) db.onclick = async () => {
    const fd = Object.fromEntries(new FormData(f)); if (!fd.host) return toast('Isi IP OLT dulu');
    $('#snmpHint').textContent = 'Scan dalam: menelusuri seluruh OID OLT (bisa 20-40 detik)...'; const box = $('#snmpRes'); box.hidden = true;
    const j = await api('/api/olt/deepscan', { method: 'POST', body: { host: fd.host, community: fd.community, snmpVersion: fd.snmpVersion, snmpPort: +fd.snmpPort, rxDivisor: fd.rxDivisor } });
    if (!j.ok) { $('#snmpHint').innerHTML = '<span style="color:#ff7584">✖ ' + esc(j.error || 'gagal') + '</span>'; return; }
    const cs = j.candidates || [];
    $('#snmpHint').innerHTML = cs.length ? '<span style="color:#46f0b0">✔ Ditemukan ' + cs.length + ' kemungkinan OID redaman.</span> Pilih yang nilainya paling masuk akal lalu Gunakan.' : '<span style="color:#ffce54">⚠ Tidak ada kolom yang nilainya seperti redaman.</span> Pastikan community benar & ada ONU online.';
    const rows = cs.map((c) => { const sm = (c.samples || []).map((s) => s.dBm + 'dBm').slice(0, 4).join(', '); return `<div class="sr" style="background:rgba(70,240,176,.08)"><div style="flex:1;min-width:0"><code style="font-size:10.5px">${esc(c.oid)}</code><br><small style="opacity:.7">${c.ok} bacaan${sm ? ' · ' + esc(sm) : ''}</small></div><button type="button" class="btn mini useRx" data-oid="${esc(c.oid)}">Gunakan</button></div>`; });
    box.hidden = false; box.innerHTML = rows.join('') || '<div class="sr">Tidak ada kandidat.</div>';
    box.querySelectorAll('.useRx').forEach((btn) => { btn.onclick = () => { const oid = btn.getAttribute('data-oid'); const adv = $('#oidAdv'); if (adv) adv.open = true; if (f.oid_rxPower) f.oid_rxPower.value = oid; $('#oltTypeHint').textContent = 'OID redaman dipakai: ' + oid + ' — tekan Simpan.'; toast('OID redaman dipakai, tekan Simpan'); }; });
  };
  f.onsubmit = async (e) => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(f));
    // kirim OID sebagai override bila diisi (mis. OID redaman hasil "Cari OID"); brand lain tetap dari profil
    const oids = {}; for (const key of ['status', 'rxPower', 'name', 'sn', 'distance']) if (fd['oid_' + key] && fd['oid_' + key].trim()) oids[key] = fd['oid_' + key].trim();
    const rxDiv = (!fd.rxDivisor || fd.rxDivisor === 'auto') ? 'auto' : (parseFloat(fd.rxDivisor) || 'auto');
    const body = { id: r.id, kind: 'olt', name: fd.name, location: fd.location || '', host: fd.host, community: fd.community, snmpVersion: fd.snmpVersion, snmpPort: +fd.snmpPort || 161, profileType: fd.profileType || 'auto', rxDivisor: rxDiv, oids };
    const j = await api('/api/config/router', { method: 'POST', body }); if (!j.ok) return toast(j.error || 'Gagal');
    toast('OLT tersimpan ✓'); S.cur = j.id; localStorage.setItem('curRouter', S.cur); S.data = null; S.keys = '';
    $('#modal').hidden = true; await loadRouters(); $('#list').innerHTML = skel(); setTimeout(poll, 1500);
  };
}
$('#btnSettings').onclick = () => openSettings();
{ const bs = $('#btnSfp'); if (bs) bs.onclick = () => openSfp(); }
{ const bz = $('#btnZt'); if (bz) bz.onclick = () => openZt(); }
{ const bd = $('#btnDiag'); if (bd) bd.onclick = () => openDiag(); const bs = $('#btnSgen'); if (bs) bs.onclick = () => openScriptGen(); }
{ const bw = $('#btnWidgetSet'); if (bw) bw.onclick = () => openWidgetSetting(); }
{ const ba = $('#btnAbout'); if (ba) ba.onclick = () => openAbout(); }
$('#mClose').onclick = () => ($('#modal').hidden = true);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('#modal').hidden = true; });
// Cegah tekan Enter di kolom teks ikut menyimpan form (bikin form "keluar sendiri" saat mengisi)
$('#modal').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !/^(submit|button|checkbox|radio)$/.test(e.target.type)) e.preventDefault(); });
$('#btnLogout').onclick = async () => { if (!confirm('Keluar dari aplikasi?')) return; await fetch('/api/logout'); location.replace('/login.html'); };

/* ---------- Notifikasi ---------- */
const NOTIF_NATIVE = !!(window.AndroidApp && window.AndroidApp.notify);
function notifState() { if (NOTIF_NATIVE) return Notify.enabled ? 'granted' : 'off'; if (!('Notification' in window)) return 'unsupported'; return (Notify.enabled && Notification.permission === 'granted') ? 'granted' : Notification.permission; }
async function notifEnable() {
  if (NOTIF_NATIVE) { try { if (window.AndroidApp.requestNotify) AndroidApp.requestNotify(); } catch (e) {} Notify.enabled = true; try { localStorage.setItem('ppmonNotif', '1'); } catch (e) {} return 'granted'; }
  if (!('Notification' in window)) return 'unsupported';
  const pr = await Notification.requestPermission(); Notify.enabled = pr === 'granted'; try { localStorage.setItem('ppmonNotif', Notify.enabled ? '1' : '0'); } catch (e) {} return pr;
}
const Notify = {
  enabled: (() => { try { return localStorage.getItem('ppmonNotif') === '1'; } catch (e) { return false; } })(),
  lastId: 0, started: false, gap: {}, log: [], unread: 0, popOpen: false,
  show(title, body) {
    if (NOTIF_NATIVE) { try { window.AndroidApp.notify(title, body); return; } catch (e) {} }
    const icon = '/icons/icon-192.png';
    try { if (navigator.serviceWorker && navigator.serviceWorker.ready) { navigator.serviceWorker.ready.then((reg) => reg.showNotification(title, { body, icon, badge: icon, tag: 'ppmon' + Date.now(), silent: false })).catch(() => { try { new Notification(title, { body, icon }); } catch (e) {} }); return; } } catch (e) {}
    try { new Notification(title, { body, icon }); } catch (e) {}
  },
  // suara: dua nada naik = terhubung, dua nada turun = gangguan. Browser baru mengizinkan suara setelah halaman disentuh/diklik
  sound: (() => { try { return localStorage.getItem('ppmonSound') !== '0'; } catch (e) { return true; } })(), ctx: null,
  setSound(on) { this.sound = on; try { localStorage.setItem('ppmonSound', on ? '1' : '0'); } catch (e) {} const b = $('#npSound'); if (b) b.textContent = on ? '🔊 Suara' : '🔇 Bisu'; },
  unlock() { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; try { this.ctx = this.ctx || new A(); if (this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) {} },
  chime(down) {
    if (!this.sound || !this.ctx || this.ctx.state !== 'running') return false; const c = this.ctx, t = c.currentTime + 0.02;
    (down ? [880, 587, 880, 587] : [659, 988]).forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(), a = t + i * 0.19; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(0.3, a + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a + 0.34); o.connect(g); g.connect(c.destination); o.start(a); o.stop(a + 0.36); }); return true;
  },
  pop(list) {
    let w = $('#ntfStack'); if (!w) { w = document.createElement('div'); w.id = 'ntfStack'; w.setAttribute('aria-live', 'polite'); document.body.appendChild(w); }
    const show = list.slice(0, 3); show.forEach((e, i) => { const up = e.kind === 'up', d = document.createElement('div'); d.className = 'ntf ' + (up ? 'up' : 'down'); const more = i === 2 && list.length > 3 ? ` <small>dan ${list.length - 3} lainnya</small>` : ''; d.innerHTML = `<span class="np-dot"></span><div><b>${esc(e.name)}</b> ${up ? 'terhubung' : 'gangguan/putus'}${more}<small>${esc(e.router)}${e.ip ? ' • ' + esc(e.ip) : ''}</small></div>`; d.onclick = () => d.remove(); w.prepend(d); setTimeout(() => d.remove(), 7000); });
    while (w.children.length > 4) w.lastChild.remove();
    document.querySelectorAll('#btnBell,#btnBellM').forEach((b) => { b.classList.remove('ring'); void b.offsetWidth; b.classList.add('ring'); });
  },
  badge() { const el = $('#bellBadge'); if (!el) return; if (this.unread > 0) { el.hidden = false; el.textContent = this.unread > 99 ? '99+' : this.unread; } else el.hidden = true; },
  async poll() {
    try {
      let j = await api('/api/events?since=' + this.lastId);
      if ((j.lastId || 0) < this.lastId) { this.lastId = 0; j = await api('/api/events?since=0'); } // server habis restart: nomor urut mulai lagi
      const baru = [];
      const nf = (cfgCache && cfgCache.notify) || { connect: true, down: true, minGapSec: 60 };
      const gapMs = (nf.minGapSec || 60) * 1000; const canOs = this.enabled && (NOTIF_NATIVE || (('Notification' in window) && Notification.permission === 'granted'));
      for (const e of j.events) {
        this.lastId = Math.max(this.lastId, e.id);
        this.log.unshift(e); if (this.log.length > 50) this.log.pop();
        if (!this.popOpen) this.unread++;
        const pass = (e.kind === 'up' && nf.connect !== false) || (e.kind === 'down' && nf.down !== false);
        if (pass) { const gk = e.routerId + '|' + e.name + '|' + e.kind; if (Date.now() - (this.gap[gk] || 0) >= gapMs) { this.gap[gk] = Date.now(); baru.unshift(e); if (canOs) this.show((e.kind === 'up' ? '🟢 Terhubung' : '🔴 Gangguan') + (e.type === 'static' ? ' • Static' : ' • PPPoE'), `${e.name} • ${e.router}${e.ip ? ' • ' + e.ip : ''}`); } }
      }
      if (j.events.length) { this.badge(); if (this.popOpen) renderBell(); }
      if (baru.length) { this.pop(baru); if (!(NOTIF_NATIVE && this.enabled)) this.chime(baru.some((e) => e.kind === 'down')); }
    } catch (e) {}
  },
  async start() { if (this.started) return; this.started = true; try { const j = await api('/api/events?since=0'); this.log = (j.events || []).slice().reverse(); this.lastId = j.lastId || 0; this.badge(); } catch (e) {} setInterval(() => this.poll(), 15000); },
};
function renderBell() {
  const st = notifState(); const pb = $('#npPerm');
  pb.innerHTML = st === 'granted' ? '' : st === 'denied' ? `<div class="np-perm-no">Izin notifikasi ditolak. Aktifkan lagi lewat ikon gembok di alamat browser, atau setelan HP → Aplikasi → Notifikasi. Lonceng dan suara tetap jalan.</div>` : st === 'unsupported' ? '' : `<button class="btn pri sm np-allow">🔔 Aktifkan notifikasi ${NOTIF_NATIVE ? 'HP' : 'browser'}</button>`;
  const al = pb.querySelector('.np-allow'); if (al) al.onclick = async () => { const p = await notifEnable(); renderBell(); if (p === 'granted') Notify.show('Notifikasi aktif', cfgCache && cfgCache.appName ? cfgCache.appName : 'Monitor aktif'); else if (p === 'unsupported') toast('Browser ini tidak mendukung notifikasi'); };
  const list = $('#npList');
  if (!Notify.log.length) { list.innerHTML = '<div class="np-empty">Belum ada pemberitahuan.</div>'; return; }
  list.innerHTML = Notify.log.map((e) => { const up = e.kind === 'up'; return `<div class="np-row ${up ? 'up' : 'down'}"><span class="np-dot"></span><div class="np-txt"><b>${esc(e.name)}</b> ${up ? 'terhubung' : 'gangguan/putus'}<small>${esc(e.router)}${e.ip ? ' • ' + esc(e.ip) : ''} • ${fmtDate(e.t)}</small></div></div>`; }).join('');
}
$('#btnBell').onclick = (e) => { e.stopPropagation(); const pop = $('#notifPop'); pop.hidden = !pop.hidden; $('#themePop').hidden = true; $('#addWidgetPop').hidden = true; Notify.popOpen = !pop.hidden; if (!pop.hidden) { Notify.unread = 0; Notify.badge(); renderBell(); } };
Notify.setSound(Notify.sound);
$('#npSound').onclick = (e) => { e.stopPropagation(); Notify.unlock(); Notify.setSound(!Notify.sound); if (Notify.sound) setTimeout(() => Notify.chime(false), 120); };
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => Notify.unlock(), { passive: true }));
$('#npSettings').onclick = () => { $('#notifPop').hidden = true; Notify.popOpen = false; openSettings('notif'); };

/* ---------- Tema ---------- */
const LIGHT_THEMES = new Set(['terang', 'terang-hangat', 'terang-ungu']);
function applyTheme(t) { t = t || ''; document.body.dataset.theme = t; document.body.classList.toggle('light', LIGHT_THEMES.has(t)); try { localStorage.setItem('ppmonTheme', t); } catch (e) {} document.querySelectorAll('#themePop .sw').forEach((b) => b.classList.toggle('active', (b.dataset.theme || '') === t)); const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', LIGHT_THEMES.has(t) ? '#eaeef6' : '#0b1020'); }
applyTheme(localStorage.getItem('ppmonTheme') || '');
function applyAmbient(on) { document.body.classList.toggle('ambient', !!on); try { localStorage.setItem('ppmonAmbient', on ? '1' : '0'); } catch (e) {} const sw = $('#ambSw'); if (sw) sw.classList.toggle('on', !!on); }
applyAmbient(localStorage.getItem('ppmonAmbient') === '1');
$('#ambSw').onclick = (e) => { e.stopPropagation(); applyAmbient(!document.body.classList.contains('ambient')); };
$('#btnTheme').onclick = (e) => { e.stopPropagation(); $('#themePop').hidden = !$('#themePop').hidden; $('#addWidgetPop').hidden = true; };
$('#themePop').addEventListener('click', (e) => { const b = e.target.closest('.sw'); if (!b) return; applyTheme(b.dataset.theme || ''); setTimeout(() => ($('#themePop').hidden = true), 150); });
document.addEventListener('click', (e) => { if (!e.target.closest('#themePop') && !e.target.closest('#btnTheme')) $('#themePop').hidden = true; if (!e.target.closest('#addWidgetPop') && !e.target.closest('#btnAddWidget')) $('#addWidgetPop').hidden = true; if (!e.target.closest('#notifPop') && !e.target.closest('#btnBell') && !e.target.closest('#btnBellM')) { $('#notifPop').hidden = true; Notify.popOpen = false; } });

/* ---------- PWA install ---------- */
let deferred;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#btnInstall').hidden = false; });
$('#btnInstall').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#btnInstall').hidden = true; };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

function applyViewerPerms(pm) {
  pm = pm || {}; S.perms = pm;
  const hb = (id, ok) => { const b = document.getElementById(id); if (b) b.style.display = ok ? '' : 'none'; };
  hb('btnSettings', !!pm.settings);
  hb('btnSfp', !!pm.sfp);
  hb('btnDiag', !!pm.diag);
  hb('btnZt', false); // khusus admin
  hb('btnWidgetSet', false); // viewer tidak boleh ubah setelan widget (ping/uptime/bandwidth)
  // Pelanggan TETAP bisa dilihat akun view. Centang "Jumlah Pelanggan" hanya
  // menentukan angka jumlahnya ditampilkan (ON) atau disensor jadi titik (OFF).
  const pel = document.querySelector('.snav[data-scroll="#custAnchor"]'); if (pel) pel.style.display = '';
  document.body.classList.toggle('no-cust', !pm.custCount);
}

/* ---------- Mulai ---------- */
(async () => {
  renderWidgets(); $('#list').innerHTML = skel();
  let me = {};
  try { me = await api('/api/me'); S.role = me.role; applyBranding(me.appName, me.appIcon, me.appLogo); } catch (e) {}
  document.body.classList.toggle('viewer', S.role === 'viewer');
  if (S.role === 'viewer') { const rc = $('#roleChip'); rc.hidden = false; rc.textContent = '🔧 TEKNISI'; applyViewerPerms(me.myPerms || {}); }
  try { const c = await api('/api/config'); S.interval = c.pollInterval || 3; cfgCache = c; } catch (e) {}
  await loadRouters(); poll(); Notify.start(); verStart();
})();
