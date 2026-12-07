#!/bin/bash
# Runs MetaTrader 5 on this droplet (no PC needed): Wine + a virtual screen (Xvfb), started by systemd and restarted on reboot.
# It loads the Aleiapps EA (tools/mt5/AleiappsBridge.mq5) with the bridge key from setup-mt5.sh, so the website can trade
# through MT5 from any browser.
#
#   sudo bash setup-mt5-server.sh            install (first time) and log in
#   sudo bash setup-mt5-server.sh login      change the MT5 account (login, password, server)
#   sudo bash setup-mt5-server.sh weblogin   let the website's Live Trading page send the MT5 login (owner only; on by default after install)
#   sudo bash setup-mt5-server.sh weblogin-off  turn that off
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

# write MT5's start-up file for an account (empty LOGIN = start MT5 without logging in) and restart MT5
write_cfg() {
  local LOGIN="$1" SERVER="$2" PASS="$3" KEY
  KEY=$(grep '^MT5_KEY=' "$ENVF" | cut -d= -f2)
  install -d -o "$U" -g "$U" -m 700 "$CONF"
  umask 077
  { echo '[Common]'
    if [ -n "$LOGIN" ]; then printf 'Login=%s\nPassword=%s\nServer=%s\n' "$LOGIN" "$PASS" "$SERVER"; fi
    printf 'KeepPrivate=1\nNewsEnable=0\nCertInstall=1\n[Experts]\nAllowLiveTrading=1\nAllowDllImport=0\nEnabled=1\nAccount=0\nProfile=0\nWebRequest=1\nWebRequestUrl=%s\n[StartUp]\nExpert=AleiappsBridge\nSymbol=EURUSD\nPeriod=H1\nExpertParameters=aleiapps.set\n' "$SITE"
  } > "$CONF/startup.ini"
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
  # a saved MT5 login from an earlier account would win over startup.ini: forget it when switching or removing
  rm -f "$MT5DIR/config/accounts.dat" 2>/dev/null || true
  systemctl restart aleiapps-mt5 2>/dev/null || true
}

login() {
  [ -f "$ENVF" ] || { echo "Run 'sudo bash setup-mt5.sh' first (it makes the bridge key)."; exit 1; }
  echo "Enter the MT5 account the website should trade on. The password stays on this droplet."
  echo "Or press Enter with no login to skip and log in from the website (Go to > Live Trading > Log in)."
  read -r -p "MT5 login (account number): " LOGIN </dev/tty
  LOGIN="${LOGIN//[^0-9]/}"
  if [ -z "$LOGIN" ]; then write_cfg "" "" ""; echo "Skipped. Log in from the website: Go to > Live Trading > Log in to The5ers."; return 0; fi
  read -r -p "MT5 server name exactly as your firm shows it (e.g. FirmName-Server): " SERVER </dev/tty
  SERVER="$(echo "$SERVER" | tr -d '\r\n')"; [ -n "$SERVER" ] || { echo "Server name needed."; exit 1; }
  read -r -s -p "MT5 password (hidden): " PASS </dev/tty; echo
  [ -n "$PASS" ] || { echo "Password needed."; exit 1; }
  write_cfg "$LOGIN" "$SERVER" "$PASS"; unset PASS
  echo "Saved. MT5 restarts with this account; open Menu > MT5 on the site, it should say Online within a minute."
}

# ---- log in from the website ----
# The site (owner only) drops a one-line-per-field request in $WL/login.req; a root systemd path unit runs `apply-web`,
# which writes startup.ini, deletes the request at once and leaves a status file WITHOUT the password for the site to read.
WL=/var/lib/aleiapps-mt5
PU=/etc/systemd/system/aleiapps-mt5-weblogin.path
PS=/etc/systemd/system/aleiapps-mt5-weblogin.service
wstatus() { umask 077; printf '{"state":"%s","login":"%s","server":"%s","at":%s,"error":"%s"}\n' "$1" "$2" "$3" "$(date +%s)" "$4" > "$WL/login.status.tmp"; chown --reference="$WL" "$WL/login.status.tmp"; mv -f "$WL/login.status.tmp" "$WL/login.status"; }
apply_web() {
  local R="$WL/login.req" ACT LOGIN SERVER PASS
  [ -f "$R" ] || exit 0
  { IFS= read -r ACT; IFS= read -r LOGIN; IFS= read -r SERVER; IFS= read -r PASS; } < "$R" || true
  shred -u "$R" 2>/dev/null || rm -f "$R"
  [ -f "$ENVF" ] || { wstatus error "" "" "bridge key missing: run sudo bash setup-mt5.sh"; exit 0; }
  [ -f "$MT5DIR/terminal64.exe" ] || { wstatus error "" "" "MT5 is not installed on the server: run sudo bash setup-mt5-server.sh"; exit 0; }
  if [ "$ACT" = remove ]; then write_cfg "" "" ""; wstatus removed "" "" ""; exit 0; fi
  [[ "$LOGIN" =~ ^[0-9]{3,15}$ ]] || { wstatus error "" "" "bad login"; exit 0; }
  [[ "$SERVER" =~ ^[A-Za-z0-9._\ -]{3,60}$ ]] || { wstatus error "$LOGIN" "" "bad server name"; exit 0; }
  [ -n "$PASS" ] || { wstatus error "$LOGIN" "$SERVER" "no password"; exit 0; }
  write_cfg "$LOGIN" "$SERVER" "$PASS"; unset PASS
  wstatus applied "$LOGIN" "$SERVER" ""
}
weblogin() {
  local FU; FU=$(systemctl show -p User --value flappy 2>/dev/null); FU=${FU:-root}
  install -d -o "$FU" -m 700 "$WL"
  cat > "$PU" <<UNIT
[Unit]
Description=Apply an MT5 login sent from the Aleiapps website
[Path]
PathExists=$WL/login.req
[Install]
WantedBy=multi-user.target
UNIT
  cat > "$PS" <<UNIT
[Unit]
Description=Apply an MT5 login sent from the Aleiapps website
[Service]
Type=oneshot
ExecStart=/usr/bin/env bash $REPO/setup-mt5-server.sh apply-web
UNIT
  systemctl daemon-reload; systemctl enable --now aleiapps-mt5-weblogin.path >/dev/null 2>&1
  echo "Website login is on: Go to > Live Trading > Log in to The5ers. (Turn it off with: sudo bash setup-mt5-server.sh weblogin-off)"
}

case "${1:-install}" in
  status) status; exit 0 ;;
  restart) systemctl restart aleiapps-mt5; echo "Restarted."; exit 0 ;;
  login) login; exit 0 ;;
  apply-web) apply_web; exit 0 ;;
  weblogin) weblogin; exit 0 ;;
  weblogin-off) systemctl disable --now aleiapps-mt5-weblogin.path 2>/dev/null || true; rm -f "$PU" "$PS" "$WL/login.req"; systemctl daemon-reload; echo "Website login is off."; exit 0 ;;
  remove) systemctl disable --now aleiapps-mt5 aleiapps-xvfb aleiapps-mt5-weblogin.path 2>/dev/null || true; rm -f "$SV" "$XV" "$PU" "$PS" "$WL/login.req"; systemctl daemon-reload; echo "MT5 services removed. Files stay in $H (delete with: sudo rm -rf $H/.wine)."; exit 0 ;;
  install) ;;
  *) echo "Unknown option. Use: install, login, weblogin, weblogin-off, status, restart, remove"; exit 1 ;;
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

# 7. website login + MT5 account
weblogin
login
systemctl start aleiapps-xvfb aleiapps-mt5
echo
echo "Done. MT5 runs on this droplet and starts again after reboots."
echo "Check it any time with: sudo bash setup-mt5-server.sh status"
