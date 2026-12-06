#!/bin/bash
# Turns on the MT5 bridge for trading.aleiapps.com (the Aleiapps EA on your own PC talks to the site).
# Run on the droplet:  sudo bash setup-mt5.sh      ("sudo bash setup-mt5.sh remove" turns it off, "show" prints the key again)
# Makes a random bridge key, saves it with the allowed emails to /etc/flappy/mt5.env (root only) and restarts the app.
# The key is shown once on THIS screen so you can paste it into the EA's BridgeKey input. Never post it in chat or the repo.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
DIR=/etc/systemd/system/flappy.service.d
FILE=$DIR/mt5.conf
ENVF=/etc/flappy/mt5.env
if [ "${1:-}" = remove ]; then rm -f "$FILE" "$ENVF"; systemctl daemon-reload; systemctl restart flappy; echo "MT5 bridge turned off."; exit 0; fi
if [ "${1:-}" = show ]; then grep '^MT5_KEY=' "$ENVF" | cut -d= -f2; exit 0; fi
echo "MT5 bridge setup for trading.aleiapps.com"
read -r -p "Google email(s) allowed to send MT5 orders from the site (comma separated): " ALLOW </dev/tty
ALLOW="$(echo "${ALLOW// /}" | tr 'A-Z' 'a-z')"
case "$ALLOW" in *@*) ;; *) echo "Enter at least one email."; exit 1 ;; esac
KEY="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)"
mkdir -p "$DIR" /etc/flappy
umask 077
{ echo "MT5_KEY=$KEY"; echo "MT5_ALLOW=$ALLOW"; } > "$ENVF"
chown root:root "$ENVF"; chmod 600 "$ENVF"
printf '[Service]\nEnvironmentFile=%s\n' "$ENVF" > "$FILE"; chmod 644 "$FILE"
systemctl daemon-reload
systemctl restart flappy
echo
echo "MT5 bridge is on. Paste this key into the EA's BridgeKey input on your PC:"
echo
echo "    $KEY"
echo
echo "(Run 'sudo bash setup-mt5.sh show' to see it again. Running setup again makes a new key.)"
