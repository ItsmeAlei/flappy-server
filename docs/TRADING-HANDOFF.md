# trading.aleiapps.com handoff

This is a short guide to the trading site for whoever picks up the work next. It's current as of Beta Version 1.0.34 (2026-12-06).

## How it runs
- `server.js` is a single Node file with no dependencies. It runs on a DigitalOcean droplet as the systemd service `flappy` behind Caddy (port 8080). A timer pulls `main` every minute, so **a merge to main is a deploy**.
- Host routing: `aleiapps.com` serves `site/index.html`. `trading.aleiapps.com` serves `site/trading/` plus the `/api/*` trading routes. Any other host serves the Flappy game.
- Secrets live only in root-only env files on the droplet (`/etc/flappy/*.env`, systemd drop-ins). That covers `TWELVEDATA_API_KEY`, `GOOGLE_CLIENT_ID`, the TradeLocker `TL_*` and cTrader `CT_*` variables, and `CHAT_ADMINS`. Never commit them.
- Git-ignored runtime files sit next to server.js: `trades.json` (users, journal, tips, sim sessions, trusted page key), `fx-cache.json` (candle cache), `chat.json`, `ctrader-tokens.json`.

## The encrypted page
- `site/trading/index.html` is only a lock screen. The real page (one big HTML file with inline CSS and JS) is AES-GCM encrypted in `site/trading/data.json` as `{iv, ct, vh}`.
- Key derivation: PBKDF2-SHA256(password, salt `S`, `N` iterations) gives 64 bytes. The first 32 are the AES key and the last 32 are the proof, whose sha256 is `vh` (checked by `POST /api/try`; 4 wrong tries locks for 30 minutes).
- **The password is not stored anywhere in the repo or in memory.** Ask Al for it.
- **Fast edit loop** (1.0.12+). Put the password in `.trading-pw` in the repo root (git-ignored), or pass `PW=...`.
  ```
  node tools/trading/page.js unpack   # decrypts into .trading-src/ (git-ignored), split into ~24 small files
  # edit .trading-src/style.css, body.html (HTML + #appVer), js/NN-<section>.js (one per "// ---- Section ----")
  node tools/trading/page.js bump     # Beta Version +1 (once per PR)
  node tools/trading/page.js pack     # syntax-checks the script, checks the password isn't in git, encrypts, re-decrypts to verify
  node tools/trading/test/run.js      # ~15 s: unlock + Select pair + What do I do now + simulator on iPhone 13 and 1366x800
  ```
  - The browser still gets one encrypted page, byte for byte the joined files. The split is only for editing; nothing changed for visitors.
  - `pack` refuses if `data.json` changed since `unpack` (another thread merged a page change): unpack again and redo the edit.
  - `run.js` fakes Twelve Data, Yahoo, Forex Factory, Frankfurter, Google fonts/GSI and serves lightweight-charts 4.2.3 from an npm cache. Screenshots go to `/tmp/trading-shots`. Options: `--only phone|pc`, `--signed-in` (fake verified Google account), `--steps file.js` for your own checks (see `tools/trading/test/steps-play.js`). It exits 1 on any page error or failed check.
  - `tools/trading/dec.js` / `enc.js` still work for one-off whole-file edits.
- Signed-in Google users whose account is trusted skip the password (`/api/unlock/session`). If the password or key ever changes, they need to enter it once more.

## Rules Al set
- **Version bump on every merged PR that changes the trading page.** Change `#appVer` "Beta Version 1.0.N" by +1. The next one is **1.0.45**. README.txt documents this too.
- **Merge tested PRs to main without asking.** Before each PR, reset the branch to `origin/main` (other threads push to main often).
- **Mobile first.** Al mostly uses an iPhone. Test at iPhone 13 and at 1366x800. iOS Safari has no scroll anchoring (see the caveats below).
- **Risk:** sizing targets 1% of the account per trade. Prop-firm daily and max loss limits come from `PROGRAMS` (page) and `T_PROGRAMS` (server). **Keep the two in sync.**
- **Orders:** every order needs a confirm tap. No fully automatic trading. The server re-checks risk, room and duplicates.
- **Chat:** signed-in, verified users only. First names and HMAC ids, never emails, plain text only.
- **Honesty:** never invent edges or causes.
  - The real-data backtest shows about 53% wins (the BT_NOTE "Reality check").
  - The Strategy lab stays locked unless a variant passes the out-of-sample test.
  - "Why it worked/failed" only states causes found in real data.

## Features and where they live (page JS function names)
- **Firms and programs:** `PROGRAMS` holds firms 5ers / lucid (futures only, dollar rules via `usdRule`) / acg (not for US clients). The server mirror is `T_PROGRAMS`.
- **Advice:** `advise(ctx)` and `optionAdvice()` build the cards. They're rendered by `showAdvice` (main) and the `#simWdn` handler (simulator). Headings read "EURUSD Long/Short". `takeMeBtn` adds the Take me there button: plan lines via `drawPlanLines`, and a same-date market switch via `switchSimPair`.
- **Futures sizing:**
  - `futSize` and `futFit` use `FIT_MIN=0.2`.
  - `FUT_MODE` (localStorage `fut-mode`) is skip / more (risk up to 1.3%) / tight (1 micro with the stop pulled in).
  - `simFit` applies it in the simulator.
- **Simulator:**
  - Lifecycle: `startSim`, `step`, `fastForward` (with `sim.batch`), `applyState` / `simState` (saved locally and in `/api/sim`), `switchTf`, `renderTfBar`.
  - `tfWhy` / `TF_REACH` explain why a timeframe is dimmed.
  - `simBank` keeps the balance per account size.
  - Play (`playStep`) only runs while a trade is open and pauses with a `#simPop` popup when it closes; with no open trade it shows a "No ongoing trades" popup. Go still moves without a trade.
  - What-if preview (1.0.15): `wiStart/wiTick/wiStop`, bar `#wiBar` above the chart. Shows the hidden candles to the exit on the main chart; Back to replay restores `sim.cs.slice(0,sim.i+1)`. Clock and balance never change. `whatIfCalc` does the math; Play with plan lines (`sim.plan`) plays the preview. `simElapsed()` shows "In trade: …" under the chart.
  - 1.0.17: `#simNextWk` Next trade of the week (confirm + close open trade, batch-steps to next Monday 00:00 UTC, `towPickAt` ranking, switches market with `switchSimPair`, opens with 1% sizing). `#simNew` is now **Reset balance** (`resetBalance`, keeps date/pair/history); the old pick-row reset button is gone (`resetBtn` returns null).
  - 1.0.18: AI trading advisor. Menu > "AI trading advisor" opens `#adv` (separate from people chat; Tips hidden while open). Signed-in only (server returns 401 otherwise). Page sends `advContext()` (firm rules, 1% rule, sim data only up to the replay candle, or live market/journal/news); server `advisorApi` in server.js adds date/name/journal stats and streams NDJSON from Claude Sonnet 5.5 (`claude-sonnet-5-5`, raw https, no deps). Env: ANTHROPIC_API_KEY, ADVISOR_USER_DAILY (30), ADVISOR_GLOBAL_DAILY (300), ADVISOR_MAX_TOKENS (1200), set on the droplet with `sudo bash setup-advisor.sh` (writes root-only /etc/flappy/advisor.env; `remove` turns it off). Usage counts live in trades.json (`advisor`); only counts are logged. Test: steps-advisor.js (mock streams a fake reply).
  - 1.0.19: advisor opens from a floating `#advBtn` "AI advisor" (right side, above Tips; draggable, `adv-pos-v1`), no longer in Menu. Tips and advisor share `fabDragOn(b,key)` and `fabDodgeOn(b,avoid)` in js/05; the advisor dodges Tips too.
  - 1.0.20: Next trade of the week always goes to the best-ranked pair/contract across the whole market. If nothing fits 1% it still moves there (`towPickAt` returns `over`) and says why no trade opened; when the current pair is still the best, the message says so.
  - 1.0.21: Menu > Prop firm strategies (`openStrat`, js/25, reuses `#towPop`). Honest warning first (about 53% wins, no proven edge), account numbers from `curRules()`, then a futures set (Lucid: micros, trailing lock, flat by 4:45 PM ET, 8:30/2 PM ET news) or a forex set (The5ers/ACG: floating losses count, currency stacking, news rule, 5 PM NY rollover). NOTE: the confidence-factors file (last js in order.txt) closes the page's main closure, so new feature files go BEFORE it in order.txt. `unpack` renumbers files from their header comments, so check order.txt after each unpack.
  - 1.0.22: Chat messages clear after CHAT_TTL_HOURS (default 24; `chatPrune` in server.js). Inbox (header ✉ `#inboxBtn`, panel `#inbox`, js inbox file): per-user `u.inbox` in trades.json, GET /api/inbox, POST /api/inbox/read {id|all}, /api/inbox/delete {id|all}. Messages come from `inboxTradeClosed(u, t, how)`: broker sync (also a 5-minute background sweep of open broker trades) and live journal trades changed from open to win/loss/breakeven. Sim trades never send. Future live trading should call `inboxTradeClosed` when a position closes.
  - 1.0.23: MT5 bridge (Al chose an EA on his own PC, no paid service). EA `tools/mt5/AleiappsBridge.mq5` (served at /mt5/AleiappsBridge.mq5) POSTs /api/mt5/sync every 2s with header X-MT5-Key: account, positions, wanted quotes, last 3 days of close deals, command results. Server (`MT5B` adapter, `mt5Sync`) answers text lines `CMD|id|buy/sell|PAIR|lots|sl|tp`, `WANT|PAIRS`; each command is handed out once. `activeBroker()` picks MT5 while the EA checked in within 15s, else cTrader, TradeLocker. Env MT5_KEY/MT5_ALLOW in /etc/flappy/mt5.env via `sudo bash setup-mt5.sh` (prints key on the droplet screen; `show`, `remove`). Menu > MT5 (`openMt5`, reuses #towPop) shows online/offline, account, positions, setup steps. Closes flow to journal + inbox via brokerSyncClosed. The EA was not compiled in the sandbox (no MetaEditor); test steps-mt5.js uses a fake EA in the page.
  - 1.0.24: `setup-mt5-server.sh` runs MT5 on the droplet itself (Al asked for browser-only): Wine (WineHQ repo, distro fallback) + Xvfb, user `mt5`, silent `mt5setup.exe /auto`, EA compiled with MetaEditor64 /portable (log shown), systemd units aleiapps-xvfb + aleiapps-mt5 (terminal64 /portable /config:C:\aleiapps\startup.ini with [Common] Login/Password/Server, [StartUp] Expert=AleiappsBridge + ExpertParameters=aleiapps.set). Password typed on the droplet only, stored chmod 600 for mt5. Adds 2 GB swap if RAM < 2 GB. Subcommands: login, status, restart, remove. Not run in the sandbox (no droplet/Wine here). In-page steps now list the server option first.
  - 1.0.25: MT5 pop-up uses server-side `ago` for last check-in (phone/PC clocks differ), warns when MT5 reports login 0 (not logged into a trade account), and the server refuses orders in that state.
  - 1.0.26: New order ticket (`#otModal`, `openTicket`; POST /api/broker/preview sizes lots from risk % <= 1% using broker price, then the usual `openSend` confirm + /api/broker/order). Close/Edit on open trades (MT5 only): POST /api/broker/close, /api/broker/modify (stop required, right side of price, risk <= 1% of account). EA v2 handles `CLOSE|id|ticket` and `MODIFY|id|ticket|sl|tp` and reports `ver:2`; older EA gets an 'update the EA' message. MT5 pop-up floats (`towFloat`, #towPop.floaty, drag by #towH, sessionStorage tow-pos). Broker status now retries every 30s after an error, so Send to MT5 appears when the EA comes online later.
  - 1.0.27: Trade chart sheet "Replay price action" (`#tchartPlay`, `tcReplayStep` in the why/missed js): rebuilds candles from entry to exit+3 with play/pause/again, shows day N, price and pips, exit marker when reached, result at the end. Uses X.cs/X.s0/X.s1 saved by drawTradeChart; TF change or close stops it. Test: steps-replay.js. Workflow (Al): batch related asks per PR; another trading thread may bump versions, so reset to origin/main first.
  - 1.0.28: MT5 New order: tap outside closes (otModal/pmModal), "★ Recommendation" (#otRec) fills best ranked non-over idea from advise() with win chance + duration (analyse) and repeats them in the review note; server no-price error explains EA update / Market Watch, preview returns `closed`; EA v3 (ver 3) sends last close when no tick + closed flag (Al must re-download/compile). Menu "Trade now ▸" (#menuNow/#menuNowList, js/26b) holds MT5, Tradovate, TradingView; the last two are honest "how it could connect" panels only. Tests: steps-mt5.js, steps-tradenow.js.
  - 1.0.29 (Al chose the free route): Trade now > TradingView opens the selected pair/contract chart (tvUrl, FX:PAIR or CME_MINI/NYMEX/COMEX front month 1!); Trade now > Tradovate shows this week's best futures plan (loadMkt('fut') + advise, skips over-1%) to enter by hand: contract, side, contracts, stop/target in ticks, risk, win chance. No Tradovate API (needs $25/mo + live $1K account, not for Lucid). Test: steps-tradenow.js.
  - 1.0.30: Menu > Settings (last item, `#menuSet` → `openSettings`, modal `#setPop`, js site-color-settings file): site color from a canvas color wheel (hue by angle, saturation by radius), H/S/L sliders, hex box, 8 presets, scope Whole site (tints --bg/--surface/--hero/--line/--ink/--muted from the hue) or Buttons and links only, Reset to default. `thApply` sets inline CSS vars on <html> and auto-adjusts lightness so --sky has >=4.5:1 contrast on bg/surface, ink/muted stay readable, and `--on-sky` (white or dark) is used for text on --sky buttons. Follows light/dark mode. Saved in localStorage `theme-v1` {hex,scope,at}; signed-in users also GET/POST /api/prefs (u.prefs.theme, newer `at` wins, `themeSync`). The lock screen keeps default colors. Test: steps-theme.js (run with --signed-in too). Next version: 1.0.31.
  - 1.0.31: Trade now sub-list is a flyout to the right of the menu (`.amenu-sub` position:fixed, `placeNow` in the trade-now js): right of the row; if no room, left; if neither (phone), clamped on screen just below the row. Opens on mouse hover too.
  - 1.0.32: MT5 price debugging. EA v4 sends {err:'no symbol'|'no price, history loading'} for wanted pairs it can't price (adds SymbolInfoTick + CopyRates fallbacks); server keeps mt5.qerr/wantSent, mt5Quote stops early on an EA error and explains the cause (old EA version, no symbol, no history, EA silent) + adds a forex-closed note (fxWeekend: Fri 22:00 to Sun 22:00 UTC, EST approximation). MT5 pop-up shows 'EA version N', warns when below eaLatest (4), and notes when forex is closed. Next version: 1.0.33.
  - 1.0.33: Prop firm option "MT5 (demo)" (firm key mt5; programs md = no loss limits, mdp = practice 5%/10%). Account size = live MT5 balance (loadBroker -> setMt5Bal, kept in localStorage mt5-bal-v1, $10,000 before first sight; offline = last known balance, note says so). Forex pickers, What do I do now, Trade of the week, sim, strategies, New order and Send to MT5 all work via the usual PROGRAMS plumbing. Server: T_PROGRAMS md/mdp (mt5:true) always use the EA's real balance, refuse when EA offline, skip max-loss room when max>=1. Tests: steps-mt5.js (end), steps-mt5demo.js. WRAP-UP: this thread ended after 1.0.33 (Al wants fewer updates per thread); new asks go to a fresh thread.
  - 1.0.34: **Pop-ups work from every Go to view**: `.modal`s are children of `#content`, and the rule that hides everything except the current view hid them on Journal/Missed/Lab (Menu items looked dead). The rule now has `:not(.modal)`. New pop-ups must be `.modal`. Test: steps-menu-all.js (every Menu item on every view, plus Main page). Menu > **Main page** (first item, `#menuHome`): `setView('main')` + scroll to top. Advisor header badge reads "ver 1.0.0" (`.advb`). **Tips pop-up** (js 30b): drag by its header (`localStorage tips-box-pos-v1`, clamped on screen, resets if unset), tap/click outside closes it (decided on pointerdown so re-rendered buttons and drags don't count). Test: steps-tips-pop.js. Known: steps-advisor.js fails 3 checks on main already (messages-left note timing), not from this change. Next version: 1.0.35.
  - 1.0.41: **The5ers live pop-up** (Menu > Trade now > Forex / The5ers, `#t5Pop`, js 36b): program/size picker (The5ers only; size auto-picks the size nearest the MT5 balance until changed, warns if >20% off), pair + 5m/15m/1h/4h/1D chart from /api/fx/candles, last candle moved by the live MT5 bid/ask every 2 s (new GET /api/broker/quote, MT5 only), entry/SL/TP lines, Buy/Sell (server preview sizes lots from risk % <= 1%, then the usual `openSend` confirm with `plan.account`/`plan.rules` overrides), open trades with Edit/Close. Warns (doesn't block) when MT5's server/company doesn't look like The5ers (`/5ers|five ?percent/i`) or the account is a demo. **Journal mirror** (`mt5Journal` in server.js, runs on each EA sync): for LIVE (non-demo) MT5 accounts only, MT5 positions appear in the allowed user's Live journal ("Opened in MT5 (The5ers)"), a matching hand-logged open trade (pair, side, lots +-0.01, entry +-15 pips) is linked instead of duplicated, `t.live` P&L + stop/target follow MT5, closes are filled by `brokerSyncClosed` every 10 s (result + inbox). Journal refreshes every 15 s while open MT5 trades exist. **Active accounts**: Open now loads the account in the simulator (`acctOpen`), cards show Current P&L incl. the open sim trade (`openPnl`). Tests: steps-t5.js, steps-t5journal.js, steps-accounts2.js (MT5_KEY/MT5_ALLOW env, `--signed-in`).
  - 1.0.42: Menu > Active accounts has a **Live account** section on top (`acctLive`, from `bk` / /api/broker/status: LIVE/DEMO tag, balance, equity, open P&L, positions, Trade button opens the The5ers pop-up; Not connected explains the site only sees the MT5 account the EA is logged in to). Simulator entries are tagged SIM. Test: steps-acclive.js.
  - 1.0.43: The The5ers pop-up is now its own view: **Go to > Live Trading** (`main[data-view=live]`, hash #live, section `#t5Pop` kept its id). It starts its polls/chart when the view shows and stops when you leave (400 ms watcher, `t5Start`/`t5Stop`). An account box `#t5Acct` shows balance, equity, open P&L and closed today. Menu > Trade now > Forex / The5ers and Active accounts > Live > Open both go to it.
  - 1.0.44: Al's The5ers account (#60017) is on **TradingView** inside hub.the5ers.com (no public API; The5ers terms §2 ban reverse engineering the website and §11.1 need written approval for automated trading software, so the site does NOT read or send anything there). Live Trading page has `#hubBox` "Open The5ers terminal" (`openHub`, window.open popup, account id in localStorage `t5-hub-id`, default 60017); the Active accounts Live box shows the same button instead of MT5 instructions when no MT5/cTrader account is connected. Official route if Al wants live data: a cTrader account (existing cTrader Open API adapter). Test: steps-hub.js.
  - `holdStart()` keeps the scroll position still on Go/Next/Play.
  - `updatePick` only rebuilds the weekly pick box when its key (`sim._pk`) changes. Rebuilding on every candle caused the iPhone page jump.
- **Chart tag:** `chartTag(el, sym, iv, t)` draws the "EURUSD · 4h" label plus the date.
- **Trade chart sheet:** `openTradeChart`, `drawTradeChart`, `tradeCandles` (1D/1W plus sim timeframes), `tradeWhy`. The High-impact news fact has a (?) (`#nwQ`/`#nwX`, `newsExplain`, `NEWS_KINDS`): what the release is, the usual reaction, the numbers we have, and that day's daily move vs normal (≥1.5× = "likely played a part").
- **Missed trades view:** `runMissed`, with the `#mPair` / `#mAcct` / `#mLoss` filters.
- **Journal:** `/api/trades`, with Live and Simulation tabs.
- **Strategy lab:** `main[data-view=lab]`, setting `lab-v1`.
- **Tips:** `TIPS` (142 entries; indices are stable, so only append). State `tst` holds learned/queue/later/cycle/fav and is saved locally and in `/api/tips`. The gold star (`#tStar`) and `#tFavBtn` handle favorites. `tFavPace` shows a favorite every 5th tip.
- **Brokers:** "Send to broker" posts to `/api/broker/*`. cTrader Open API wins over TradeLocker when both are set up (setup scripts are `setup-ctrader.sh` and `setup-tradelocker.sh`).
- **UI:**
  - `#nav` "Go to" views; `ui-v1` restores the view, tabs, filters and scroll.
  - Draggable Tips button (`tips-pos-v1`) that dodges controls.
  - Chat panel (`/api/chat`).
  - Online count (`/api/online` heartbeat).
  - Header Menu ▾ (opens on hover on PC, tap on touch). Trading page item: **Trade of the week** (`#menuTow` → `openTow`, popup `#towPop`): top-ranked setup from `advise` with open trades and loss room ignored, first plan that fits 1%, futures when the firm is Lucid, as of the replay date in a running sim; What happens + Take me there. Title shows the week's dates (`weekRange`). **Trade of last week** (`#menuTol` → `openTol`): last week's top pick replayed on daily closes like Missed trades, W/L badge, entry/exit dates, $ and %, Open chart. Both use `ctx.rankOnly` so loss room never blocks the ranking. The aleiapps.com header still has the "Coming soon" placeholder.

## Data sources and limits
- **Twelve Data (forex):**
  - Basic plan. The server keeps its own budget of 7 calls per minute and 750 per day, and caches in `fx-cache.json` with incremental `start_date` fetches.
  - Credits are charged per symbol, so batching saves nothing.
  - It keeps up to 5,000 candles per series (`SERIES_MAX`): about 4 days of 1m, 3 weeks of 5m, 10 weeks of 15m, 9 months of 1h, and years of 4h, 1D and 1W.
  - **No futures or commodities on Basic.**
- **Yahoo Finance v8 chart (futures, delayed):**
  - `ES=F` etc., with `YAHOO_BASE` as an override.
  - Ranges: 1m for 7 days, 5m/15m for 60 days, 60m for 2 years.
  - If Yahoo fails, it falls back to ETFs on Twelve Data (SPY/QQQ/USO/GLD, scaled and labelled as an estimate).
- **Frankfurter v2:** the browser falls back to it for daily rates and USD conversion.
- **News:** a built-in FOMC/ECB/NFP list plus the Forex Factory weekly feed (`/api/news`). From 1.0.14 each fetched FF week (with forecast/previous, and actual if the feed ever has it) is saved in `fx-cache.json` as `fxStore.news` (2 years) and replaces the built-in list for weeks it covers. Weeks before December 2026 only have the built-in dates. The feed has no actual results as far as we know, so the page never claims one. Times show the viewer's own time zone with its label (Al: CST).

## Testing tips
- Start with `node tools/trading/test/run.js` (above): it already does everything below. The notes here are for when you need more.
- Browsers can't set Host, so send `X-Forwarded-Host: trading.aleiapps.com` (or `aleiapps.com`) to a local server.
- The cloud sandbox can't reach Twelve Data, Yahoo, Frankfurter or Google. Mock them in Playwright (route Google fonts, unpkg lightweight-charts 4.2.3, GSI and Frankfurter). For the server, mock `tdGet` and Yahoo with a `node -r` preload.
- Fake Google sign-in: generate an RSA JWKS plus a signed ID token (aud = your test `GOOGLE_CLIENT_ID`) and serve the JWKS in place of `https://www.googleapis.com/oauth2/v3/certs`.
- To mimic iPhone scrolling in Chromium, add `*{overflow-anchor:none}`.
- Playwright treats `aria-disabled` buttons (dimmed timeframes) as disabled. Use `{force:true}`.

## Known caveats
- Twelve Data's rate limits can make a timeframe switch fail for a minute. The page says so and suggests trying again.
- The aleiapps.com front page still shows the Flappy-driven "BETA 1.0.x" badge (`renderSite` in server.js), not the trading version. Al hasn't decided on this yet.
- The5ers and cTrader for US clients: sources disagree. Al was told to confirm with support. ACG may ban bots on non-MT5 accounts.
- `fx-cache.json` is the only candle store. Deleting it forces full refetches, which cost credits.
