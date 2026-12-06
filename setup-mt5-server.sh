#!/bin/bash
# Runs MetaTrader 5 on this droplet (no PC needed): Wine + a virtual screen (Xvfb), started by systemd and restarted on reboot.
# It loads the Aleiapps EA (tools/mt5/AleiappsBridge.mq5) with the bridge key from setup-mt5.sh, so the website can trade
# through MT5 from any browser.
#
#   sudo bash setup-mt5-server.sh            install (first time) and log in
#   sudo bash setup-mt5-server.sh login      change the MT5 account (login, password, server)
#   sudo bash setup-mt5-server.sh status     is it running, last log lines, EA compile result
#   sudo bash setup-mt5-server.sh restart    restart MT5
#   sudo bash setup-mt5-server.sh remove     stop and remove the services (keeps Wine installed)
#
# Your MT5 password is typed here, hidden, and saved only in a file that only root and the mt5 user can read.
# Never put it in chat or in the repo. Run `sudo bash setup-mt5.sh` first (it makes the bridge key).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
REPO="$(cd "$(dirname "$0")" && pwd)"
U=mt5
H=/home/$U
PFX=$H/.wine
MT5DIR="$PFX/drive_c/Program Files/MetaTrader 5"
CONF="$PFX/drive_c/aleiapps"
ENVF=/etc/flappy/mt5.env
SITE=https://trading.aleiapps.com
XV=/etc/systemd/system/aleiapps-xvfb.service
SV=/etc/systemd/system/aleiapps-mt5.service
asmt5() { sudo -u "$U" -H env WINEPREFIX="$PFX" WINEDEBUG=-all WINEDLLOVERRIDES="mscoree,mshtml=" "$@"; }
u16() { iconv -f UTF-16LE -t UTF-8 "$1" 2>/dev/null | tr -d '\r' || cat "$1"; }

status() {
  systemctl --no-pager --lines=0 status aleiapps-xvfb aleiapps-mt5 || true
  echo; echo "EA compile log:"; [ -f "$MT5DIR/MQL5/Experts/AleiappsBridge.log" ] && u16 "$MT5DIR/MQL5/Experts/AleiappsBridge.log" | tail -n 5 || echo "  (none yet)"
  local L; L=$(ls -t "$MT5DIR/logs/"*.log 2>/dev/null | head -n 1 || true)
  [ -n "$L" ] && { echo; echo "MT5 log ($L):"; u16 "$L" | tail -n 12; }
  L=$(ls -t "$MT5DIR/MQL5/Logs/"*.log 2>/dev/null | head -n 1 || true)
  [ -n "$L" ] && { echo; echo "EA log:"; u16 "$L" | grep -i aleiapps | tail -n 8; }
  echo; free -m | sed -n '1,3p'
}

login() {
  [ -f "$ENVF" ] || { echo "Run 'sudo bash setup-mt5.sh' first (it makes the bridge key)."; exit 1; }
  local KEY; KEY=$(grep '^MT5_KEY=' "$ENVF" | cut -d= -f2)
  echo "Enter the MT5 account the website should trade on. The password stays on this droplet."
  read -r -p "MT5 login (account number): " LOGIN </dev/tty
  LOGIN="${LOGIN//[^0-9]/}"; [ -n "$LOGIN" ] || { echo "The login is a number."; exit 1; }
  read -r -p "MT5 server name exactly as your firm shows it (e.g. FirmName-Server): " SERVER </dev/tty
  SERVER="$(echo "$SERVER" | tr -d '\r\n')"; [ -n "$SERVER" ] || { echo "Server name needed."; exit 1; }
  read -r -s -p "MT5 password (hidden): " PASS </dev/tty; echo
  [ -n "$PASS" ] || { echo "Password needed."; exit 1; }
  install -d -o "$U" -g "$U" -m 700 "$CONF"
  umask 077
  cat > "$CONF/startup.ini" <<INI
[Common]
Login=$LOGIN
Password=$PASS
Server=$SERVER
KeepPrivate=1
NewsEnable=0
CertInstall=1
[Experts]
AllowLiveTrading=1
AllowDllImport=0
Enabled=1
Account=0
Profile=0
WebRequest=1
WebRequestUrl=$SITE
[StartUp]
Expert=AleiappsBridge
Symbol=EURUSD
Period=H1
ExpertParameters=aleiapps.set
INI
  chown "$U:$U" "$CONF/startup.ini"; chmod 600 "$CONF/startup.ini"
  # EA inputs (MT5 reads preset files as UTF-16)
  install -d -o "$U" -g "$U" "$MT5DIR/MQL5/Presets"
  printf 'BridgeKey=%s\r\nSiteUrl=%s\r\nPollSeconds=2\r\nMagic=20261206\r\n' "$KEY" "$SITE" | iconv -f UTF-8 -t UTF-16LE | { printf '\xff\xfe'; cat; } > "$MT5DIR/MQL5/Presets/aleiapps.set"
  chown "$U:$U" "$MT5DIR/MQL5/Presets/aleiapps.set"; chmod 600 "$MT5DIR/MQL5/Presets/aleiapps.set"
  # allow the EA to call the website (same setting as Tools > Options > Expert Advisors)
  install -d -o "$U" -g "$U" "$MT5DIR/config"
  if [ -f "$MT5DIR/config/common.ini" ] && grep -q '^\[Experts\]' "$MT5DIR/config/common.ini"; then
    sed -i '/^WebRequest=/d;/^WebRequestUrl=/d;/^AllowLiveTrading=/d;/^Enabled=/d' "$MT5DIR/config/common.ini"
    sed -i "s#^\[Experts\]#[Experts]\nAllowLiveTrading=1\nEnabled=1\nWebRequest=1\nWebRequestUrl=$SITE#" "$MT5DIR/config/common.ini"
  else
    printf '[Experts]\nAllowLiveTrading=1\nEnabled=1\nWebRequest=1\nWebRequestUrl=%s\n' "$SITE" >> "$MT5DIR/config/common.ini"
  fi
  chown "$U:$U" "$MT5DIR/config/common.ini"
  unset PASS
  systemctl restart aleiapps-mt5 2>/dev/null || true
  echo "Saved. MT5 restarts with this account; open Menu > MT5 on the site, it should say Online within a minute."
}

case "${1:-install}" in
  status) status; exit 0 ;;
  restart) systemctl restart aleiapps-mt5; echo "Restarted."; exit 0 ;;
  login) login; exit 0 ;;
  remove) systemctl disable --now aleiapps-mt5 aleiapps-xvfb 2>/dev/null || true; rm -f "$SV" "$XV"; systemctl daemon-reload; echo "MT5 services removed. Files stay in $H (delete with: sudo rm -rf $H/.wine)."; exit 0 ;;
  install) ;;
  *) echo "Unknown option. Use: install, login, status, restart, remove"; exit 1 ;;
esac

[ -f "$ENVF" ] || { echo "Run 'sudo bash setup-mt5.sh' first (it makes the bridge key)."; exit 1; }
. /etc/os-release
echo "== MT5 on this droplet ($PRETTY_NAME) =="

# 1. memory: MT5 under Wine needs about 600-900 MB on top of the website. Add swap on small droplets.
MEM=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
SWAP=$(awk '/SwapTotal/{print int($2/1024)}' /proc/meminfo)
echo "RAM: ${MEM} MB, swap: ${SWAP} MB"
if [ "$MEM" -lt 1900 ] && [ "$SWAP" -lt 1000 ]; then
  echo "Less than 2 GB RAM: adding a 2 GB swap file so MT5 fits (a 2 GB droplet is smoother)."
  fallocate -l 2G /swapfile-mt5 || dd if=/dev/zero of=/swapfile-mt5 bs=1M count=2048
  chmod 600 /swapfile-mt5; mkswap /swapfile-mt5 >/dev/null; swapon /swapfile-mt5
  grep -q swapfile-mt5 /etc/fstab || echo '/swapfile-mt5 none swap sw 0 0' >> /etc/fstab
fi

# 2. Wine + virtual screen
echo "Installing Wine and Xvfb (a few minutes)..."
export DEBIAN_FRONTEND=noninteractive
dpkg --add-architecture i386
apt-get update -qq
apt-get install -y -qq wget ca-certificates gnupg xvfb xauth cabextract >/dev/null
if ! command -v wine >/dev/null; then
  mkdir -pm755 /etc/apt/keyrings
  if wget -qO /etc/apt/keyrings/winehq-archive.key https://dl.winehq.org/wine-builds/winehq.key &&
     wget -qNP /etc/apt/sources.list.d/ "https://dl.winehq.org/wine-builds/$ID/dists/${VERSION_CODENAME:-}/winehq-${VERSION_CODENAME:-}.sources"; then
    apt-get update -qq && apt-get install -y -qq --install-recommends winehq-stable >/dev/null || true
  fi
  command -v wine >/dev/null || apt-get install -y -qq wine64 wine32 >/dev/null || apt-get install -y -qq wine >/dev/null
fi
command -v wine >/dev/null || { echo "Could not install Wine on this system."; exit 1; }
echo "Wine: $(wine --version 2>/dev/null || echo installed)"

# 3. a separate user that runs MT5
id "$U" >/dev/null 2>&1 || useradd -m -s /usr/sbin/nologin "$U"
chmod 700 "$H"

# 4. install MT5 silently on a temporary virtual screen
if [ ! -f "$MT5DIR/terminal64.exe" ]; then
  echo "Installing MetaTrader 5 (downloads about 100 MB)..."
  sudo -u "$U" -H Xvfb :98 -screen 0 1280x800x24 -nolisten tcp >/dev/null 2>&1 &
  XPID=$!; sleep 2
  asmt5 env DISPLAY=:98 wineboot -i >/dev/null 2>&1 || true
  asmt5 env DISPLAY=:98 wine reg add 'HKCU\Software\Wine' /v Version /t REG_SZ /d win10 /f >/dev/null 2>&1 || true
  sudo -u "$U" -H wget -qO "$H/mt5setup.exe" https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5setup.exe
  asmt5 env DISPLAY=:98 wine "$H/mt5setup.exe" /auto >/dev/null 2>&1 &
  for i in $(seq 1 120); do [ -f "$MT5DIR/terminal64.exe" ] && [ -f "$MT5DIR/MetaEditor64.exe" ] && break; sleep 5; done
  sleep 20
  asmt5 wineserver -k >/dev/null 2>&1 || true
  kill "$XPID" 2>/dev/null || true
  [ -f "$MT5DIR/terminal64.exe" ] || { echo "MT5 did not install. Run this script again; if it keeps failing, send Claude the output."; exit 1; }
fi
echo "MT5 installed in $MT5DIR"

# 5. copy and compile the EA (the compile log shows any errors)
install -d -o "$U" -g "$U" "$MT5DIR/MQL5/Experts"
install -o "$U" -g "$U" -m 644 "$REPO/tools/mt5/AleiappsBridge.mq5" "$MT5DIR/MQL5/Experts/AleiappsBridge.mq5"
sudo -u "$U" -H Xvfb :98 -screen 0 1280x800x24 -nolisten tcp >/dev/null 2>&1 &
XPID=$!; sleep 2
asmt5 env DISPLAY=:98 wine "$MT5DIR/MetaEditor64.exe" /portable '/compile:C:\Program Files\MetaTrader 5\MQL5\Experts\AleiappsBridge.mq5' /log >/dev/null 2>&1 || true
asmt5 wineserver -k >/dev/null 2>&1 || true
kill "$XPID" 2>/dev/null || true
echo "EA compile result:"; u16 "$MT5DIR/MQL5/Experts/AleiappsBridge.log" 2>/dev/null | tail -n 3 || true
[ -f "$MT5DIR/MQL5/Experts/AleiappsBridge.ex5" ] || { echo "The EA did not compile. Send Claude the lines above (they contain no passwords)."; exit 1; }

# 6. always-on services
cat > "$XV" <<UNIT
[Unit]
Description=Virtual screen for MT5 (Aleiapps)
After=network.target
[Service]
User=$U
ExecStart=/usr/bin/Xvfb :99 -screen 0 1280x800x24 -nolisten tcp
Restart=always
[Install]
WantedBy=multi-user.target
UNIT
cat > "$SV" <<UNIT
[Unit]
Description=MetaTrader 5 with the Aleiapps bridge EA
After=network-online.target aleiapps-xvfb.service flappy.service
Requires=aleiapps-xvfb.service
[Service]
User=$U
Environment=DISPLAY=:99 WINEPREFIX=$PFX WINEDEBUG=-all
ExecStartPre=/bin/sleep 3
ExecStart=/usr/bin/wine "$MT5DIR/terminal64.exe" /portable "/config:C:\\\\aleiapps\\\\startup.ini"
ExecStopPost=-/usr/bin/env WINEPREFIX=$PFX wineserver -k
Restart=always
RestartSec=20
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable aleiapps-xvfb aleiapps-mt5 >/dev/null 2>&1

# 7. MT5 account
login
systemctl start aleiapps-xvfb aleiapps-mt5
echo
echo "Done. MT5 runs on this droplet and starts again after reboots."
echo "Check it any time with: sudo bash setup-mt5-server.sh status"
