FLAPPY LEADERBOARD SERVER
=========================

1. Install Node.js (LTS) from https://nodejs.org if you don't have it.
2. Double-click start.bat. A window opens and prints the game's addresses.
3. Open http://localhost:8080 in your browser to play.

The leaderboard (daily, weekly, monthly, all time) is saved in scores.json in
this folder. It survives restarts. To wipe it, stop the server and delete
scores.json.

LET OTHER PEOPLE PLAY
---------------------
Same Wi-Fi: send them the "On your Wi-Fi" address from the window. If it won't
open for them, Windows Firewall may be asking to allow Node.js. Click Allow.

Over the internet: use a tunnel while the server is running, for example
  ngrok http 8080            (https://ngrok.com)
  cloudflared tunnel --url http://localhost:8080   (Cloudflare)
and send people the https address it prints. Only the game and leaderboard are
exposed. Nothing else on your computer is reachable through the server.

NOTES
-----
- The server only works while your computer is on and the window is open.
- Players pick a name in the Leaderboard window. There is no sign-in and no
  cheat protection, so share it with people you trust.
- Daily, weekly and monthly boards reset at midnight UTC. Weeks start Monday.
- To use a different port: set PORT=9000 before running (cmd: set PORT=9000).

AUTOMATIC UPDATES
-----------------
This folder is a Git clone of https://github.com/ItsmeAlei/flappy-server.
Every time you run start.bat it downloads the newest game files first, then
starts the server. To update the live game: close the server window and run
start.bat again. scores.json is never uploaded or overwritten.
If Git is missing or there is no internet, start.bat just runs what you have.

LIVE SERVER AUTO-DEPLOY (droplet)
- Merging to main updates the live site only if the droplet pulls it. To install or repair that: sudo bash setup-autodeploy.sh
  (systemd timer every minute: git fetch + reset --hard to origin/main, restart `flappy` when changed).
  It also installs the daily disk cleanup (setup-diskguard.sh: journal cap 200 MB, apt cache, old logs, MT5/Wine logs).
  Disk over 80% -> log line + inbox note to admins. Check: sudo bash setup-diskguard.sh status.
  Check: sudo bash setup-autodeploy.sh status.  Update right now: sudo bash setup-autodeploy.sh run.

TradeLocker (trading.aleiapps.com "Send to TradeLocker")
- On the droplet: sudo bash setup-tradelocker.sh   (asks for demo/live, TradeLocker email, password, server, account number, and the Google email allowed to send orders)
- Details are saved to /etc/flappy/tradelocker.env (root only), never to the repo. "sudo bash setup-tradelocker.sh remove" disconnects.
- Every order needs a confirm tap on the page; the server re-checks 1% risk, ACG daily/max loss room and duplicates before sending.

cTrader (The5ers) — "Send to cTrader"
- Register an app at openapi.ctrader.com (redirect URL can be https://example.com), wait until it shows Active, then use its Playground (scope: trading) to get an access token and refresh token.
- On the droplet: sudo bash setup-ctrader.sh   (asks for demo/live, Client ID, Client Secret, access token, refresh token, account number, and the Google email allowed to send orders)
- Saved to /etc/flappy/ctrader.env (root only). Refreshed tokens are kept in ctrader-tokens.json next to server.js (git-ignored). "sudo bash setup-ctrader.sh remove" disconnects.
- If both cTrader and TradeLocker are set up, cTrader is used.

TRADING SITE VERSION (trading.aleiapps.com)
-------------------------------------------
The trading page header shows "Beta Version 1.0.N". It lives in one place: the
element id="appVer" inside the encrypted page (site/trading/data.json). Every
merged pull request that changes the trading site bumps the last number by one
(1.0.0, 1.0.1, 1.0.2, ...). Started at 1.0.0 on 2026-12-06.
