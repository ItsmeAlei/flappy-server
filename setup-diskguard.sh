#!/usr/bin/env bash
# Keeps the droplet disk from filling up (a full disk stopped updates on 2026-12-06).
#   sudo bash setup-diskguard.sh            install the daily cleanup timer and clean now
#   sudo bash setup-diskguard.sh run        clean now (what the timer runs)
#   sudo bash setup-diskguard.sh status     disk use, biggest folders, timer state
#   sudo bash setup-diskguard.sh remove     turn the timer off
# Never touches: trades.json, scores.json, chat.json, ctrader-tokens.json, /etc/flappy/*.env, the MT5 account/config.
set -u
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
used() { df --output=pcent / | tail -1 | tr -dc 0-9; }

clean() {
  b="$(used)"; echo "disk before: ${b}% used"
  # 1. systemd journal: cap at 200 MB and keep two weeks
  mkdir -p /etc/systemd/journald.conf.d
  printf '[Journal]\nSystemMaxUse=200M\nMaxRetentionSec=2week\n' > /etc/systemd/journald.conf.d/aleiapps.conf
  systemctl restart systemd-journald 2>/dev/null
  journalctl --vacuum-size=200M --vacuum-time=14d >/dev/null 2>&1
  # 2. package download cache
  apt-get clean >/dev/null 2>&1
  # 3. rotated and old logs, crash dumps, temp files
  find /var/log -type f \( -name '*.gz' -o -name '*.[0-9]' -o -name '*.old' \) -delete 2>/dev/null
  find /var/log -type f -name '*.log' -size +50M -exec truncate -s 0 {} + 2>/dev/null
  find /var/crash -type f -delete 2>/dev/null
  find /tmp /var/tmp -xdev -type f -mtime +3 -delete 2>/dev/null
  # 4. this app: leftover temp files and oversized logs
  find "$DIR" -maxdepth 1 -type f \( -name '*.tmp' -o -name '*.log' \) -mtime +1 -delete 2>/dev/null
  # 5. MT5 under Wine (user mt5): terminal/EA logs, tester leftovers, Wine temp
  for H in /home/mt5 /root; do
    for P in "$H/.wine-mt5" "$H/.wine"; do [ -d "$P" ] || continue
      find "$P" -type d \( -name Logs -o -name logs -o -name Tester -o -name Temp \) -prune -exec sh -c 'find "$1" -type f -mtime +2 -delete' _ {} \; 2>/dev/null
      find "$P" -type f -name '*.dmp' -delete 2>/dev/null
    done
  done
  # 6. docker, if it is ever installed
  command -v docker >/dev/null 2>&1 && docker system prune -af >/dev/null 2>&1
  a="$(used)"; echo "disk after:  ${a}% used"
  if [ "$a" -ge 80 ]; then echo "WARNING: still ${a}% full. Biggest folders:"; du -xh --max-depth=2 / 2>/dev/null | sort -rh | head -15; fi
}

case "${1:-install}" in
  run) clean ;;
  status)
    df -h / | tail -2
    echo "--- biggest folders"; du -xh --max-depth=2 / 2>/dev/null | sort -rh | head -15
    echo "--- journal"; journalctl --disk-usage 2>/dev/null
    echo "--- timer"; systemctl list-timers --all | grep -i aleiapps-diskguard || echo "timer not installed (sudo bash setup-diskguard.sh)" ;;
  remove)
    systemctl disable --now aleiapps-diskguard.timer 2>/dev/null
    rm -f /etc/systemd/system/aleiapps-diskguard.service /etc/systemd/system/aleiapps-diskguard.timer
    systemctl daemon-reload; echo "diskguard removed" ;;
  install|*)
    cat > /etc/systemd/system/aleiapps-diskguard.service <<EOF
[Unit]
Description=Clean logs and caches so the disk does not fill up
[Service]
Type=oneshot
ExecStart=/usr/bin/env bash $DIR/setup-diskguard.sh run
EOF
    cat > /etc/systemd/system/aleiapps-diskguard.timer <<EOF
[Unit]
Description=Daily disk cleanup
[Timer]
OnCalendar=*-*-* 04:15:00
RandomizedDelaySec=600
Persistent=true
[Install]
WantedBy=timers.target
EOF
    systemctl daemon-reload; systemctl enable --now aleiapps-diskguard.timer
    clean
    echo; echo "Diskguard is on (daily 04:15). The site also writes a log line and an inbox note when the disk passes 80%." ;;
esac
