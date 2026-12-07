#!/usr/bin/env bash
# Auto-deploy for the droplet: every minute, fetch origin/main, make this folder match it exactly
# (git reset --hard; ignored runtime files like trades.json and scores.json are kept), and restart
# the `flappy` service only when something changed. A dirty working tree or a merge can no longer block updates.
#   sudo bash setup-autodeploy.sh            install or repair the timer, update now
#   sudo bash setup-autodeploy.sh status     show the timer, last runs and the version running
#   sudo bash setup-autodeploy.sh run        update right now
#   sudo bash setup-autodeploy.sh remove     turn it off
set -u
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SVC="${FLAPPY_SERVICE:-flappy}"
OWNER="$(stat -c %U "$DIR")"
BRANCH=main
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }

update() {
  cd "$DIR" || exit 1
  as() { if [ "$OWNER" = root ]; then "$@"; else runuser -u "$OWNER" -- "$@"; fi; }
  as git config --global --add safe.directory "$DIR" 2>/dev/null
  before="$(as git rev-parse HEAD 2>/dev/null)"
  as git fetch --quiet origin "$BRANCH" || { echo "fetch failed (network?)"; exit 1; }
  as git reset --hard "origin/$BRANCH" --quiet || { echo "reset failed"; exit 1; }
  after="$(as git rev-parse HEAD)"
  if [ "$before" != "$after" ]; then
    echo "updated $before -> $after: $(as git log -1 --format=%s)"
    systemctl restart "$SVC" && echo "restarted $SVC"
  else
    echo "already up to date ($after)"
  fi
}

case "${1:-install}" in
  run) update ;;
  status)
    systemctl list-timers --all | grep -i "flappy-update" || echo "timer not installed (run: sudo bash setup-autodeploy.sh)"
    echo "--- last runs"; journalctl -u flappy-update.service -n 8 --no-pager 2>/dev/null
    echo "--- service"; systemctl is-active "$SVC"
    echo "--- folder is at"; (cd "$DIR" && git log -1 --format='%h %s (%cr)'; git status --short | head -5)
    echo "--- version served"; curl -s -m 5 "http://127.0.0.1:${PORT:-8080}/api/tver" || true; echo
    ;;
  remove)
    systemctl disable --now flappy-update.timer 2>/dev/null
    rm -f /etc/systemd/system/flappy-update.service /etc/systemd/system/flappy-update.timer
    systemctl daemon-reload; echo "auto-deploy removed" ;;
  install|*)
    cat > /etc/systemd/system/flappy-update.service <<EOF
[Unit]
Description=Pull origin/main and restart $SVC when it changed
[Service]
Type=oneshot
ExecStart=/usr/bin/env bash $DIR/setup-autodeploy.sh run
EOF
    cat > /etc/systemd/system/flappy-update.timer <<EOF
[Unit]
Description=Check for a new version every minute
[Timer]
OnBootSec=30
OnUnitActiveSec=60
AccuracySec=5
[Install]
WantedBy=timers.target
EOF
    systemctl daemon-reload
    # an older hand-made timer with another name may exist; leave it alone but tell the user
    systemctl list-timers --all 2>/dev/null | grep -i "flappy\|update" | grep -vi "flappy-update" | sed 's/^/note: other timer found: /'
    systemctl enable --now flappy-update.timer
    update
    [ -f "$DIR/setup-diskguard.sh" ] && bash "$DIR/setup-diskguard.sh" install
    echo; echo "Auto-deploy is on. Check any time with: sudo bash setup-autodeploy.sh status" ;;
esac
