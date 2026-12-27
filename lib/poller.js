// Pengambil data tiap MikroTik (polling): PPPoE + Static (Simple Queue),
// ping situs internet, dan event koneksi (untuk notifikasi).
'use strict';
const { RouterOS } = require('./routeros');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function parseDuration(s) {
  if (!s) return 0;
  let t = 0;
  const hms = s.match(/(\d+):(\d+):(\d+)/);
  if (hms) t += (+hms[1]) * 3600 + (+hms[2]) * 60 + (+hms[3]);
  const re = /(\d+)(w|d|h|ms|m|s|us)/g; let m;
  const rest = s.replace(/(\d+):(\d+):(\d+)/, '');
  while ((m = re.exec(rest))) {
    const v = +m[1];
    if (m[2] === 'w') t += v * 604800; else if (m[2] === 'd') t += v * 86400;
    else if (m[2] === 'h') t += v * 3600; else if (m[2] === 'm') t += v * 60;
    else if (m[2] === 's') t += v;
  }
  return t;
}
function parseRosDate(s) {
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  let d = null;
  if (m) d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  else if ((m = s.match(/^([a-z]{3})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/i))) {
    const mo = MONTHS[m[1].toLowerCase()]; if (mo === undefined) return null;
    d = new Date(+m[3], mo, +m[2], +m[4], +m[5], +m[6]);
  }
  if (!d || isNaN(d) || d.getFullYear() < 2000) return null;
  return d.getTime();
}
function parsePingTime(s) {
  if (!s) return null;
  let ms = 0, ok = false; const re = /(\d+(?:\.\d+)?)(ms|us|s)/g; let m;
  while ((m = re.exec(s))) { ok = true; const v = +m[1]; ms += m[2] === 'ms' ? v : m[2] === 'us' ? v / 1000 : v * 1000; }
  return ok ? ms : null;
}
function iconKey(host) {
  const h = (host || '').toLowerCase();
  if (h.includes('facebook') || h.includes('fb.')) return 'fb';
  if (h.includes('tiktok')) return 'tt';
  if (h.includes('youtube') || h.includes('youtu.be') || h.includes('google')) return 'yt';
  if (h.includes('shopee')) return 'sp';
  if (h.includes('instagram')) return 'ig';
  if (h.includes('whatsapp') || h.includes('wa.')) return 'wa';
  return 'gen';
}
const ipOnly = (t) => String(t || '').split('/')[0].split(',')[0].trim();
function isHostTarget(t) {
  const first = String(t || '').split(',')[0].trim(); if (!first) return false;
  const m = first.match(/\/(\d+)/); if (m && +m[1] < 32) return false; // subnet /24 dll -> lewati
  const ip = first.split('/')[0]; const oct = ip.split('.');
  if (oct.length === 4 && oct[3] === '0') return false; // alamat network .0 -> lewati
  return /^\d+\.\d+\.\d+\.\d+$/.test(ip);
}

class RouterPoller {
  constructor(cfg, store, opts) {
    this.cfg = cfg; this.store = store;
    this.getInterval = opts.getInterval; this.getPingServers = opts.getPingServers; this.emit = opts.emitEvent || (() => {});
    this.api = null; this.stopped = false;
    this.secrets = new Map(); this.lastSecrets = 0;
    this.prevCounters = new Map(); this.prevStatus = new Map(); this.bwBase = new Map();
    this.lastSitePing = 0; this.staticIdx = 0; this.prevWan = null;
    this.bwAdd = opts.bwAdd ? (dr, dt) => opts.bwAdd(cfg.id, dr, dt) : () => {};
    this.state = {
      id: cfg.id, name: cfg.name, connected: false, error: 'Menghubungkan...', lastPoll: 0,
      resource: null, traffic: { iface: cfg.wanInterface || '', rx: 0, tx: 0, history: [] }, users: [],
      sites: (this.getPingServers() || []).map((x) => ({ host: x.host, name: x.name, key: iconKey(x.host), status: 'wait', avg: null })),
    };
    this.loop();
  }
  stop() { this.stopped = true; if (this.api) this.api.close(); this.api = null; }

  async ensure() {
    if (this.api && this.api.connected) return this.api;
    if (this.api) this.api.close();
    const c = this.cfg;
    this.api = new RouterOS({ host: c.host, port: c.port, user: c.user, password: c.password, ssl: c.ssl });
    await this.api.connect();
    this.lastSecrets = 0;
    return this.api;
  }
  async loop() {
    while (!this.stopped) {
      const t0 = Date.now();
      try { await this.pollOnce(); this.state.connected = true; this.state.error = null; }
      catch (e) { this.state.connected = false; this.state.error = e.message || String(e); if (this.api) this.api.close(); this.api = null; }
      this.state.lastPoll = Date.now();
      const iv = (this.getInterval() || 3) * 1000;
      await sleep(Math.max(500, (this.state.connected ? iv : 10000) - (Date.now() - t0)));
    }
  }

  async pollOnce() {
    const api = await this.ensure();
    const c = this.cfg; const now = Date.now();
    const doP = c.monPppoe !== false; const doS = !!c.monStatic;

    const jobs = [
      api.print('/system/resource/print'),
      c.wanInterface ? api.print('/interface/monitor-traffic', ['=interface=' + c.wanInterface, '=once='], 8000).catch(() => null) : Promise.resolve(null),
      doP ? api.print('/ppp/active/print') : Promise.resolve([]),
      doP ? api.print('/interface/print', ['?type=pppoe-in', '=.proplist=name,rx-byte,tx-byte']) : Promise.resolve([]),
      doP && (now - this.lastSecrets > 20000) ? api.print('/ppp/secret/print', [], 15000) : Promise.resolve(null),
      doS ? api.print('/queue/simple/print', ['=stats=', '=.proplist=name,target,bytes,rate,disabled,dynamic,comment'], 15000).catch(() => []) : Promise.resolve([]),
      c.wanInterface ? api.print('/interface/print', ['?name=' + c.wanInterface, '=.proplist=rx-byte,tx-byte'], 6000).catch(() => null) : Promise.resolve(null),
      api.print('/ip/firewall/address-list/print', ['?list=' + isoName(c), '=.proplist=address'], 6000).catch(() => []),
      api.print('/system/health/print', [], 5000).catch(() => []),
    ];
    const [res, mon, act, ifs, sec, queues, wanc, isol, health] = await Promise.all(jobs);
    const isolSet = new Set((isol || []).map((x) => String(x.address || '').split('/')[0]));

    const r = res[0] || {};
    // Health: ROS lama = 1 baris {temperature,voltage,...}; ROS baru = banyak baris {name,value}
    let hTemp = null, hVolt = null, hCpuTemp = null;
    const hv = (obj, keys) => { for (const k of keys) if (obj[k] !== undefined && obj[k] !== '') return parseFloat(obj[k]); return null; };
    if (Array.isArray(health) && health.length) {
      if (health.length === 1 && (health[0].temperature !== undefined || health[0].voltage !== undefined)) {
        hTemp = hv(health[0], ['temperature', 'board-temperature1', 'board-temperature']); hVolt = hv(health[0], ['voltage']); hCpuTemp = hv(health[0], ['cpu-temperature']);
      } else {
        for (const row of health) { const nm = String(row.name || '').toLowerCase(); const val = parseFloat(row.value); if (isNaN(val)) continue; if (nm === 'temperature' || nm === 'board-temperature' || nm === 'board-temperature1') { if (hTemp == null) hTemp = val; } else if (nm === 'cpu-temperature') hCpuTemp = val; else if (nm === 'voltage') hVolt = val; }
      }
    }
    this.state.resource = {
      cpu: +r['cpu-load'] || 0, cpuCount: +r['cpu-count'] || 1, uptime: parseDuration(r.uptime),
      version: r.version || '', board: r['board-name'] || '', memFree: +r['free-memory'] || 0, memTotal: +r['total-memory'] || 0,
      temp: hTemp, cpuTemp: hCpuTemp, voltage: hVolt,
    };
    const tr = this.state.traffic; tr.iface = c.wanInterface || '';
    if (mon && mon[0]) { tr.rx = +mon[0]['rx-bits-per-second'] || 0; tr.tx = +mon[0]['tx-bits-per-second'] || 0; } else { tr.rx = 0; tr.tx = 0; }
    tr.history.push({ t: now, rx: tr.rx, tx: tr.tx }); if (tr.history.length > 60) tr.history.shift();
    if (wanc && wanc[0]) { const rx = +wanc[0]['rx-byte'] || 0, tx = +wanc[0]['tx-byte'] || 0; if (this.prevWan) { let dRx = rx - this.prevWan.rx, dTx = tx - this.prevWan.tx; if (dRx < 0) dRx = rx; if (dTx < 0) dTx = tx; this.bwAdd(dRx, dTx); } this.prevWan = { rx, tx }; }

    if (sec) {
      this.secrets = new Map();
      for (const s of sec) { if (s.service && !['any', 'pppoe'].includes(s.service)) continue; this.secrets.set(s.name, s); }
      this.lastSecrets = now;
    }
    const active = new Map();
    for (const a of act) { if (a.service && a.service !== 'pppoe') continue; active.set(a.name, a); }
    const counters = new Map();
    for (const i of ifs) { const m = (i.name || '').match(/^<pppoe-(.*)>$/); counters.set(m ? m[1] : i.name, { rx: +i['rx-byte'] || 0, tx: +i['tx-byte'] || 0 }); }

    const users = [];
    if (doP) this.buildPppoe(users, active, counters, now);
    if (doS) await this.buildStatic(users, queues, api, now);
    for (const u of users) { const ip = String(u.ip || u.target || '').split('/')[0]; u.isolir = !!ip && isolSet.has(ip); }

    // Event koneksi (untuk notifikasi)
    const seen = new Set();
    for (const u of users) {
      seen.add(u.uid);
      const prev = this.prevStatus.get(u.uid);
      if (prev !== undefined && prev !== u.online) {
        this.emit({ t: now, routerId: c.id, router: c.name, name: u.name, type: u.type, kind: u.online ? 'up' : 'down', ip: u.ip || u.target || '' });
      }
      this.prevStatus.set(u.uid, u.online);
    }
    for (const k of [...this.prevStatus.keys()]) if (!seen.has(k)) this.prevStatus.delete(k);

    this.state.users = users;
    this.pingSites(api, now);
  }

  buildPppoe(users, active, counters, now) {
    const id = this.cfg.id;
    const names = new Set([...this.secrets.keys(), ...active.keys()]);
    const newPrev = new Map();
    for (const name of names) {
      const s = this.secrets.get(name) || {}; const a = active.get(name);
      const uid = 'p:' + name;
      const u = { uid, type: 'pppoe', name, online: !!a, profile: s.profile || '', comment: s.comment || '', disabled: s.disabled === 'true' };
      if (a) {
        u.ip = a.address || ''; u.uptimeSec = parseDuration(a.uptime); u.callerId = a['caller-id'] || '';
        const cn = counters.get(name);
        if (cn) {
          u.dl = cn.tx; u.ul = cn.rx;
          const p = this.prevCounters.get(uid);
          if (p && now > p.t) { const dt = (now - p.t) / 1000; u.dlRate = Math.max(0, (cn.tx - p.tx) * 8 / dt); u.ulRate = Math.max(0, (cn.rx - p.rx) * 8 / dt); } else { u.dlRate = 0; u.ulRate = 0; }
          newPrev.set(uid, { rx: cn.rx, tx: cn.tx, t: now });
        } else { u.dl = 0; u.ul = 0; u.dlRate = 0; u.ulRate = 0; }
        if (this.store.get(id, uid)) this.store.del(id, uid);
      } else {
        const llo = parseRosDate(s['last-logged-out']);
        let since = this.store.get(id, uid);
        if (this.prevStatus.get(uid) === true) { since = (llo && Math.abs(now - llo) < 5 * 60000) ? llo : now; this.store.set(id, uid, since); }
        else if (llo && (!since || llo > since)) { since = llo; this.store.set(id, uid, since); }
        u.offlineSince = since || null; u.lastReason = s['last-disconnect-reason'] || '';
        u.ip = (s['remote-address'] || '').split('/')[0] || '';
      }
      users.push(u);
    }
    for (const [k, v] of this.prevCounters) if (k.startsWith('p:') && !newPrev.has(k)) {} // bersih otomatis
    for (const [k, v] of newPrev) this.prevCounters.set(k, v);
    for (const k of [...this.prevCounters.keys()]) if (k.startsWith('p:') && !newPrev.has(k)) this.prevCounters.delete(k);
  }

  async buildStatic(users, queues, api, now) {
    const id = this.cfg.id;
    const list = (queues || []).filter((q) => q.dynamic !== 'true' && q.target && isHostTarget(q.target));
    // ping round-robin untuk status online/offline
    const targets = list.map((q) => ipOnly(q.target)).filter((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
    const batch = targets.slice(this.staticIdx, this.staticIdx + 10);
    this.staticIdx += 10; if (this.staticIdx >= targets.length) this.staticIdx = 0;
    const pres = await Promise.all(batch.map((ip) => api.print('/ping', ['=address=' + ip, '=count=1'], 4000).then((re) => {
      const last = re[re.length - 1] || {}; const recv = last.received !== undefined ? +last.received : (parsePingTime(last.time) !== null ? 1 : 0); return { ip, up: recv > 0 };
    }).catch(() => ({ ip, up: null }))));
    const pingMap = new Map(pres.map((x) => [x.ip, x.up]));

    for (const q of list) {
      const name = q.name || q.target; const uid = 's:' + name; const ip = ipOnly(q.target);
      const bytes = String(q.bytes || '0/0').split('/'); const rate = String(q.rate || '0/0').split('/');
      const u = { uid, type: 'static', name, target: ip, ip, disabled: q.disabled === 'true', comment: q.comment || '', profile: 'static',
        ul: +bytes[0] || 0, dl: +bytes[1] || 0, ulRate: +rate[0] || 0, dlRate: +rate[1] || 0 };
      const pinged = pingMap.get(ip);
      let online;
      if (pinged === null || pinged === undefined) { online = this.prevStatus.get(uid); if (online === undefined) online = (u.dlRate + u.ulRate) > 0; }
      else online = pinged;
      u.online = !!online;
      if (u.online) {
        // Total DL/UL reset tiap akun disconnect: tampilkan pemakaian sejak sesi tersambung (baseline byte queue).
        const wasOnline = this.prevStatus.get(uid) === true;
        let base = this.bwBase.get(uid);
        if (!wasOnline || !base || u.dl < base.dl || u.ul < base.ul) { base = { dl: u.dl, ul: u.ul }; this.bwBase.set(uid, base); }
        u.dl = Math.max(0, u.dl - base.dl); u.ul = Math.max(0, u.ul - base.ul);
        if (this.store.get(id, uid)) this.store.del(id, uid);
      } else {
        this.bwBase.delete(uid); // lepas baseline → saat tersambung lagi, hitung dari 0
        let since = this.store.get(id, uid); if (this.prevStatus.get(uid) === true || !since) { since = since || now; if (this.prevStatus.get(uid) === true) since = now; this.store.set(id, uid, since); } u.offlineSince = since || now;
      }
      users.push(u);
    }
  }

  pingSites(api, now) {
    if (now - this.lastSitePing < 5000) return;
    this.lastSitePing = now;
    const servers = this.getPingServers() || [];
    Promise.all(servers.map(async (site) => {
      try {
        const re = await api.print('/ping', ['=address=' + site.host, '=count=2'], 7000);
        const times = re.map((r) => parsePingTime(r.time)).filter((x) => x !== null);
        const last = re[re.length - 1] || {};
        const recv = last.received !== undefined ? +last.received : times.length;
        let avg = parsePingTime(last['avg-rtt']); if (avg === null && times.length) avg = times.reduce((a, b) => a + b, 0) / times.length;
        return { host: site.host, name: site.name, key: iconKey(site.host), status: recv > 0 ? 'up' : 'down', avg: avg === null ? null : Math.round(avg) };
      } catch (e) { return { host: site.host, name: site.name, key: iconKey(site.host), status: 'err', avg: null }; }
    })).then((r) => { this.state.sites = r; }).catch(() => {});
  }
}

// ---------- Demo ----------
class DemoPoller {
  constructor(cfg, store, opts) {
    this.cfg = cfg; this.getPingServers = opts.getPingServers; this.emit = opts.emitEvent || (() => {}); this.bwAdd = opts.bwAdd ? (dr, dt) => opts.bwAdd(cfg.id, dr, dt) : () => {}; this.stopped = false;
    const now = Date.now(); const nm = ['budi', 'siti', 'andi', 'dewi', 'rudi', 'wati', 'agus', 'rina', 'joko', 'tini', 'eko', 'yuni', 'hadi', 'lina', 'dodi'];
    this.users = [];
    for (let i = 0; i < 44; i++) {
      const online = Math.random() > 0.18;
      this.users.push({ uid: 'p:' + i, type: 'pppoe', name: nm[i % nm.length] + '-rt' + String(1 + (i % 6)).padStart(2, '0') + (i >= nm.length ? '-' + Math.floor(i / nm.length) : ''),
        online, ip: '10.10.' + (1 + (i % 6)) + '.' + (10 + i), callerId: '02:1A:2B:00:' + i.toString(16).toUpperCase().padStart(2, '0') + ':A0', uptimeSec: Math.floor(Math.random() * 900000),
        dl: Math.random() * 40e9, ul: Math.random() * 4e9, profile: ['10M', '20M', '30M'][i % 3], offlineSince: online ? null : now - Math.floor(Math.random() * 3 * 86400000) });
    }
    for (let i = 0; i < 6; i++) {
      const online = Math.random() > 0.2;
      this.users.push({ uid: 's:' + i, type: 'static', name: 'STATIK-' + ['kantor', 'cctv', 'hotspot', 'ruko', 'sekolah', 'warnet'][i], online, ip: '192.168.9.' + (2 + i), target: '192.168.9.' + (2 + i),
        dl: Math.random() * 20e9, ul: Math.random() * 3e9, profile: 'static', offlineSince: online ? null : now - Math.floor(Math.random() * 2 * 86400000) });
    }
    if (this.users[2]) this.users[2].isolir = true; if (this.users[5]) this.users[5].isolir = true;
    this.state = { id: cfg.id, name: cfg.name, demo: true, connected: true, error: null, lastPoll: now, resource: null, traffic: { iface: cfg.wanInterface || 'ether1', rx: 0, tx: 0, history: [] }, users: [], sites: [] };
    this.lastSitePing = 0; this.tick(); this.timer = setInterval(() => this.tick(), 3000);
  }
  stop() { clearInterval(this.timer); }
  tick() {
    const now = Date.now(), dt = 3;
    if (Math.random() < 0.15) { const u = this.users[Math.floor(Math.random() * this.users.length)]; u.online = !u.online; if (u.online) { u.uptimeSec = 0; u.offlineSince = null; } else u.offlineSince = now; this.emit({ t: now, routerId: this.cfg.id, router: this.cfg.name, name: u.name, type: u.type, kind: u.online ? 'up' : 'down', ip: u.ip }); }
    for (const u of this.users) { if (u.online) { if (u.type === 'pppoe') u.uptimeSec += dt; u.dlRate = Math.random() < 0.3 ? Math.random() * 25e6 : Math.random() * 500e3; u.ulRate = u.dlRate * (0.05 + Math.random() * 0.2); u.dl += u.dlRate * dt / 8; u.ul += u.ulRate * dt / 8; } }
    const s = now / 9000; const tr = this.state.traffic;
    tr.rx = (180 + 120 * Math.sin(s) + Math.random() * 60) * 1e6; tr.tx = (25 + 15 * Math.cos(s * 1.3) + Math.random() * 10) * 1e6;
    tr.history.push({ t: now, rx: tr.rx, tx: tr.tx }); if (tr.history.length > 60) tr.history.shift();
    this.bwAdd(tr.rx / 8 * 3, tr.tx / 8 * 3);
    this.state.resource = { cpu: Math.round(18 + 25 * Math.abs(Math.sin(s / 2)) + Math.random() * 10), cpuCount: 4, uptime: 1234567 + Math.floor(now / 1000) % 100000, version: '7.16 (DEMO)', board: 'RB4011 (DEMO)', memFree: 600e6, memTotal: 1024e6, temp: Math.round(42 + 6 * Math.abs(Math.sin(s / 3))), cpuTemp: Math.round(48 + 7 * Math.abs(Math.sin(s / 2.5))), voltage: +(24 + Math.sin(s / 4) * 0.4).toFixed(1) };
    this.state.users = this.users.map((u) => ({ ...u, dlRate: u.online ? u.dlRate : 0, ulRate: u.online ? u.ulRate : 0 }));
    if (now - this.lastSitePing >= 5000) { this.lastSitePing = now; this.state.sites = (this.getPingServers() || []).map((x) => { const r = Math.random(); return { host: x.host, name: x.name, key: iconKey(x.host), status: r > 0.92 ? 'down' : 'up', avg: r > 0.92 ? null : Math.round(8 + Math.random() * 110) }; }); }
    this.state.lastPoll = now;
  }
}

async function pingFromRouter(cfg, ip, count) {
  count = count || 10;
  if (cfg.demo) {
    const base = 5 + Math.random() * 20; const online = Math.random() > 0.1; const replies = [];
    for (let i = 0; i < count; i++) { await sleep(120); const to = !online || Math.random() < 0.12; replies.push({ seq: i + 1, ms: to ? null : +(base + (Math.random() * 10 - 3)).toFixed(1), ttl: to ? null : 64, timeout: to }); }
    const oks = replies.filter((r) => !r.timeout); const recv = oks.length;
    return { sent: count, received: recv, avg: recv ? +(oks.reduce((a, b) => a + b.ms, 0) / recv).toFixed(1) : null, loss: Math.round((1 - recv / count) * 100), replies };
  }
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try {
    await api.connect();
    const re = await api.print('/ping', ['=address=' + ip, '=count=' + count], count * 1500 + 8000);
    const replies = re.map((r, i) => { const ms = parsePingTime(r.time); const to = ms === null || (r.status && /timeout|unreach/i.test(r.status)); return { seq: i + 1, ms: to ? null : ms, ttl: +r.ttl || null, timeout: !!to, status: r.status || '' }; });
    const times = replies.filter((r) => !r.timeout).map((r) => r.ms);
    const last = re[re.length - 1] || {};
    const sent = +last.sent || replies.length || count;
    const received = last.received !== undefined ? +last.received : times.length;
    let avg = parsePingTime(last['avg-rtt']); if (avg === null && times.length) avg = times.reduce((a, b) => a + b, 0) / times.length;
    return { sent, received, avg: avg === null ? null : +avg.toFixed(1), loss: Math.round((1 - received / Math.max(1, sent)) * 100), replies };
  } finally { api.close(); }
}
function friendlyRosError(e) {
  const m = String((e && e.message) || e || '');
  if (/ECONNREFUSED/i.test(m)) return 'Koneksi ditolak — service API MikroTik mati atau port salah. Nyalakan IP > Services > "api" (port 8728) di MikroTik.';
  if (/ETIMEDOUT|timeout|timed out/i.test(m)) return 'Timeout — IP OLT/MikroTik tak terjangkau. Cek IP, kabel, firewall, atau VPN/ZeroTier.';
  if (/EHOSTUNREACH|ENETUNREACH|EHOSTDOWN/i.test(m)) return 'Host tak terjangkau — cek IP & jaringan.';
  if (/ENOTFOUND|EAI_AGAIN/i.test(m)) return 'IP/host tidak dikenal — periksa alamat.';
  if (/cannot log in|login fail|invalid user|not allowed|bad credentials|password/i.test(m)) return 'User / password salah, atau user tak punya izin API.';
  if (/ECONNRESET/i.test(m)) return 'Koneksi terputus — coba matikan SSL atau pakai port 8728 (non-SSL).';
  return m || 'Gagal terhubung';
}
async function testRouter(cfg) {
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try {
    await api.connect();
    let identity = '', version = '', board = '';
    try { const id = await api.print('/system/identity/print', [], 6000); identity = (id[0] && id[0].name) || ''; } catch (e) {}
    try { const rs = await api.print('/system/resource/print', ['=.proplist=version,board-name'], 6000); if (rs[0]) { version = rs[0].version || ''; board = rs[0]['board-name'] || ''; } } catch (e) {}
    let ppp = null; try { const a = await api.print('/ppp/active/print', ['=count-only='], 6000); ppp = Array.isArray(a) ? a.length : null; } catch (e) {}
    return { ok: true, identity, version, board, pppActive: ppp };
  } catch (e) { return { ok: false, error: friendlyRosError(e) }; }
  finally { try { api.close(); } catch (e) {} }
}
async function listInterfaces(cfg) {
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try {
    await api.connect();
    const re = await api.print('/interface/print', ['=.proplist=name,type,running']);
    return re.filter((i) => !['pppoe-in', 'l2tp-in', 'pptp-in', 'ovpn-in', 'sstp-in'].includes(i.type)).map((i) => ({ name: i.name, type: i.type, running: i.running === 'true' }));
  } finally { api.close(); }
}

async function interfaceRates(cfg, names) {
  names = (names || []).filter(Boolean).slice(0, 10);
  if (!names.length) return [];
  if (cfg.demo) { const b = [320, 140, 85, 45, 28]; return names.map((n, i) => { const base = b[i % b.length]; return { name: n, rx: Math.round((base + Math.random() * base * 0.3) * 1e6), tx: Math.round((base * 0.12 + Math.random() * base * 0.06) * 1e6), running: true }; }); }
  const api = rosApi(cfg); await api.connect();
  try {
    const rows = await api.print('/interface/monitor-traffic', ['=interface=' + names.join(','), '=once='], 8000).catch(() => []);
    return names.map((n, i) => { let r = (rows || []).find((x) => String(x.name) === n); if (!r && rows && rows.length === names.length) r = rows[i]; r = r || {}; return { name: n, rx: +(r['rx-bits-per-second'] || 0), tx: +(r['tx-bits-per-second'] || 0), running: r['rx-bits-per-second'] !== undefined }; });
  } finally { try { api.close(); } catch (e) {} }
}
async function listProfiles(cfg) {
  if (cfg.demo) return ['10M', '20M', '30M', '50M', '100M', 'Unlimited'];
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try { await api.connect(); const re = await api.print('/ppp/profile/print', ['=.proplist=name']); return re.map((x) => x.name).filter(Boolean); }
  finally { api.close(); }
}
async function setClientProfile(cfg, name, profile) {
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try {
    await api.connect();
    const secs = await api.print('/ppp/secret/print', ['?name=' + name, '=.proplist=.id']);
    if (!secs.length) throw new Error('Secret "' + name + '" tidak ditemukan');
    await api.cmd('/ppp/secret/set', ['=.id=' + secs[0]['.id'], '=profile=' + profile]);
    return { ok: true };
  } finally { api.close(); }
}

// Ubah komentar secret. fn(komentar terbaru) -> komentar baru, atau null kalau tidak perlu diubah.
// Komentar selalu dibaca ulang dulu, supaya isian Billing yang baru masuk tidak tertimpa.
async function editComments(cfg, items) {
  const api = rosApi(cfg); await api.connect(); const out = [];
  try {
    for (const it of items) {
      try {
        const s = (await api.print('/ppp/secret/print', ['?name=' + it.name, '=.proplist=.id,name,comment'])).find((x) => x.name === it.name);
        if (!s) { out.push({ name: it.name, missing: true }); continue; }
        const lama = s.comment || '', baru = it.fn(lama);
        if (baru !== null && baru !== lama) await api.cmd('/ppp/secret/set', ['=.id=' + s['.id'], '=comment=' + baru]);
        out.push({ name: it.name, ok: true, comment: baru === null ? lama : baru });
      } catch (e) { out.push({ name: it.name, error: e.message }); if (/permission|tertutup|timeout/i.test(e.message)) break; }
    }
    return out;
  } finally { api.close(); }
}
const ISOLIR_LIST = 'ADRESS IP POOL ISOLIR';
// nama address-list dari menu Isolir berlaku untuk semua MikroTik
let isoGlobal = ''; const setIsoName = (n) => { isoGlobal = String(n || '').trim(); };
const isoName = (cfg) => (cfg && cfg.isolirList) || isoGlobal || ISOLIR_LIST;
function rosApi(cfg) { return new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl }); }
async function isolirSet(cfg, ip, name, on) {
  ip = String(ip || '').trim().replace(/\/32$/, ''); if (on && !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error('IP tidak valid'); if (!ip) throw new Error('IP pelanggan tidak diketahui');
  const list = isoName(cfg);
  if (cfg.demo) return { ok: true, demo: true };
  const api = rosApi(cfg); await api.connect();
  try {
    const found = await api.print('/ip/firewall/address-list/print', ['?list=' + list, '?address=' + ip, '=.proplist=.id']);
    if (on) { if (!found.length) await api.cmd('/ip/firewall/address-list/add', ['=list=' + list, '=address=' + ip, '=comment=' + String(name || '').slice(0, 60)]); }
    else { if (!found.length) throw new Error('IP ' + ip + ' tidak ada di address-list'); for (const f of found) await api.cmd('/ip/firewall/address-list/remove', ['=.id=' + f['.id']]); }
    return { ok: true, isolir: !!on };
  } finally { api.close(); }
}
async function isolirList(cfg) {
  const list = isoName(cfg);
  if (cfg.demo) return [{ address: '10.10.10.5', comment: 'budi-rt01', name: 'budi-rt01', type: 'pppoe', id: '*1' }, { address: '192.168.9.2', comment: '', name: 'STATIK-kantor', type: 'static', id: '*2' }];
  const api = rosApi(cfg); await api.connect();
  try {
    const [rows, secs, queues] = await Promise.all([
      api.print('/ip/firewall/address-list/print', ['?list=' + list, '=.proplist=address,comment,.id']),
      api.print('/ppp/secret/print', ['=.proplist=name,remote-address']).catch(() => []),
      api.print('/queue/simple/print', ['=.proplist=name,target']).catch(() => []),
    ]);
    const nameByIp = new Map(), typeByIp = new Map();
    for (const s of (secs || [])) { const ip = String(s['remote-address'] || '').split('/')[0].trim(); if (ip) { nameByIp.set(ip, s.name); typeByIp.set(ip, 'pppoe'); } }
    for (const q of (queues || [])) { const ip = String(q.target || '').split(',')[0].split('/')[0].trim(); if (ip && !nameByIp.has(ip)) { nameByIp.set(ip, q.name || ip); typeByIp.set(ip, 'static'); } }
    return (rows || []).map((x) => { const ip = String(x.address).split('/')[0]; const nm = x.comment || nameByIp.get(ip) || ''; return { address: x.address, comment: x.comment || '', name: nm, type: typeByIp.get(ip) || '', id: x['.id'] }; });
  } finally { api.close(); }
}
async function deletePppoe(cfg, name) {
  name = String(name || '').trim(); if (!name) throw new Error('Nama akun kosong');
  if (cfg.demo) return { ok: true, demo: true, removed: 1 };
  const api = rosApi(cfg); await api.connect();
  try {
    const sec = await api.print('/ppp/secret/print', ['?name=' + name, '=.proplist=.id']);
    for (const s of sec) await api.cmd('/ppp/secret/remove', ['=.id=' + s['.id']]);
    try { const act = await api.print('/ppp/active/print', ['?name=' + name, '=.proplist=.id']); for (const a of act) await api.cmd('/ppp/active/remove', ['=.id=' + a['.id']]); } catch (e) {}
    if (!sec.length) throw new Error('Akun "' + name + '" tidak ditemukan');
    return { ok: true, removed: sec.length };
  } finally { api.close(); }
}
async function listSecrets(cfg) {
  if (cfg.demo) return [{ name: 'budi-rt01', remote: '10.10.10.5', profile: '10M', type: 'pppoe' }, { name: 'siti-rt02', remote: '10.10.10.6', profile: '20M', type: 'pppoe' }, { name: 'andi-rt03', remote: '10.10.10.7', profile: '10M', type: 'pppoe' }, { name: 'STATIK-kantor', remote: '192.168.9.2', profile: 'static', type: 'static' }, { name: 'STATIK-cctv', remote: '192.168.9.3', profile: 'static', type: 'static' }];
  const api = rosApi(cfg); await api.connect();
  try {
    const [secs, act, queues] = await Promise.all([
      api.print('/ppp/secret/print', ['=.proplist=name,remote-address,profile']),
      api.print('/ppp/active/print', ['=.proplist=name,address']).catch(() => []),
      api.print('/queue/simple/print', ['=.proplist=name,target,dynamic']).catch(() => []),
    ]);
    // tanpa Remote Address di secret: pakai IP yang sedang aktif (dinamis)
    const aktif = new Map((act || []).map((x) => [x.name, String(x.address || '')]));
    const out = (secs || []).map((x) => { const tetap = String(x['remote-address'] || '').split('/')[0], ip = /^\d+\.\d+\.\d+\.\d+$/.test(tetap) ? tetap : ''; return { name: x.name, remote: ip || aktif.get(x.name) || '', dyn: !ip && aktif.has(x.name), profile: x.profile || '', type: 'pppoe' }; });
    for (const q of (queues || [])) { if (q.dynamic === 'true') continue; const ip = String(q.target || '').split(',')[0].split('/')[0].trim(); if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) out.push({ name: q.name || ip, remote: ip, profile: 'static', type: 'static' }); }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true }));
  } finally { api.close(); }
}
async function checkPppoe(cfg, q) {
  if (cfg.demo) return { nameExists: ['budi-rt01', 'siti-rt02', 'andi-rt03'].includes(String(q.name || '').toLowerCase()), ipExists: (q.remoteIp === '10.10.10.5') ? 'budi-rt01' : false };
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try {
    await api.connect();
    let nameExists = false, ipExists = false;
    if (q.name) { const r = await api.print('/ppp/secret/print', ['?name=' + q.name, '=.proplist=name']); nameExists = r.length > 0; }
    if (q.remoteIp) { const r = await api.print('/ppp/secret/print', ['?remote-address=' + q.remoteIp, '=.proplist=name']); ipExists = r.length ? r[0].name : false; }
    return { nameExists, ipExists };
  } finally { api.close(); }
}
async function createPppoe(cfg, d) {
  if (!d.name) throw new Error('Nama wajib diisi');
  if (cfg.demo) { const c = await checkPppoe(cfg, d); if (c.nameExists) throw new Error('Nama "' + d.name + '" sudah ada (demo)'); if (c.ipExists) throw new Error('IP remote sudah dipakai: ' + c.ipExists + ' (demo)'); return { ok: true, demo: true }; }
  const api = new RouterOS({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ssl: cfg.ssl });
  try {
    await api.connect();
    const byName = await api.print('/ppp/secret/print', ['?name=' + d.name, '=.proplist=name']);
    if (byName.length) throw new Error('Nama "' + d.name + '" sudah ada di secret');
    if (d.remoteIp) { const byIp = await api.print('/ppp/secret/print', ['?remote-address=' + d.remoteIp, '=.proplist=name']); if (byIp.length) throw new Error('IP remote ' + d.remoteIp + ' sudah dipakai oleh: ' + byIp[0].name); }
    const params = ['=name=' + d.name, '=password=' + (d.password || ''), '=service=pppoe'];
    if (d.profile) params.push('=profile=' + d.profile);
    if (d.localIp) params.push('=local-address=' + d.localIp);
    if (d.remoteIp) params.push('=remote-address=' + d.remoteIp);
    await api.cmd('/ppp/secret/add', params);
    return { ok: true };
  } finally { api.close(); }
}
// ====== Monitor redaman SFP (MikroTik/CRS tersendiri) ======
async function readSfp(cfg, max) {
  max = Math.min(10, Math.max(1, max || 10));
  const api = rosApi(cfg);
  const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : null; };
  try {
    await api.connect();
    let eths = [];
    try { eths = await api.print('/interface/ethernet/print', ['=.proplist=name,running,disabled'], 8000); } catch (e) {}
    const sfpFirst = eths.filter((e) => /sfp/i.test(e.name || ''));
    const list = (sfpFirst.length ? sfpFirst : eths).slice(0, 28);
    const out = [];
    for (const e of list) {
      if (out.length >= max) break;
      let m = null;
      try { const r = await api.print('/interface/ethernet/monitor', ['=numbers=' + e.name, '=once='], 6000); m = Array.isArray(r) ? r[0] : r; } catch (x) { continue; }
      if (!m) continue;
      const present = m['sfp-module-present'];
      const rx = m['sfp-rx-power'], tx = m['sfp-tx-power'];
      if (rx === undefined && tx === undefined && present !== 'true') continue;
      out.push({ name: e.name, status: m.status || (e.running === 'true' ? 'link-ok' : 'no-link'), rxPower: num(rx), txPower: num(tx), temp: num(m['sfp-temperature']), voltage: num(m['sfp-supply-voltage']), bias: num(m['sfp-tx-bias-current']), vendor: m['sfp-vendor-name'] || '', part: m['sfp-vendor-part-number'] || '', wavelength: m['sfp-wavelength'] || '', present: present === 'true' });
    }
    return { ok: true, sfp: out };
  } catch (e) { return { ok: false, error: friendlyRosError(e) }; }
  finally { try { api.close(); } catch (e) {} }
}
function demoSfp() {
  const r = (a, b) => +(a + Math.random() * (b - a)).toFixed(2);
  return { ok: true, demo: true, sfp: [
    { name: 'sfp-sfpplus1', status: 'link-ok', rxPower: r(-18, -8), txPower: r(-3, 2), temp: r(38, 48), voltage: r(3.25, 3.35), bias: r(20, 40), vendor: 'OEM', part: 'SFP+ LR', wavelength: '1310', present: true },
    { name: 'sfp-sfpplus2', status: 'link-ok', rxPower: r(-24, -9), txPower: r(-3, 2), temp: r(38, 48), voltage: r(3.25, 3.35), bias: r(20, 40), vendor: 'OEM', part: 'SFP+ LR', wavelength: '1310', present: true },
    { name: 'sfp1', status: 'no-link', rxPower: null, txPower: r(-3, 2), temp: r(38, 48), voltage: r(3.25, 3.35), bias: r(20, 40), vendor: 'OEM', part: 'SFP GE', wavelength: '1310', present: true },
  ] };
}
async function listNetworks(cfg) {
  const api = rosApi(cfg);
  try { await api.connect(); return (await api.print('/ip/address/print', ['=.proplist=address,disabled'], 8000)).filter((x) => x.disabled !== 'true').map((x) => x.address); } finally { api.close(); }
}
module.exports = { editComments, setIsoName, isoName, listNetworks, friendlyRosError, RouterPoller, DemoPoller, pingFromRouter, testRouter, listInterfaces, listProfiles, setClientProfile, checkPppoe, createPppoe, isolirSet, isolirList, deletePppoe, listSecrets, interfaceRates, readSfp, demoSfp, parseDuration, parseRosDate, parsePingTime };
