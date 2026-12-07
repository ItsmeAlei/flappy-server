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
  function summary(label) {
    var els = all(document, 'div,span,td,th,dt,dd,p,label,b,strong');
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
      var pt = txt(el.parentElement), m = pt.match(new RegExp('^' + label.replace(/[/]/g, '\\/') + '\\s*([+\\-\\u2212]?[\\d,]*\\.?\\d+)$', 'i'));
      if (m) return num(m[1]);
    }
    return null;
  }
  function norm(s) { return String(s).toLowerCase().replace(/[^a-z&/ ]/g, '').replace(/\s+/g, ' ').trim(); }
  function headerIndex(cells) {
    var m = {};
    cells.forEach(function (c, i) {
      var n = norm(c); if (!n) return;
      [['symbol', /^(symbol|instrument)/], ['side', /^side/], ['qty', /^(qty|quantity|amount|volume|size)/], ['entry', /^(avg fill price|avg price|average price|entry|open price|price)/],
       ['profit', /^(profit|unrealized|p&l|pl|pnl)/], ['stop', /^(stop loss|sl)/], ['target', /^(take profit|tp)/], ['opened', /^(date|time|open time)/], ['id', /^(position id|id)/]]
        .forEach(function (k) { if (m[k[0]] == null && k[1].test(n)) m[k[0]] = i; });
    });
    return m;
  }
  function rowsToPositions(head, rows) {
    var h = headerIndex(head);
    if (h.symbol == null || h.side == null || h.entry == null) return null;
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
    var grids = all(document, '[role=grid],[role=table],[role=treegrid]');
    for (var k = 0; k < grids.length; k++) {
      var rows = [].slice.call(grids[k].querySelectorAll('[role=row]')); if (rows.length < 1) continue;
      var cells = function (r) { var c = r.querySelectorAll('[role=columnheader],[role=gridcell],[role=cell]'); return [].map.call(c.length ? c : r.children, txt); };
      var ps2 = rowsToPositions(cells(rows[0]), rows.slice(1).map(cells));
      if (ps2) return ps2;
    }
    return null;
  }
  function account() {
    var m = (location.search || '').match(/tsAccountId=(\d+)/);
    if (m) return m[1];
    try { m = String(window.top.location.search).match(/tsAccountId=(\d+)/); if (m) return m[1]; } catch (e) {}
    m = String(document.referrer || '').match(/tsAccountId=(\d+)/);
    return m ? m[1] : '';
  }
  function diag(d) {
    var k = JSON.stringify(d); if (k === lastDiag) return; lastDiag = k;
    try { chrome.runtime.sendMessage({ type: 'diag', diag: d }); } catch (e) {}
  }
  function scan() {
    var bal = summary('Balance'), eq = summary('Equity'), pl = summary('P/L'); if (pl == null) pl = summary('P&L');
    var ps = positions();
    var top = window === window.top;
    if (bal == null && eq == null && !ps) { if (top) diag({ frame: location.host, found: false, frames: window.frames.length }); return; } // nothing of the Account Manager here
    diag({ frame: location.host, found: true, balance: bal != null, equity: eq != null, table: !!ps });
    var snap = { account: account(), balance: bal, equity: eq, pnl: pl, positions: ps || [], ver: chrome.runtime.getManifest().version };
    var key = JSON.stringify(snap), now = Date.now();
    if (key === last && now - lastSent < 30000) return;
    if (now - lastSent < 3000) return;
    last = key; lastSent = now;
    try { chrome.runtime.sendMessage({ type: 'snapshot', snap: snap }); } catch (e) {}
  }
  // 1.0.2: which account is open (top page only): account # from the address, the program title and platform from the page header,
  // e.g. "$10K High Stakes 10%" and "#60017 • TradingView • Forex". Lets "+ Add a live account" on the site add the real account.
  var lastSeen = '', lastSeenAt = 0;
  function seen() {
    if (!inHub || window !== window.top) return;
    var m = (location.search || '').match(/tsAccountId=(\d+)/); if (!m) return;
    var no = m[1], title = '', plat = '';
    var els = all(document, 'div,span,h1,h2,h3,h4,p,b,strong');
    for (var i = 0; i < els.length; i++) {
      var t = txt(els[i]); if (!t || t.length > 60) continue;
      if (!title && /^\$\s?[\d.]+\s?K\b.{2,40}$/i.test(t) && ![].some.call(els[i].children, function (c) { return txt(c) === t; })) title = t;
      if (!plat && t.indexOf('#' + no) > -1 && /tradingview|ctrader|mt5|metatrader/i.test(t)) plat = (t.match(/tradingview|ctrader|mt5|metatrader/i) || [''])[0];
      if (title && plat) break;
    }
    var info = { acctNo: no, title: title, platform: plat || 'TradingView' }, k = JSON.stringify(info), now = Date.now();
    if (k === lastSeen && now - lastSeenAt < 600000) return;
    if (!title && now - lastSeenAt < 20000) return; // header not drawn yet; try again shortly
    lastSeen = k; lastSeenAt = now;
    try { chrome.runtime.sendMessage({ type: 'seen', info: info }); } catch (e) {}
  }
  setInterval(function () { scan(); seen(); }, 5000); setTimeout(function () { scan(); seen(); }, 2500);
})();
