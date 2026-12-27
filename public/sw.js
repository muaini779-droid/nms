// Service worker: agar bisa di-install sebagai aplikasi (PWA)
const CACHE = 'pppoe-mon-v3350';
const SHELL = ['/login.html', '/app.css', '/app.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// halaman saat server tidak terjangkau (dulu tulisan hitam tanpa latar, jadi di APK terlihat hitam kosong)
const OFFLINE = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Server tidak terjangkau</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0b1020;color:#e6ebff;font-family:system-ui,Roboto,sans-serif;text-align:center}main{width:100%;max-width:360px}h1{font-size:20px;color:#ff6b7c;margin:0 0 8px}b{color:#ffd479;word-break:break-all}p{color:#a5b0d6;font-size:14.5px;line-height:1.55}button{display:block;width:100%;padding:14px;margin-top:12px;border:0;border-radius:12px;background:#2b6bff;color:#fff;font-size:16px;font-weight:700}#u{background:none;border:1px solid #3a4778;color:#c3cbea}</style></head><body><main><h1>⏱ Timeout: server tidak terjangkau</h1><b id="a"></b><p>Cek IP server Anda. Pastikan STB/PC server menyala dan HP satu jaringan, atau VPN/tunnel aktif.</p><button onclick="location.reload()">COBA LAGI</button><button id="u" hidden>UBAH ALAMAT SERVER</button></main><script>document.getElementById('a').textContent=location.host;if(window.AndroidApp&&AndroidApp.changeServer){var u=document.getElementById('u');u.hidden=false;u.onclick=function(){AndroidApp.changeServer()}}<\/script></body></html>`;
const offline = () => new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const limit = (p, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('timeout')), ms); p.then((r) => { clearTimeout(t); ok(r); }, (e) => { clearTimeout(t); no(e); }); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // buka halaman: tunggu server maksimal 10 detik, lalu tampilkan keterangan timeout
  if (e.request.mode === 'navigate') { e.respondWith(limit(fetch(e.request), 10000).catch(offline)); return; }
  // berkas lain: jaringan dulu, cache sebagai cadangan
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok && r.type === 'basic' && !r.redirected) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); }
      return r;
    }).catch(() => caches.match(e.request).then((m) => m || Response.error()))
  );
});
