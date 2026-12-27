#!/usr/bin/env bash
# =====================================================================
#  NMS FIBER TRANS NET - Helper khusus CasaOS (jalankan dari New Terminal)
#  Cara pakai:
#    - Taruh file ZIP di folder /DATA lewat CasaOS > Files
#    - Jalankan:  bash /DATA/nms-fiber-trans-net/casaos.sh
#  Script otomatis:
#    * Kalau ada UPDATE-NMS*.zip di /DATA  -> UPDATE (data pelanggan AMAN)
#    * Kalau tidak ada                     -> install/perbaiki dari folder ini
#  (Untuk Windows / Proxmox / manual: pakai install.sh seperti biasa.)
# =====================================================================
set -e
GRN='\033[1;32m'; YEL='\033[1;33m'; RED='\033[1;31m'; NC='\033[0m'
say(){ echo -e "${GRN}==>${NC} $1"; }
warn(){ echo -e "${YEL}[!]${NC} $1"; }
die(){ echo -e "${RED}[x]${NC} $1"; exit 1; }

APPDIR="$(cd "$(dirname "$0")" && pwd)"
SERVICE="pppoe-monitor"
DATA="${DATA_DIR_CASAOS:-/DATA}"

[ "$(id -u)" = "0" ] || die "Jalankan sebagai root (CasaOS New Terminal sudah root)."
command -v unzip >/dev/null 2>&1 || { say "Memasang unzip..."; apt-get update -y >/dev/null 2>&1; apt-get install -y unzip >/dev/null 2>&1 || die "Gagal pasang unzip (STB offline?)."; }

# cari UPDATE zip terbaru di /DATA
UPD="$(ls -t "$DATA"/UPDATE-NMS*.zip 2>/dev/null | head -1 || true)"

if [ -n "$UPD" ]; then
  say "Mode UPDATE — file: $UPD"
  # sanity: zip update harus berisi server.js di root (zip FLAT)
  if ! unzip -l "$UPD" | grep -q " server.js"; then
    die "ZIP ini bukan UPDATE NMS yang benar (server.js tidak ada di dalamnya)."
  fi
  [ -f "$APPDIR/server.js" ] || die "Folder aplikasi tidak lengkap di $APPDIR. Untuk install baru pakai paket FULL."
  # amankan: data/ dan .nmsvault TIDAK ada di zip update, jadi tetap utuh
  say "Menerapkan update ke $APPDIR (data pelanggan & kunci .nmsvault tidak disentuh)..."
  unzip -o "$UPD" -d "$APPDIR" >/dev/null
  say "Me-restart service..."
  systemctl restart "$SERVICE"
  sleep 2
  if systemctl is-active --quiet "$SERVICE"; then
    VER="$(grep -m1 "APP_VERSION = " "$APPDIR/server.js" | grep -oE "[0-9]+\.[0-9]+\.[0-9]+")"
    say "UPDATE SELESAI. Versi sekarang: v${VER:-?}. Data pelanggan aman."
    echo -e "  Buka app di HP -> tutup penuh lalu buka lagi (cache ter-refresh otomatis)."
  else
    warn "Service belum aktif. Cek: journalctl -u $SERVICE -n 50 --no-pager"
  fi
  exit 0
fi

# tidak ada UPDATE zip -> install / perbaiki dari folder ini
say "Tidak ada UPDATE-NMS*.zip di $DATA — menjalankan install dari $APPDIR"
[ -f "$APPDIR/install.sh" ] || die "install.sh tidak ada di $APPDIR."
bash "$APPDIR/install.sh"
