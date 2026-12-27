#!/usr/bin/env bash
# =====================================================================
#  NMS FIBER TRANS NET - Installer sekali jalan untuk Armbian / STB
#  Jalankan di terminal (WinSCP > New Terminal) dari dalam folder app:
#       bash install.sh
#  Akan: pasang Node.js (bila belum ada) + buat service systemd
#        (otomatis nyala saat STB on) + langsung jalan.
# =====================================================================
set -e
GRN='\033[1;32m'; YEL='\033[1;33m'; RED='\033[1;31m'; NC='\033[0m'
say(){ echo -e "${GRN}==>${NC} $1"; }
warn(){ echo -e "${YEL}[!]${NC} $1"; }

# --- folder aplikasi = lokasi skrip ini ---
APPDIR="$(cd "$(dirname "$0")" && pwd)"
SERVICE="pppoe-monitor"
PORT="${PORT:-8088}"

if [ "$(id -u)" != "0" ]; then warn "Jalankan sebagai root (ketik: sudo bash install.sh)"; exit 1; fi
if [ ! -f "$APPDIR/server.js" ]; then warn "server.js tidak ditemukan di $APPDIR. Jalankan skrip ini DI DALAM folder aplikasi."; exit 1; fi

echo ""
say "Folder aplikasi : $APPDIR"
say "Nama service    : $SERVICE"
say "Port            : $PORT"
if command -v casaos >/dev/null 2>&1 || [ -d /DATA ]; then
  say "Terdeteksi CasaOS — install dari folder ini (mis. /DATA) didukung penuh."
fi
echo ""

# --- Node.js ---
if ! command -v node >/dev/null 2>&1; then
  say "Node.js belum ada - memasang lewat apt..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y nodejs || { warn "Gagal pasang nodejs via apt. Coba: apt install npm; atau pasang Node LTS manual."; exit 1; }
else
  say "Node.js sudah ada: $(node -v)"
fi
NODE_BIN="$(command -v node)"

# --- dependency ---
if [ ! -d "$APPDIR/node_modules" ]; then
  if command -v npm >/dev/null 2>&1; then say "Memasang dependency (npm install)..."; (cd "$APPDIR" && npm install --omit=dev --no-audit --no-fund) || warn "npm install bermasalah, lanjut saja.";
  else warn "node_modules tidak ada & npm belum ada — memasang npm..."; apt-get install -y npm >/dev/null 2>&1 && (cd "$APPDIR" && npm install --omit=dev --no-audit --no-fund) || warn "Gagal. Pakai paket FULL yang sudah ada folder node_modules."; fi
else
  say "Dependency (node_modules) sudah ada."
fi
# --- pastikan net-snmp benar2 bisa dimuat (OLT butuh ini) ---
if ! ( cd "$APPDIR" && "$NODE_BIN" -e "require('net-snmp')" ) >/dev/null 2>&1; then
  warn "Modul net-snmp (untuk OLT) belum lengkap — memasang ulang..."
  command -v npm >/dev/null 2>&1 || apt-get install -y npm >/dev/null 2>&1
  if command -v npm >/dev/null 2>&1; then (cd "$APPDIR" && npm install net-snmp --omit=dev --no-audit --no-fund) && say "net-snmp terpasang." || warn "Gagal pasang net-snmp — cek koneksi internet STB.";
  else warn "npm tidak tersedia & net-snmp belum lengkap. Upload ulang folder node_modules dari paket FULL."; fi
fi

# --- systemd service (otomatis nyala saat boot) ---
say "Membuat service systemd: /etc/systemd/system/$SERVICE.service"
cat > "/etc/systemd/system/$SERVICE.service" <<UNIT
[Unit]
Description=NMS FIBER TRANS NET
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$APPDIR
Environment=PORT=$PORT
Environment=SERVICE_NAME=$SERVICE
ExecStart=$NODE_BIN $APPDIR/server.js
Restart=always
RestartSec=5
User=root

[Install]
WantedBy=multi-user.target
UNIT

say "Mengaktifkan & menjalankan service..."
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1 || true
systemctl restart "$SERVICE"
sleep 2

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"; [ -z "$IP" ] && IP="IP-STB"
echo ""
if systemctl is-active --quiet "$SERVICE"; then
  echo -e "${GRN}=====================================================${NC}"
  echo -e "${GRN}  BERHASIL! NMS sudah jalan & otomatis nyala saat boot${NC}"
  echo -e "${GRN}=====================================================${NC}"
  echo -e "  Buka di browser :  ${YEL}http://$IP:$PORT${NC}"
  echo -e "  Login pertama   :  ${YEL}ADMIN${NC} / ${YEL}1234${NC}"
  echo ""
  echo -e "  Perintah berguna:"
  echo -e "    systemctl status $SERVICE     (lihat status)"
  echo -e "    systemctl restart $SERVICE    (restart)"
  echo -e "    journalctl -u $SERVICE -f     (lihat log)"
  echo ""
else
  warn "Service belum aktif. Cek log:  journalctl -u $SERVICE -n 50 --no-pager"
fi
