#!/bin/bash
# Stores TradeLocker login details for trading.aleiapps.com in a root-only env file (loaded by a systemd drop-in), then restarts the app.
# Run on the droplet:  sudo bash setup-tradelocker.sh
# Nothing typed here is saved in the repo or shown on screen. Run it again to change anything; run with "remove" to delete.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
DIR=/etc/systemd/system/flappy.service.d
FILE=$DIR/tradelocker.conf
ENVF=/etc/flappy/tradelocker.env
if [ "${1:-}" = remove ]; then rm -f "$FILE" "$ENVF"; systemctl daemon-reload; systemctl restart flappy; echo "TradeLocker connection removed."; exit 0; fi
echo "TradeLocker setup for trading.aleiapps.com"
echo "Use the details you sign in to TradeLocker with (Alpha Capital emails them with each account)."
read -r -p "Demo or live account? [demo/live] (start with demo): " ENVIN </dev/tty
case "${ENVIN,,}" in
  live) TLENV=https://live.tradelocker.com ;;
  demo|"") TLENV=https://demo.tradelocker.com ;;
  https://*) TLENV="$ENVIN" ;;
  *) echo "Type demo or live."; exit 1 ;;
esac
read -r -p "TradeLocker email: " EMAIL </dev/tty
read -r -s -p "TradeLocker password (hidden): " PASS </dev/tty; echo
read -r -p "Server name (shown on the TradeLocker login screen, e.g. the Alpha Capital server): " SERVER </dev/tty
read -r -p "Account number (the digits after # in TradeLocker's account menu; Enter for the first account): " ACCT </dev/tty
read -r -p "Google email allowed to send orders from the site: " ALLOW </dev/tty
[ -n "$EMAIL" ] && [ -n "$PASS" ] && [ -n "$SERVER" ] && [ -n "$ALLOW" ] || { echo "Email, password, server and Google email are all needed."; exit 1; }
ACCT="${ACCT//[^0-9]/}"; ALLOW="${ALLOW// /}"
b64() { printf '%s' "$1" | base64 -w0; }
mkdir -p "$DIR" /etc/flappy
umask 077
{
  echo "TL_ENV=$TLENV"
  echo "TL_EMAIL_B64=$(b64 "$EMAIL")"
  echo "TL_PASSWORD_B64=$(b64 "$PASS")"
  echo "TL_SERVER_B64=$(b64 "$SERVER")"
  echo "TL_ACCOUNT_ID=$ACCT"
  echo "TL_ALLOW=$ALLOW"
} > "$ENVF"
chown root:root "$ENVF"; chmod 600 "$ENVF"
printf '[Service]\nEnvironmentFile=%s\n' "$ENVF" > "$FILE"; chmod 644 "$FILE"
systemctl daemon-reload
systemctl restart flappy
echo "Saved to $ENVF (readable by root only) and restarted the app."
echo "Now open trading.aleiapps.com, sign in with Google, and look for the TradeLocker panel."
