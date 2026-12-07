// Aleiapps The5ers live P&L: reads the numbers already shown in the The5ers web terminal's Account Manager
// (balance, equity, P/L and the Positions table) and hands them to background.js, which sends them to trading.aleiapps.com.
// It makes NO requests to The5ers, never reads logins, cookies or storage, and never clicks or types anything.
// 1.0.1: also looks inside open shadow roots and grid layouts (role=row), matches headers loosely, works when the
// terminal sits in a frame from another the5ers.com / tradingview.com address, and reports what it found (popup "Status").
(function () {
  'use strict';
  // Only run inside the The5ers terminal (top page, or a frame whose top page is hub.the5ers.com).
  var inHub = /(^|\.)hub\.the5ers\.com$/.test(location.hostname);
  if (!inHub) {
    var anc = [];
    try { anc = [].slice.call(location.ancestorOrigins || []); } catch (e) {}
    if (!anc.some(function (o) { return /^https:\/\/hub\.the5ers\.com$/.test(o); })) {
      try { if (!/^https:\/\/hub\.the5ers\.com\//.test(document.referrer)) return; } catch (e) { return; }
    }
  }
  var last = '', lastSent = 0, lastDiag = '';
  // 1.0.3: the reading rules (labels, header patterns) are data. Built-in copy below; background.js downloads newer rules from
  // trading.aleiapps.com/ext/the5ers-config.json every few hours and stores them, so layout fixes need no new download. No remote code.
  var DEF = {"summaryTags": "div,span,td,th,dt,dd,p,label,b,strong", "labels": {"balance": ["Balance"], "equity": ["Equity"], "pnl": ["P/L", "P&L", "Unrealized P&L"]}, "headers": {"symbol": "^(symbol|instrument)", "side": "^side", "qty": "^(qty|quantity|amount|volume|size)", "entry": "^(avg fill price|avg price|average price|entry|open price|price)", "profit": "^(profit|unrealized|p&l|pl|pnl)", "stop": "^(stop loss|sl)", "target": "^(take profit|tp)", "opened": "^(date|time|open time)", "id": "^(position id|id)"}, "required": ["symbol", "side", "entry"], "gridSelector": "[role=grid],[role=table],[role=treegrid]", "accountParam": "tsAccountId", "titleRe": "^\\$\\s?[\\d.]+\\s?K\\b.{2,40}$", "platformRe": "tradingview|ctrader|mt5|metatrader", "headerTags": "div,span,h1,h2,h3,h4,p,b,strong"};
  var CFG = DEF, RX = {};
  function str(v, d) { return typeof v === 'string' && v.length < 300 ? v : d; }
  function strs(v, d) { return Array.isArray(v) && v.length && v.every(function (x) { return typeof x === 'string' && x.length < 60; }) ? v.slice(0, 8) : d; }
  function ms(v, d, lo, hi) { v = Number(v); return isFinite(v) && v >= lo && v <= hi ? v : d; }
  function rx(v, d) { try { return new RegExp(str(v, d), 'i'); } catch (e) { return new RegExp(d, 'i'); } }
  function useCfg(c) {
    c = c && typeof c === 'object' ? c : {};
    var L = c.labels || {}, H = c.headers || {};
    CFG = { summaryTags: str(c.summaryTags, DEF.summaryTags), headerTags: str(c.headerTags, DEF.headerTags), gridSelector: str(c.gridSelector, DEF.gridSelector),
      accountParam: /^[A-Za-z0-9_]{1,30}$/.test(c.accountParam || '') ? c.accountParam : DEF.accountParam,
      labels: { balance: strs(L.balance, DEF.labels.balance), equity: strs(L.equity, DEF.labels.equity), pnl: strs(L.pnl, DEF.labels.pnl) },
      required: strs(c.required, DEF.required),
      // 1.0.6: timing is data too (ms): full re-check, minimum gap between sends, resend when unchanged
      scanMs: ms(c.scanMs, 5000, 1000, 60000), minSendMs: ms(c.minSendMs, 2500, 2100, 60000), keepMs: ms(c.keepMs, 30000, 5000, 120000), quietMs: ms(c.quietMs, 700, 200, 10000) };
    RX = { title: rx(c.titleRe, DEF.titleRe), platform: rx(c.platformRe, DEF.platformRe), headers: {} };
    Object.keys(DEF.headers).forEach(function (k) { RX.headers[k] = rx(H[k], DEF.headers[k]); });
    try { document.querySelectorAll(CFG.summaryTags + ',' + CFG.headerTags + ',' + CFG.gridSelector); } catch (e) { CFG.summaryTags = DEF.summaryTags; CFG.headerTags = DEF.headerTags; CFG.gridSelector = DEF.gridSelector; }
  }
  useCfg(DEF);
  function loadCfg() { try { chrome.storage.local.get(['cfg'], function (o) { if (o && o.cfg) useCfg(o.cfg); }); } catch (e) {} }
  if (window === window.top) { try { chrome.runtime.sendMessage({ type: 'refresh' }); } catch (e) {} setTimeout(loadCfg, 3000); } // fresh rules when the terminal opens (1.0.4)
  loadCfg(); setInterval(loadCfg, 300000);
  function txt(el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function clean(s) { return String(s).replace(/[−‒–]/g, '-').replace(/\s|USD|\$/g, ''); }
  function isNum(s) { return /^[+\-]?[\d,]*\.?\d+$/.test(clean(s)); }
  function num(s) { return clean(s).replace(/[^0-9.\-]/g, ''); }
  // every element, including inside open shadow roots
  function all(root, sel) {
    var out = [].slice.call(root.querySelectorAll(sel));
    var hosts = root.querySelectorAll('*');
    for (var i = 0; i < hosts.length; i++) if (hosts[i].shadowRoot) out = out.concat(all(hosts[i].shadowRoot, sel));
    return out;
  }
  // summary: an element whose own text is exactly "Balance" etc.; value = nearest numeric text next to it
  function summaryAny(labels) { for (var i = 0; i < labels.length; i++) { var v = summary(labels[i]); if (v != null) return v; } return null; }
  function summary(label) {
    var els = all(document, CFG.summaryTags);
    var want = label.toLowerCase();
    for (var i = 0; i < els.length; i++) {
      var el = els[i]; if (txt(el).toLowerCase() !== want) continue;
      if ([].some.call(el.children, function (c) { return txt(c).toLowerCase() === want; })) continue; // use the innermost match
      var cands = [el.nextElementSibling, el.previousElementSibling];
      for (var p = el.parentElement, d = 0; p && d < 3; p = p.parentElement, d++) {
        cands.push(p.nextElementSibling);
        [].forEach.call(p.children, function (c) { if (c !== el && !c.contains(el)) cands.push(c); });
      }
      for (var j = 0; j < cands.length; j++) { var v = txt(cands[j]); if (v && v.length < 30 && isNum(v)) return num(v); }
      // label and value in one parent, e.g. "Balance 9,999.20"
      var pt = txt(el.parentElement), m = pt.match(new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '\\s*([+\\-\\u2212]?[\\d,]*\\.?\\d+)$', 'i'));
      if (m) return num(m[1]);
    }
    return null;
  }
  function norm(s) { return String(s).toLowerCase().replace(/[^a-z&/ ]/g, '').replace(/\s+/g, ' ').trim(); }
  function headerIndex(cells) {
    var m = {};
    cells.forEach(function (c, i) {
      var n = norm(c); if (!n) return;
      Object.keys(RX.headers).forEach(function (k) { if (m[k] == null && RX.headers[k].test(n)) m[k] = i; });
    });
    return m;
  }
  function rowsToPositions(head, rows) {
    var h = headerIndex(head);
    if (CFG.required.some(function (k) { return h[k] == null; }) || h.symbol == null) return null;
    var out = [];
    rows.forEach(function (r) {
      var sym = r[h.symbol]; if (!sym || norm(sym) === 'symbol') return;
      var g = function (k) { return h[k] != null && r[h[k]] != null ? r[h[k]] : ''; };
      out.push({ symbol: sym, side: g('side'), qty: num(g('qty')), entry: num(g('entry')), profit: num(g('profit')), stop: num(g('stop')), target: num(g('target')), opened: g('opened'), id: num(g('id')) });
    });
    return out;
  }
  // positions: a <table> or a role=row grid whose header has Symbol, Side and a fill/entry price
  function positions() {
    var tables = all(document, 'table');
    for (var i = 0; i < tables.length; i++) {
      var t = tables[i], head = [].map.call(t.querySelectorAll('thead th, thead td, thead [role=columnheader]'), txt);
      var body = [].slice.call(t.querySelectorAll('tbody tr'));
      if (!head.length) { var trs = [].slice.call(t.querySelectorAll('tr')); if (!trs.length) continue; head = [].map.call(trs[0].children, txt); body = trs.slice(1); }
      var ps = rowsToPositions(head, body.map(function (tr) { return [].map.call(tr.children, txt); }));
      if (ps) return ps;
    }
    var grids = all(document, CFG.gridSelector);
    for (var k = 0; k < grids.length; k++) {
      var rows = [].slice.call(grids[k].querySelectorAll('[role=row]')); if (rows.length < 1) continue;
      var cells = function (r) { var c = r.querySelectorAll('[role=columnheader],[role=gridcell],[role=cell]'); return [].map.call(c.length ? c : r.children, txt); };
      var ps2 = rowsToPositions(cells(rows[0]), rows.slice(1).map(cells));
      if (ps2) return ps2;
    }
    return null;
  }
  function account() {
    var re = new RegExp(CFG.accountParam + '=(\\d+)');
    var m = (location.search || '').match(re);
    if (m) return m[1];
    try { m = String(window.top.location.search).match(re); if (m) return m[1]; } catch (e) {}
    m = String(document.referrer || '').match(re);
    return m ? m[1] : '';
  }
  function diag(d) {
    var k = JSON.stringify(d); if (k === lastDiag) return; lastDiag = k;
    try { chrome.runtime.sendMessage({ type: 'diag', diag: d }); } catch (e) {}
  }
  function scan() {
    var bal = summaryAny(CFG.labels.balance), eq = summaryAny(CFG.labels.equity), pl = summaryAny(CFG.labels.pnl);
    var ps = positions();
    var top = window === window.top;
    if (bal == null && eq == null && !ps) { if (top) diag({ frame: location.host, found: false, frames: window.frames.length }); return; } // nothing of the Account Manager here
    diag({ frame: location.host, found: true, balance: bal != null, equity: eq != null, table: !!ps });
    var snap = { account: account(), balance: bal, equity: eq, pnl: pl, positions: ps || [], ver: chrome.runtime.getManifest().version };
    var key = JSON.stringify(snap), now = Date.now();
    if (key === last && now - lastSent < CFG.keepMs) return;
    if (now - lastSent < CFG.minSendMs) { later(CFG.minSendMs - (now - lastSent) + 50); return; } // send the change as soon as allowed
    last = key; lastSent = now;
    try { chrome.runtime.sendMessage({ type: 'snapshot', snap: snap }); } catch (e) {}
  }
  // 1.0.2: which account is open (top page only): account # from the address, the program title and platform from the page header,
  // e.g. "$10K High Stakes 10%" and "#60017 • TradingView • Forex". Lets "+ Add a live account" on the site add the real account.
  var lastSeen = '', lastSeenAt = 0;
  function seen() {
    if (!inHub || window !== window.top) return;
    var m = (location.search || '').match(new RegExp(CFG.accountParam + '=(\\d+)')); if (!m) return;
    var no = m[1], title = '', plat = '';
    var els = all(document, CFG.headerTags);
    for (var i = 0; i < els.length; i++) {
      var t = txt(els[i]); if (!t || t.length > 60) continue;
      if (!title && RX.title.test(t) && ![].some.call(els[i].children, function (c) { return txt(c) === t; })) title = t;
      if (!plat && t.indexOf('#' + no) > -1 && RX.platform.test(t)) plat = (t.match(RX.platform) || [''])[0];
      if (title && plat) break;
    }
    var info = { acctNo: no, title: title, platform: plat || 'TradingView' }, k = JSON.stringify(info), now = Date.now();
    if (k === lastSeen && now - lastSeenAt < 600000) return;
    if (!title && now - lastSeenAt < 20000) return; // header not drawn yet; try again shortly
    lastSeen = k; lastSeenAt = now;
    try { chrome.runtime.sendMessage({ type: 'seen', info: info }); } catch (e) {}
  }
  // 1.0.6 (Al: live updates): re-check right after the page changes its numbers (MutationObserver, works in a background tab too),
  // plus a slower full check. Sends go out at most every ~2.5 s; unchanged numbers are resent every 30 s to stay "live".
  var laterT = null;
  function later(wait) { if (laterT) return; laterT = setTimeout(function () { laterT = null; scan(); }, wait); }
  try { new MutationObserver(function () { later(CFG.quietMs); }).observe(document.documentElement, { subtree: true, childList: true, characterData: true }); } catch (e) {}
  (function loop() { scan(); seen(); setTimeout(loop, CFG.scanMs); })();
  // 1.0.7 (Al): when the terminal tab closes (or leaves The5ers), tell the site so it turns red right away.
  // If the whole browser quits this may not get out; the site then turns red after ~90 s without updates.
  if (inHub && window === window.top) addEventListener('pagehide', function () { try { chrome.runtime.sendMessage({ type: 'closed' }); } catch (e) {} });
})();
