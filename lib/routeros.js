// Client MikroTik RouterOS API (port 8728 / 8729 SSL) tanpa library tambahan
'use strict';
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');

function encLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x4000) { n |= 0x8000; return Buffer.from([(n >> 8) & 0xff, n & 0xff]); }
  if (n < 0x200000) { n |= 0xC00000; return Buffer.from([(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]); }
  if (n < 0x10000000) { n = (n | 0xE0000000) >>> 0; return Buffer.from([(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]); }
  const b = Buffer.alloc(5); b[0] = 0xF0; b.writeUInt32BE(n, 1); return b;
}

function decLen(buf, i) {
  if (i >= buf.length) return null;
  const b = buf[i];
  if ((b & 0x80) === 0) return [b, 1];
  if ((b & 0xC0) === 0x80) { if (i + 1 >= buf.length) return null; return [((b & 0x3F) << 8) | buf[i + 1], 2]; }
  if ((b & 0xE0) === 0xC0) { if (i + 2 >= buf.length) return null; return [((b & 0x1F) << 16) | (buf[i + 1] << 8) | buf[i + 2], 3]; }
  if ((b & 0xF0) === 0xE0) { if (i + 3 >= buf.length) return null; return [((b & 0x0F) * 0x1000000) + (buf[i + 1] << 16) + (buf[i + 2] << 8) + buf[i + 3], 4]; }
  if (b === 0xF0) { if (i + 4 >= buf.length) return null; return [buf.readUInt32BE(i + 1), 5]; }
  throw new Error('Protokol API tidak dikenal');
}

class RouterOS {
  constructor(o) {
    this.host = o.host;
    this.port = Number(o.port) || (o.ssl ? 8729 : 8728);
    this.user = o.user || 'admin';
    this.password = o.password || '';
    this.ssl = !!o.ssl;
    this.timeout = o.timeout || 10000;
    this.sock = null;
    this.buf = Buffer.alloc(0);
    this.words = [];
    this.tags = new Map();
    this.tagSeq = 0;
    this.connected = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (e) => { if (!done) { done = true; this.close(); reject(e); } };
      const opts = { host: this.host, port: this.port };
      const onConnect = async () => {
        try {
          this.connected = true;
          await this.login();
          done = true; resolve(this);
        } catch (e) { fail(e); }
      };
      this.sock = this.ssl
        ? tls.connect({ ...opts, rejectUnauthorized: false }, onConnect)
        : net.connect(opts, onConnect);
      this.sock.setTimeout(this.timeout, () => fail(new Error('Timeout konek ke ' + this.host + ':' + this.port)));
      this.sock.on('data', (d) => this._onData(d));
      this.sock.on('error', (e) => { fail(e); this._failAll(e); });
      this.sock.on('close', () => { this.connected = false; this._failAll(new Error('Koneksi API tertutup')); });
    });
  }

  async login() {
    const r = await this.cmd('/login', ['=name=' + this.user, '=password=' + this.password]);
    if (r.done && r.done.ret) { // RouterOS lama (< 6.43)
      const chal = Buffer.from(r.done.ret, 'hex');
      const md5 = crypto.createHash('md5').update(Buffer.concat([Buffer.from([0]), Buffer.from(this.password, 'utf8'), chal])).digest('hex');
      await this.cmd('/login', ['=name=' + this.user, '=response=00' + md5]);
    }
    this.sock.setTimeout(0);
  }

  _write(words) {
    const parts = [];
    for (const w of words) { const b = Buffer.from(w, 'utf8'); parts.push(encLen(b.length), b); }
    parts.push(Buffer.from([0]));
    this.sock.write(Buffer.concat(parts));
  }

  _onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    let i = 0;
    while (true) {
      const l = decLen(this.buf, i);
      if (!l) break;
      const [len, hl] = l;
      if (i + hl + len > this.buf.length) break;
      const w = this.buf.slice(i + hl, i + hl + len).toString('utf8');
      i += hl + len;
      if (len === 0) { const s = this.words; this.words = []; this._onSentence(s); }
      else this.words.push(w);
    }
    this.buf = this.buf.slice(i);
  }

  _onSentence(words) {
    if (!words.length) return;
    const type = words[0];
    const attrs = {}; let tag = null;
    for (const w of words.slice(1)) {
      if (w.startsWith('.tag=')) tag = w.slice(5);
      else if (w[0] === '=') { const k = w.indexOf('=', 1); attrs[w.slice(1, k)] = w.slice(k + 1); }
    }
    if (type === '!fatal') { this._failAll(new Error('RouterOS fatal: ' + (words[1] || ''))); this.close(); return; }
    const p = this.tags.get(tag);
    if (!p) return;
    if (type === '!re') p.re.push(attrs);
    else if (type === '!trap') p.trap = attrs.message || 'Error';
    else if (type === '!done') {
      this.tags.delete(tag); clearTimeout(p.timer);
      if (p.trap) p.reject(new Error(p.trap)); else p.resolve({ re: p.re, done: attrs });
    }
  }

  _failAll(e) {
    for (const [t, p] of this.tags) { clearTimeout(p.timer); p.reject(e); }
    this.tags.clear();
  }

  // partial=true: saat waktu habis, batalkan perintah dan pakai jawaban yang sudah masuk (traceroute)
  cmd(path, params = [], timeout, partial) {
    return new Promise((resolve, reject) => {
      if (!this.sock || !this.connected) return reject(new Error('Belum terhubung'));
      const tag = String(++this.tagSeq);
      const p = { re: [], resolve, reject, trap: null };
      p.timer = setTimeout(() => { this.tags.delete(tag); if (partial) { try { this._write(['/cancel', '=tag=' + tag]); } catch (e) {} return resolve({ re: p.re, done: {} }); } reject(new Error('Timeout perintah ' + path)); }, timeout || this.timeout);
      this.tags.set(tag, p);
      try { this._write([path, ...params, '.tag=' + tag]); } catch (e) { clearTimeout(p.timer); this.tags.delete(tag); reject(e); }
    });
  }

  async print(path, params = [], timeout) {
    const r = await this.cmd(path, params, timeout);
    return r.re;
  }

  close() {
    this.connected = false;
    if (this.sock) { try { this.sock.destroy(); } catch (e) {} }
    this.sock = null;
  }
}

module.exports = { RouterOS };
