// Script Generator MikroTik. Dibuat di server supaya kunci lisensi tidak bisa dilewati dari browser.
'use strict';
const q = (s) => '"' + String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120).replace(/[\\"$?]/g, '\\$&') + '"';
const bad = (m) => { throw new Error(m); };
const isIp = (s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every((n) => +n < 256);
const n2 = (ip) => ip.split('.').reduce((a, b) => a * 256 + +b, 0), s2 = (n) => [24, 16, 8, 0].map((k) => Math.floor(n / 2 ** k) % 256).join('.');
const ip = (s, l) => { s = String(s || '').trim(); return isIp(s) ? s : bad(l + ': IP tidak valid'); };
const name = (s, l) => { s = String(s || '').trim(); return s ? s : bad(l + ' belum diisi'); };
const words = (s) => String(s || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
const int = (s, a, b, l) => { const n = +s; return Number.isInteger(n) && n >= a && n <= b ? n : bad(l + ' harus ' + a + '-' + b); };
// 192.168.10.1/24 -> jaringan, rentang DHCP tanpa IP gateway
function net(s, l) {
  const m = String(s || '').trim().match(/^([\d.]+)\/(\d{1,2})$/); if (!m || !isIp(m[1]) || +m[2] < 16 || +m[2] > 29) bad(l + ': tulis seperti 192.168.10.1/24 (prefix 16-29)');
  const size = 2 ** (32 - m[2]), g = n2(m[1]), b = Math.floor(g / size) * size, a = b + 1, z = b + size - 2; if (g < a || g > z) bad(l + ': IP itu alamat jaringan/broadcast, pakai IP lain');
  const r = []; if (g > a) r.push(s2(a) + '-' + s2(g - 1)); if (g < z) r.push(s2(g + 1) + '-' + s2(z)); return { gw: m[1], cidr: m[1] + '/' + m[2], net: s2(b) + '/' + m[2], pool: r.join(',') };
}
const dns = (s) => words(s || '8.8.8.8,1.1.1.1').map((x) => ip(x, 'DNS')).join(',');
const head = (t, note) => `# ===== ${t} =====\n# Dibuat dengan NMS MONITOR NETWORK. Baca dulu, lalu paste di New Terminal.\n${(note || []).map((x) => '# ! ' + x + '\n').join('')}/system backup save name=sebelum-script-nms\n`;
const sec = (t, ...l) => `\n# --- ${t}\n` + l.flat().filter(Boolean).join('\n') + '\n';
const V = { k: 'ver', l: 'Versi RouterOS', type: 'select', opts: [['7', 'v7'], ['6', 'v6']], def: '7' };
const WAN = { k: 'wan', l: 'Interface internet (WAN)', def: 'ether1' };

const TOOLS = [
  { id: 'basic', free: true, icon: '🧱', name: 'Konfigurasi Dasar MikroTik', desc: 'Router baru sampai bisa internetan: WAN, LAN, DHCP, DNS, NAT, dan firewall dasar.',
    fields: [V, { k: 'id', l: 'Nama router', def: 'RB-UTAMA' }, WAN,
      { k: 'mode', l: 'Sumber internet', type: 'select', opts: [['dhcp', 'Otomatis (DHCP dari modem)'], ['static', 'IP statis'], ['pppoe', 'PPPoE (user & password ISP)']], def: 'dhcp' },
      { k: 'wip', l: 'IP WAN', ph: '192.168.1.2/24', show: ['mode', 'static'] }, { k: 'wgw', l: 'Gateway ISP', ph: '192.168.1.1', show: ['mode', 'static'] },
      { k: 'user', l: 'Username PPPoE', show: ['mode', 'pppoe'] }, { k: 'pass', l: 'Password PPPoE', show: ['mode', 'pppoe'] },
      { k: 'ports', l: 'Port LAN (pisah koma)', def: 'ether2,ether3,ether4,ether5' }, { k: 'lan', l: 'IP LAN', def: '192.168.10.1/24' }, { k: 'dns', l: 'DNS', def: '8.8.8.8,1.1.1.1' },
      { k: 'tz', l: 'Zona waktu', type: 'select', opts: [['Asia/Jakarta', 'WIB'], ['Asia/Makassar', 'WITA'], ['Asia/Jayapura', 'WIT']], def: 'Asia/Jakarta' }],
    gen(p) {
      const wan = name(p.wan, 'Interface WAN'), L = net(p.lan, 'IP LAN'), D = dns(p.dns), ports = words(p.ports); if (!ports.length) bad('Port LAN belum diisi'); if (ports.includes(wan)) bad('Port WAN tidak boleh ikut di port LAN');
      const out = p.mode === 'pppoe' ? 'pppoe-WAN' : wan;
      const w = p.mode === 'static' ? [`/ip address add address=${net(p.wip, 'IP WAN').cidr} interface=${q(wan)} comment="WAN"`, `/ip route add dst-address=0.0.0.0/0 gateway=${ip(p.wgw, 'Gateway ISP')} comment="WAN"`]
        : p.mode === 'pppoe' ? [`/interface pppoe-client add name=pppoe-WAN interface=${q(wan)} user=${q(name(p.user, 'Username PPPoE'))} password=${q(p.pass)} add-default-route=yes use-peer-dns=no disabled=no`]
          : [`/ip dhcp-client add interface=${q(wan)} add-default-route=yes use-peer-dns=no disabled=no comment="WAN"`];
      return head('KONFIGURASI DASAR', ['Untuk router kosong (System > Reset Configuration, centang No Default Configuration).', 'Sambungkan Winbox lewat MAC Address, karena IP bisa berubah saat script jalan.', 'Akses Winbox/API dari sisi WAN ditutup. Kalau STB NMS ada di sisi WAN, izinkan IP-nya dulu.'])
        + sec('Identitas & waktu', `/system identity set name=${q(name(p.id, 'Nama router'))}`, `/system clock set time-zone-name=${/^Asia\/(Jakarta|Makassar|Jayapura)$/.test(p.tz) ? p.tz : 'Asia/Jakarta'}`, p.ver === '6' ? '/system ntp client set enabled=yes server-dns-names=id.pool.ntp.org' : ['/system ntp client set enabled=yes', '/system ntp client servers add address=id.pool.ntp.org'])
        + sec('Internet (WAN)', w)
        + sec('Jaringan lokal (LAN)', '/interface bridge add name=bridge-LAN', ports.map((x) => `/interface bridge port add bridge=bridge-LAN interface=${q(x)}`), `/ip address add address=${L.cidr} interface=bridge-LAN comment="LAN"`)
        + sec('DHCP server', `/ip pool add name=pool-LAN ranges=${L.pool}`, '/ip dhcp-server add name=dhcp-LAN interface=bridge-LAN address-pool=pool-LAN lease-time=1d disabled=no', `/ip dhcp-server network add address=${L.net} gateway=${L.gw} dns-server=${L.gw}`)
        + sec('DNS & NAT', `/ip dns set servers=${D} allow-remote-requests=yes`, `/ip firewall nat add chain=srcnat out-interface=${q(out)} action=masquerade comment="Internet LAN"`)
        + sec('Firewall dasar', '/ip firewall filter add chain=input connection-state=established,related,untracked action=accept comment="NMS dasar"', '/ip firewall filter add chain=input connection-state=invalid action=drop comment="NMS dasar"', '/ip firewall filter add chain=input protocol=icmp action=accept comment="NMS dasar"', `/ip firewall filter add chain=input in-interface=${q(out)} action=drop comment="NMS dasar: tutup akses dari internet"`, '/ip firewall filter add chain=forward connection-state=established,related,untracked action=accept comment="NMS dasar"', '/ip firewall filter add chain=forward connection-state=invalid action=drop comment="NMS dasar"', '/ip service disable telnet,ftp')
        + '\n# Terakhir: ganti password admin di System > Users.\n';
    } },
  { id: 'lb', free: true, icon: '⚖️', name: 'Load Balance & Failover', desc: 'Gabung 2 sampai 4 ISP. PCC membagi beban, Failover pindah otomatis kalau ISP utama mati.',
    fields: [V, { k: 'mode', l: 'Metode', type: 'select', opts: [['pcc', 'PCC (bagi beban + failover)'], ['fo', 'Failover saja']], def: 'pcc' }, { k: 'n', l: 'Jumlah ISP', type: 'select', opts: [['2', '2 ISP'], ['3', '3 ISP'], ['4', '4 ISP']], def: '2' },
      { k: 'lan', l: 'Interface LAN', def: 'bridge-LAN', show: ['mode', 'pcc'] },
      ...[1, 2, 3, 4].flatMap((i) => { const s = i > 2 ? { show: ['n', ...(i === 3 ? ['3', '4'] : ['4'])] } : {}; return [{ k: 'if' + i, l: `ISP ${i} — interface`, def: 'ether' + i, half: true, ...s }, { k: 'gw' + i, l: `ISP ${i} — gateway`, ph: i === 1 ? '192.168.1.1' : `192.168.${i}.1`, hint: i === 1 ? 'Kalau ISP pakai PPPoE, isi nama interface PPPoE-nya di kedua kolom.' : '', half: true, ...s }, { k: 'w' + i, l: `ISP ${i} — bobot kecepatan`, type: 'number', def: '1', show: s.show || ['mode', 'pcc'], pcc: true, hint: i === 1 ? 'Contoh: ISP 100M dan 50M, isi 2 dan 1.' : '' }]; })],
    gen(p) {
      const n = int(p.n, 2, 4, 'Jumlah ISP'), v6 = p.ver === '6', I = []; for (let i = 1; i <= n; i++) { const f = name(p['if' + i], 'Interface ISP ' + i), g = name(p['gw' + i], 'Gateway ISP ' + i); if (!isIp(g) && g !== f) bad(`Gateway ISP ${i}: isi IP, atau nama interface yang sama (khusus PPPoE)`); I.push({ i, f, g: isIp(g) ? g : q(g), w: p.mode === 'pcc' ? int(p['w' + i] || 1, 1, 10, 'Bobot ISP ' + i) : 1 }); }
      if (new Set(I.map((x) => x.f)).size !== n) bad('Interface tiap ISP harus berbeda');
      const note = ['Matikan dulu Add Default Route di DHCP Client / PPPoE Client tiap ISP, dan hapus default route lama.', 'Gateway DHCP bisa berubah. Lebih aman minta IP statis di modem.'];
      const nat = sec('NAT tiap ISP', I.map((x) => `/ip firewall nat add chain=srcnat out-interface=${q(x.f)} action=masquerade comment="LB ISP${x.i}"`));
      if (p.mode !== 'pcc') {
        const cek = ['8.8.8.8', '1.1.1.1', '9.9.9.9', '208.67.222.222'];
        return head('FAILOVER ' + n + ' ISP', [...note, 'ISP 1 = utama. Yang dicek adalah internetnya, bukan cuma modemnya.', 'IP pengecek (' + cek.slice(0, n).join(', ') + ') hanya lewat ISP masing-masing, jadi jangan dipakai sebagai DNS utama.'])
          + sec('IP pengecek internet', I.map((x) => `/ip route add dst-address=${cek[x.i - 1]}/32 gateway=${x.g} scope=10 comment="CEK ISP${x.i}"`))
          + sec('Default route bertingkat', I.map((x) => `/ip route add dst-address=0.0.0.0/0 gateway=${cek[x.i - 1]} distance=${x.i} target-scope=11 check-gateway=ping comment="FAILOVER ISP${x.i}"`)) + nat;
      }
      const lan = name(p.lan, 'Interface LAN'); if (I.some((x) => x.f === lan)) bad('Interface LAN tidak boleh sama dengan ISP'); const tot = I.reduce((a, x) => a + x.w, 0); let k = 0;
      const pcc = I.flatMap((x) => Array.from({ length: x.w }, () => `/ip firewall mangle add chain=prerouting in-interface=${q(lan)} connection-mark=no-mark dst-address-type=!local per-connection-classifier=both-addresses:${tot}/${k++} action=mark-connection new-connection-mark=conn-ISP${x.i} passthrough=yes comment="LB PCC"`));
      return head('LOAD BALANCE PCC ' + n + ' ISP', [...note, 'FastTrack dimatikan, karena membuat load balance tidak jalan.', 'Total speedtest 1 perangkat tetap mengikuti 1 ISP. Beban dibagi per koneksi, bukan dijumlahkan.'])
        + sec('Alamat lokal & FastTrack', ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'].map((x) => `/ip firewall address-list add list=LOKAL address=${x}`), '/ip firewall filter disable [find action=fasttrack-connection]')
        + (v6 ? '' : sec('Tabel routing (v7)', I.map((x) => `/routing table add name=ke-ISP${x.i} fib`)))
        + sec('Mangle: trafik lokal dilewati', `/ip firewall mangle add chain=prerouting in-interface=${q(lan)} dst-address-list=LOKAL action=accept comment="LB lokal"`)
        + sec('Mangle: koneksi dari internet dibalas lewat ISP yang sama', I.map((x) => `/ip firewall mangle add chain=prerouting in-interface=${q(x.f)} connection-mark=no-mark action=mark-connection new-connection-mark=conn-ISP${x.i} passthrough=yes comment="LB masuk"`))
        + sec('Mangle: bagi koneksi (PCC)', pcc)
        + sec('Mangle: arahkan ke ISP', I.flatMap((x) => [`/ip firewall mangle add chain=prerouting in-interface=${q(lan)} connection-mark=conn-ISP${x.i} action=mark-routing new-routing-mark=ke-ISP${x.i} passthrough=no comment="LB rute"`, `/ip firewall mangle add chain=output connection-mark=conn-ISP${x.i} action=mark-routing new-routing-mark=ke-ISP${x.i} passthrough=no comment="LB rute"`]))
        + sec('Route tiap ISP', I.map((x) => `/ip route add dst-address=0.0.0.0/0 gateway=${x.g} ${v6 ? 'routing-mark' : 'routing-table'}=ke-ISP${x.i} check-gateway=ping comment="LB ISP${x.i}"`))
        + sec('Route cadangan (failover)', I.map((x) => `/ip route add dst-address=0.0.0.0/0 gateway=${x.g} distance=${x.i} check-gateway=ping comment="LB cadangan ISP${x.i}"`)) + nat;
    } },
  { id: 'pppoe', icon: '👥', name: 'PPPoE Server + Paket', desc: 'Server PPPoE, pool IP, dan profil kecepatan tiap paket.',
    fields: [{ k: 'if', l: 'Interface ke pelanggan', def: 'bridge-LAN' }, WAN, { k: 'lan', l: 'IP gateway pelanggan', def: '10.10.10.1/24' }, { k: 'paket', l: 'Paket (upload/download, pisah koma)', def: '10M/10M,20M/20M,30M/30M' }, { k: 'dns', l: 'DNS', def: '8.8.8.8,1.1.1.1' }],
    gen(p) {
      const L = net(p.lan, 'IP gateway'), D = dns(p.dns), P = words(p.paket).map((x) => { const m = x.toUpperCase().match(/^(\d+[KM])(?:\/(\d+[KM]))?$/); return m ? [m[1], m[2] || m[1]] : bad('Paket "' + x.slice(0, 20) + '" salah. Contoh: 10M/20M'); }); if (!P.length) bad('Paket belum diisi'); const nm = (x) => 'PAKET-' + (x[0] === x[1] ? x[0] : x[0] + '-' + x[1]);
      return head('PPPOE SERVER') + sec('Pool & profil', `/ip pool add name=pool-PPPOE ranges=${L.pool}`, P.map((x) => `/ppp profile add name=${nm(x)} local-address=${L.gw} remote-address=pool-PPPOE dns-server=${D} rate-limit=${x[0]}/${x[1]} only-one=yes`))
        + sec('Server', `/interface pppoe-server server add service-name=PPPOE interface=${q(name(p.if, 'Interface'))} default-profile=${nm(P[0])} authentication=pap,chap,mschap2 one-session-per-host=yes disabled=no`)
        + sec('Internet pelanggan', `/ip firewall nat add chain=srcnat src-address=${L.net} out-interface=${q(name(p.wan, 'Interface WAN'))} action=masquerade comment="PPPoE"`) + sec('Contoh akun (bisa juga lewat NMS: Pengaturan > Buat PPPoE)', `# /ppp secret add name=budi password=rahasia service=pppoe profile=${nm(P[0])}`);
    } },
  { id: 'hotspot', icon: '📶', name: 'Hotspot Voucher', desc: 'Hotspot lengkap dengan halaman login, DHCP, dan profil kecepatan.',
    fields: [{ k: 'if', l: 'Interface hotspot', def: 'ether5' }, WAN, { k: 'lan', l: 'IP hotspot', def: '172.16.20.1/24' }, { k: 'dn', l: 'Alamat halaman login', def: 'login.hotspot.net' }, { k: 'rate', l: 'Kecepatan per user (upload/download)', def: '3M/5M' }, { k: 'share', l: 'Perangkat per voucher', type: 'number', def: '1' }],
    gen(p) {
      const L = net(p.lan, 'IP hotspot'), f = q(name(p.if, 'Interface')); if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(p.dn || '')) bad('Alamat halaman login tidak valid'); if (!/^\d+[kM]\/\d+[kM]$/i.test(p.rate || '')) bad('Kecepatan salah. Contoh: 3M/5M');
      return head('HOTSPOT', ['Interface hotspot jangan jadi anggota bridge LAN.']) + sec('IP & DHCP', `/ip address add address=${L.cidr} interface=${f} comment="HOTSPOT"`, `/ip pool add name=pool-HOTSPOT ranges=${L.pool}`, `/ip dhcp-server add name=dhcp-HOTSPOT interface=${f} address-pool=pool-HOTSPOT lease-time=1h disabled=no`, `/ip dhcp-server network add address=${L.net} gateway=${L.gw} dns-server=${L.gw}`, '/ip dns set allow-remote-requests=yes')
        + sec('Hotspot', `/ip hotspot profile add name=prof-HOTSPOT hotspot-address=${L.gw} dns-name=${p.dn} login-by=http-chap,cookie html-directory=hotspot`, `/ip hotspot add name=HOTSPOT interface=${f} address-pool=pool-HOTSPOT profile=prof-HOTSPOT addresses-per-mac=2 disabled=no`, `/ip hotspot user profile add name=VOUCHER rate-limit=${p.rate} shared-users=${int(p.share, 1, 50, 'Perangkat per voucher')}`)
        + sec('Internet', `/ip firewall nat add chain=srcnat src-address=${L.net} out-interface=${q(name(p.wan, 'Interface WAN'))} action=masquerade comment="HOTSPOT"`) + sec('Contoh voucher', '# /ip hotspot user add name=ABC123 password=ABC123 profile=VOUCHER limit-uptime=1d');
    } },
  { id: 'vlan', icon: '🔀', name: 'VLAN + DHCP', desc: 'Beberapa VLAN sekaligus, masing-masing dengan IP dan DHCP.',
    fields: [{ k: 'if', l: 'Interface induk (ke OLT / switch)', def: 'ether2' }, { k: 'list', l: 'Daftar VLAN: id nama ip/prefix (satu per baris)', type: 'area', def: '100 PPPOE 10.100.0.1/24\n200 HOTSPOT 10.200.0.1/24\n300 CCTV 10.30.0.1/24' }],
    gen(p) {
      const seen = new Set(), R = String(p.list || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30).map((x) => { const m = x.match(/^(\d+)\s+([\w-]{1,24})\s+(\S+)$/); if (!m) bad('Baris VLAN salah: ' + x.slice(0, 40)); const id = int(m[1], 2, 4094, 'VLAN ID'); if (seen.has(id)) bad('VLAN ' + id + ' dobel'); seen.add(id); return { id, n: `vlan${id}-${m[2]}`, L: net(m[3], 'VLAN ' + id) }; }); if (!R.length) bad('Daftar VLAN belum diisi');
      return head('VLAN') + R.map((r) => sec(r.n, `/interface vlan add name=${r.n} vlan-id=${r.id} interface=${q(name(p.if, 'Interface induk'))}`, `/ip address add address=${r.L.cidr} interface=${r.n}`, `/ip pool add name=pool-${r.n} ranges=${r.L.pool}`, `/ip dhcp-server add name=dhcp-${r.n} interface=${r.n} address-pool=pool-${r.n} lease-time=1d disabled=no`, `/ip dhcp-server network add address=${r.L.net} gateway=${r.L.gw} dns-server=${r.L.gw}`)).join('') + '\n# VLAN khusus PPPoE tidak perlu DHCP: hapus dhcp-server-nya.\n';
    } },
  { id: 'fwd', icon: '🚪', name: 'Port Forwarding', desc: 'Buka CCTV, NAS, atau server lokal dari internet (perlu IP publik).',
    fields: [WAN, { k: 'list', l: 'Daftar: port-luar ip-lokal port-lokal nama (satu per baris)', type: 'area', def: '8000 192.168.10.50 80 CCTV\n5000 192.168.10.60 5000 NAS' }, { k: 'proto', l: 'Protokol', type: 'select', opts: [['tcp', 'TCP'], ['udp', 'UDP'], ['both', 'TCP + UDP']], def: 'tcp' }],
    gen(p) {
      const w = q(name(p.wan, 'Interface WAN')), pr = p.proto === 'both' ? ['tcp', 'udp'] : [p.proto === 'udp' ? 'udp' : 'tcp']; const R = String(p.list || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 40).map((x) => { const m = x.match(/^(\d+)\s+(\S+)\s+(\d+)\s*(.*)$/); if (!m) bad('Baris salah: ' + x.slice(0, 40)); return [int(m[1], 1, 65535, 'Port luar'), ip(m[2], 'IP lokal'), int(m[3], 1, 65535, 'Port lokal'), m[4]]; }); if (!R.length) bad('Daftar belum diisi');
      return head('PORT FORWARDING', ['Hanya jalan kalau WAN mendapat IP publik (bukan CGNAT). Kalau CGNAT, pakai menu Zero Trust Tunneling.', 'Ganti password bawaan perangkat sebelum dibuka ke internet.']) + sec('Aturan', R.flatMap((r) => pr.map((x) => `/ip firewall nat add chain=dstnat in-interface=${w} protocol=${x} dst-port=${r[0]} action=dst-nat to-addresses=${r[1]} to-ports=${r[2]} comment=${q('FWD ' + (r[3] || r[1]))}`)));
    } },
  { id: 'fw', icon: '🛡️', name: 'Pengaman Router', desc: 'Blokir brute force, port scanner, dan DNS dari luar. Batasi siapa yang bisa masuk Winbox.',
    fields: [WAN, { k: 'adm', l: 'IP yang boleh mengelola router (pisah koma)', def: '192.168.10.0/24', hint: 'Wajib termasuk IP STB NMS dan komputer Anda.' }, { k: 'wb', l: 'Port Winbox', type: 'number', def: '8291' }],
    gen(p) {
      const w = q(name(p.wan, 'Interface WAN')), A = words(p.adm).map((x) => { const [a, m] = x.split('/'); ip(a, 'IP pengelola'); if (m !== undefined) int(m, 8, 32, 'Prefix'); return x; }); if (!A.length) bad('IP pengelola belum diisi'); const port = int(p.wb, 1, 65535, 'Port Winbox');
      return head('PENGAMAN ROUTER', ['Pastikan IP komputer Anda dan STB NMS masuk daftar PENGELOLA. Kalau tidak, Anda terkunci dari router.', 'Tekan Ctrl+X (Safe Mode) di terminal sebelum paste. Kalau koneksi putus, aturan batal sendiri.', 'Aturan ditambah di bawah. Kalau sudah ada aturan input lama, periksa urutannya.'])
        + sec('Daftar pengelola', A.map((x) => `/ip firewall address-list add list=PENGELOLA address=${x}`))
        + sec('Aturan masuk ke router', '/ip firewall filter add chain=input connection-state=established,related,untracked action=accept comment="AMAN"', '/ip firewall filter add chain=input connection-state=invalid action=drop comment="AMAN"', '/ip firewall filter add chain=input src-address-list=PENGELOLA action=accept comment="AMAN: pengelola"', '/ip firewall filter add chain=input src-address-list=PENYERANG action=drop comment="AMAN: blokir penyerang"', `/ip firewall filter add chain=input in-interface=${w} protocol=tcp psd=21,3s,3,1 action=add-src-to-address-list address-list=PENYERANG address-list-timeout=1d comment="AMAN: port scanner"`, `/ip firewall filter add chain=input protocol=tcp dst-port=21,22,23,${port},8728,8729 action=add-src-to-address-list address-list=PENYERANG address-list-timeout=1h comment="AMAN: coba masuk"`, `/ip firewall filter add chain=input protocol=tcp dst-port=21,22,23,${port},8728,8729 action=drop comment="AMAN"`, '/ip firewall filter add chain=input protocol=icmp limit=20,10:packet action=accept comment="AMAN: ping"', `/ip firewall filter add chain=input in-interface=${w} action=drop comment="AMAN: tutup sisanya dari internet"`)
        + sec('Layanan', '/ip service disable telnet,ftp', `/ip service set winbox port=${port}`, '/tool bandwidth-server set enabled=no');
    } },
  { id: 'wg', icon: '🔐', name: 'WireGuard VPN', desc: 'VPN untuk remote dari HP atau PC (RouterOS v7, perlu IP publik).',
    fields: [WAN, { k: 'lan', l: 'IP VPN router', def: '10.66.66.1/24' }, { k: 'port', l: 'Port', type: 'number', def: '13231' }, { k: 'n', l: 'Jumlah perangkat', type: 'number', def: '2' }],
    gen(p) {
      const L = net(p.lan, 'IP VPN'), n = int(p.n, 1, 20, 'Jumlah perangkat'), port = int(p.port, 1024, 65535, 'Port'), base = n2(L.gw), hi = n2(L.net.split('/')[0]) + 2 ** (32 - L.net.split('/')[1]) - 2; if (base + n > hi) bad('IP VPN tidak cukup untuk jumlah perangkat');
      return head('WIREGUARD', ['Khusus RouterOS v7. Perlu IP publik di router.', 'Ganti PUBLIC-KEY-HP dengan public key dari aplikasi WireGuard di HP/PC.']) + sec('Server', `/interface wireguard add name=wg-NMS listen-port=${port}`, `/ip address add address=${L.cidr} interface=wg-NMS`)
        + sec('Izin firewall (geser ke atas aturan drop)', `/ip firewall filter add chain=input in-interface=${q(name(p.wan, 'Interface WAN'))} protocol=udp dst-port=${port} action=accept comment="WireGuard"`, '/ip firewall filter add chain=input in-interface=wg-NMS action=accept comment="WireGuard"') + sec('Perangkat', Array.from({ length: n }, (_, i) => `/interface wireguard peers add interface=wg-NMS public-key="PUBLIC-KEY-HP${i + 1}" allowed-address=${s2(base + i + 1)}/32 comment="Perangkat ${i + 1}"`)) + sec('Lihat public key router (untuk diisi di HP)', '/interface wireguard print');
    } },
];
const list = () => TOOLS.map(({ gen, ...t }) => ({ ...t, free: !!t.free }));
function make(id, p, paid) { const t = TOOLS.find((x) => x.id === id); if (!t) bad('Alat tidak ada'); if (!t.free && !paid) bad('🔒 "' + t.name + '" khusus versi berlisensi.'); const d = {}; for (const f of t.fields) d[f.k] = p && p[f.k] !== undefined ? String(p[f.k]).slice(0, 4000) : f.def || ''; return t.gen(d); }
module.exports = { list, make };
