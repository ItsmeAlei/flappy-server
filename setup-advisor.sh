#!/bin/bash
# Turns on the AI trading advisor on trading.aleiapps.com (Claude Sonnet 5.5 through the Anthropic API).
# Run on the droplet:  sudo bash setup-advisor.sh      ("sudo bash setup-advisor.sh remove" turns it off)
# The key is saved to /etc/flappy/advisor.env (root only), loaded by a systemd drop-in. Nothing goes in the repo or on screen.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
DIR=/etc/systemd/system/flappy.service.d
FILE=$DIR/advisor.conf
ENVF=/etc/flappy/advisor.env
if [ "${1:-}" = remove ]; then rm -f "$FILE" "$ENVF"; systemctl daemon-reload; systemctl restart flappy; echo "AI advisor turned off."; exit 0; fi
echo "AI advisor setup for trading.aleiapps.com"
echo "Paste an Anthropic API key from console.anthropic.com (Settings > API keys). It is hidden while you paste."
read -r -s -p "Anthropic API key (hidden): " KEY </dev/tty; echo
KEY="${KEY//[[:space:]]/}"
case "$KEY" in sk-ant-*) ;; *) echo "That doesn't look like an Anthropic key (it should start with sk-ant-)."; exit 1 ;; esac
read -r -p "Messages per person per day [30]: " PER </dev/tty
read -r -p "Messages for everyone together per day [300]: " ALL </dev/tty
PER="${PER//[^0-9]/}"; ALL="${ALL//[^0-9]/}"
mkdir -p "$DIR" /etc/flappy
umask 077
{
  echo "ANTHROPIC_API_KEY=$KEY"
  echo "ADVISOR_USER_DAILY=${PER:-30}"
  echo "ADVISOR_GLOBAL_DAILY=${ALL:-300}"
} > "$ENVF"
chown root:root "$ENVF"; chmod 600 "$ENVF"
printf '[Service]\nEnvironmentFile=%s\n' "$ENVF" > "$FILE"; chmod 644 "$FILE"
systemctl daemon-reload
systemctl restart flappy
echo "Saved to $ENVF (readable by root only) and restarted the app. The advisor is on."
