# NMS FIBER TRANS NET — Tutorial Instalasi Lengkap

Aplikasi monitor PPPoE / Static / OLT untuk RT RW NET.
Dibuat oleh **SODIK GAGEGO** — WA **0816794650** · FB **SODIK GAGEGO**

Login pertama (install baru): **User `ADMIN`** · **Password `1234`**
(ganti setelah masuk di menu ⚙ → Akun)

---

## PENTING — Data tersimpan di SERVER
Semua setelan (MikroTik, OLT, akun, tema, layout, lisensi) tersimpan di
folder **`data/`** di server. Saat update, **folder `data/` jangan dihapus**
supaya setelan tidak hilang. File update hanya mengganti berkas program.

---

## LANGKAH 1 — Siapkan MikroTik (di SETIAP MikroTik)
Buat user API khusus (atau pakai yang ada):

```
/user add name=nms password=NmsKuat123 group=full
```

Pastikan **service api** aktif (port default 8728):

```
/ip service enable api
/ip service set api port=8728
```

Catat: IP MikroTik, user, password, port API. Nanti dimasukkan di aplikasi.

---

# CARA INSTALL (pilih salah satu)

Ada 3 cara: **A. CasaOS**, **B. Windows**, **C. WinSCP + Armbian (sekali klik)**.

---

## A. INSTALL DI CASA OS (STB / mini PC)

### A-1. Lewat Files CasaOS + Terminal
1. Buka CasaOS → **Files** → masuk folder `/DATA` (atau `/root`).
2. Upload file **NMS-FIBER-TRANS-NET.zip**, lalu **Extract** di situ.
3. Buka **Terminal** CasaOS (ikon `>_`), lalu:
   ```
   cd /DATA/nms-fiber-trans-net        # sesuaikan nama folder
   bash install.sh
   ```
4. Skrip otomatis pasang Node.js + buat service auto-nyala + jalan.
5. Buka `http://IP-STB:8088` → login **ADMIN / 1234**.

### A-2. Kalau Terminal CasaOS tidak ada
Masuk lewat SSH (PuTTY / WinSCP Terminal) ke STB, lalu jalankan perintah
yang sama seperti di atas (`cd ...` lalu `bash install.sh`).

---

## B. INSTALL DI WINDOWS (klik 2x)

1. Pasang **Node.js LTS** dari https://nodejs.org (sekali saja).
2. Extract **NMS-FIBER-TRANS-NET.zip** ke folder mana saja
   (mis. `C:\nms`).
3. Klik 2x **START-WINDOWS.bat**.
   Jendela hitam terbuka & browser otomatis ke `http://localhost:8088`.
4. Login **ADMIN / 1234**. (Jangan tutup jendela hitam selama dipakai.)

---

## C. INSTALL LEWAT WINSCP + ARMBIAN (SATU PERINTAH) — disarankan untuk STB

1. Buka **WinSCP**, sambungkan ke STB (SFTP/SCP, user `root`).
2. Di panel kanan, masuk ke folder **`/root`**.
3. **Upload** file **NMS-FIBER-TRANS-NET.zip** ke `/root`
   (cukup upload saja — **tidak perlu extract manual**).
4. Di WinSCP, buka menu **Commands → Open Terminal** (New Terminal).
5. Tempel **SATU baris** ini lalu Enter:
   ```
   cd /root && apt-get install -y unzip && unzip -o NMS-FIBER-TRANS-NET*.zip && cd nms-fiber-trans-net && bash install.sh
   ```
6. Semua otomatis: **extract → pasang Node.js → service auto-nyala → jalan.**
   Tunggu sampai muncul **BERHASIL**.
7. Buka `http://IP-STB:8088` → login **ADMIN / 1234**.

Catatan:
- Pastikan hanya ada **satu** file `NMS-FIBER-TRANS-NET*.zip` di `/root`.
- Ganti port: ubah akhir perintah jadi `PORT=5050 bash install.sh`.

Perintah berguna setelah terpasang:
```
systemctl status pppoe-monitor      # cek status
systemctl restart pppoe-monitor     # restart manual
journalctl -u pppoe-monitor -f      # lihat log berjalan
```

> Berjalan berdampingan dengan aplikasi lain (mis. paycell di port 5002)?
> Aman — NMS pakai port **8088** (beda port, tidak bentrok).

---

## LANGKAH 3 — Tambah MikroTik di aplikasi
1. Login sebagai ADMIN → menu ⚙ → **Jaringan** → **Tambah MikroTik**.
2. Isi Nama, IP, user API, password, port (8728).
3. Centang **ambil client Static dari Simple Queue** bila perlu.
4. Simpan. Kartu client PPPoE/Static akan muncul di dashboard.

---

## LANGKAH 4 — Pasang di HP Android
**Cara 1 (Chrome):** buka `http://IP-STB:8088` di Chrome HP →
menu ⋮ → **Tambahkan ke layar utama**.

**Cara 2 (APK):** menu ⚙ → **Tema** → **Unduh APK** → install di HP.
Saat pertama buka APK, isi alamat server (`http://IP-STB:8088`).
Pastikan HP satu jaringan dengan STB (atau pakai domain/Cloudflare).

---

## LISENSI & KEY GENERATOR (untuk penjual)

**Paket lisensi:**
- GRATIS: 1 MikroTik + 1 OLT
- 2 MikroTik + 2 OLT — Rp 150.000
- 5 MikroTik + 5 OLT — Rp 250.000
- 10 MikroTik + 10 OLT — Rp 500.000
- Unlimited NAS — Rp 800.000

**Cara beli & pasang lisensi:**
1. Buka menu ⚙ → **Aplikasi**, catat **ID Aplikasi** Anda.
2. Beli **KEY** ke **SODIK GAGEGO (WA 0816794650)**, sebutkan ID Aplikasi itu.
3. Masukkan KEY di ⚙ → Aplikasi → **Aktivasi**.
4. Setelah aktif, **restart aplikasi** bila status belum berubah.

**Lupa password admin?**
- Hubungi **SODIK GAGEGO (WA 0816794650)**, sebutkan **ID Aplikasi** Anda.
- Anda akan diberi **Master Login** untuk masuk darurat sebagai admin
  (user: ADMIN, password: master yang diberikan), lalu ganti password
  di menu Akun.

> ID Aplikasi boleh ditulis bebas (huruf besar/kecil, pakai strip atau
> tidak).

---

## FITUR ISOLIR (putus sementara pelanggan)
Menu ⚙ → **+ Buat PPPoE** → bagian **Isolir Pelanggan**:
1. Pilih MikroTik → **Muat**.
2. Ketik nama akun (PPPoE/Static) → tekan **🔒 Isolir**.
   IP pelanggan otomatis masuk ke address-list MikroTik
   **`ADRESS IP POOL ISOLIR`**.
3. Daftar **Sedang diisolir** menampilkan **nama + IP**; tekan
   **🔓 Hapus Isolir** untuk membuka kembali.

> Di MikroTik harus sudah ada rule firewall yang mengarahkan
> address-list `ADRESS IP POOL ISOLIR` ke halaman isolir.
> Menu ini juga bisa **menghapus akun PPPoE** (bagian Hapus Akun PPPoE).

---

## UPDATE / KEMBALI KE VERSI LAMA
- Update: menu ⚙ → **Update** → pilih file **UPDATE-NMS-xxx.zip**.
  Data & setelan tetap aman (folder `data/` tidak ditimpa).
- Kembali ke versi sebelumnya: ⚙ → Update → **Kembalikan**.
- Backup MikroTik (.rsc): ⚙ → Backup, bisa dijadwal & diunduh via FTP.

---

## BACKUP & RESTORE data aplikasi
Cukup salin folder **`data/`**. Untuk pindah server, copy seluruh folder
aplikasi beserta `data/` ke server baru, lalu jalankan `install.sh` lagi.

---

## MASALAH UMUM
- **Tidak bisa login 1234** → berarti ini install LAMA; password = yang
  sudah tersimpan. (1234 hanya untuk install baru.) Lupa sandi? hubungi
  penyedia aplikasi.
- **node: command not found** → Node.js belum terpasang. Di Armbian/CasaOS
  jalankan `apt update && apt install -y nodejs`, lalu ulangi install.sh.
- **Tidak bisa buka http://IP:8088** → cek STB & HP satu jaringan, cek
  service: `systemctl status pppoe-monitor`.
- **Client tidak muncul** → cek IP/user/pass API MikroTik & service api aktif.
- **Status lisensi tak berubah** → restart aplikasi
  (`systemctl restart pppoe-monitor`) setelah aktivasi.
- **Redaman OLT kosong** → cek SNMP OLT aktif & community benar.

---

Dukungan: **SODIK GAGEGO** — WA 0816794650
