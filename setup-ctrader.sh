#!/bin/bash
# Connects trading.aleiapps.com to a cTrader account (The5ers) through the cTrader Open API.
# Run on the droplet:  sudo bash setup-ctrader.sh      ("sudo bash setup-ctrader.sh remove" disconnects)
# Details are saved to /etc/flappy/ctrader.env (root only), loaded by a systemd drop-in. Nothing goes in the repo or on screen.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
DIR=/etc/systemd/system/flappy.service.d
FILE=$DIR/ctrader.conf
ENVF=/etc/flappy/ctrader.env
if [ "${1:-}" = remove ]; then rm -f "$FILE" "$ENVF"; systemctl daemon-reload; systemctl restart flappy; echo "cTrader connection removed."; exit 0; fi
echo "cTrader setup for trading.aleiapps.com"
echo "You need the Client ID and Secret from openapi.ctrader.com (Applications > Credentials),"
echo "and an access token + refresh token from that app's Playground (scope: trading)."
read -r -p "Demo or live account? [demo/live] (start with demo): " ENVIN </dev/tty
case "${ENVIN,,}" in live) CTENV=live ;; demo|"") CTENV=demo ;; *) echo "Type demo or live."; exit 1 ;; esac
read -r -p "Client ID: " CID </dev/tty
read -r -s -p "Client Secret (hidden): " CSEC </dev/tty; echo
read -r -s -p "Access token (hidden): " ATOK </dev/tty; echo
read -r -s -p "Refresh token (hidden): " RTOK </dev/tty; echo
read -r -p "Account number shown in cTrader (Enter for the first $CTENV account): " ACCT </dev/tty
read -r -p "Google email allowed to send orders from the site: " ALLOW </dev/tty
[ -n "$CID" ] && [ -n "$CSEC" ] && [ -n "$ATOK" ] && [ -n "$ALLOW" ] || { echo "Client ID, secret, access token and Google email are all needed."; exit 1; }
ACCT="${ACCT//[^0-9]/}"; ALLOW="${ALLOW// /}"
b64() { printf '%s' "$1" | base64 -w0; }
mkdir -p "$DIR" /etc/flappy
umask 077
{
  echo "CT_ENV=$CTENV"
  echo "CT_CLIENT_ID_B64=$(b64 "$CID")"
  echo "CT_CLIENT_SECRET_B64=$(b64 "$CSEC")"
  echo "CT_ACCESS_TOKEN_B64=$(b64 "$ATOK")"
  echo "CT_REFRESH_TOKEN_B64=$(b64 "$RTOK")"
  echo "CT_ACCOUNT=$ACCT"
  echo "CT_ALLOW=$ALLOW"
} > "$ENVF"
chown root:root "$ENVF"; chmod 600 "$ENVF"
printf '[Service]\nEnvironmentFile=%s\n' "$ENVF" > "$FILE"; chmod 644 "$FILE"
systemctl daemon-reload
systemctl restart flappy
echo "Saved to $ENVF (readable by root only) and restarted the app."
echo "Now open trading.aleiapps.com, sign out and back in with Google, and look for the cTrader panel."
