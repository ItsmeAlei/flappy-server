// Aleiapps The5ers live P&L: reads the numbers already shown in the The5ers web terminal's Account Manager
// (balance, equity, P/L and the Positions table) and hands them to background.js, which sends them to trading.aleiapps.com.
// It makes NO requests to The5ers, never reads logins, cookies or storage, and never clicks or types anything.
(function () {
  'use strict';
  var last = '', lastSent = 0;
  function txt(el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function isNum(s) { return /^[+\-−]?[\d,]*\.?\d+$/.test(String(s).replace(/\s|USD|\$/g, '')); }
  function num(s) { return String(s).replace(/−/g, '-').replace(/[^0-9.\-]/g, ''); }
  // summary: a label element whose own text is exactly "Balance" etc., value = nearest numeric text after it
  function summary(label) {
    var all = document.querySelectorAll('div,span,td,th,dt,dd,p');
    for (var i = 0; i < all.length; i++) {
      var el = all[i]; if (el.children.length || txt(el) !== label) continue;
      var cands = [el.nextElementSibling, el.parentElement && el.parentElement.nextElementSibling];
      if (el.parentElement) [].forEach.call(el.parentElement.children, function (c) { if (c !== el) cands.push(c); });
      for (var j = 0; j < cands.length; j++) { var v = txt(cands[j]); if (v && isNum(v)) return num(v); }
    }
    return null;
  }
  function headerIndex(cells) { var m = {}; cells.forEach(function (c, i) { m[c.toLowerCase()] = i; }); return m; }
  function pick(row, h, names) { for (var i = 0; i < names.length; i++) { var k = h[names[i]]; if (k != null && row[k] != null) return row[k]; } return ''; }
  // positions: any table (real <table> or role=row grid) whose header has Symbol, Side and Avg Fill Price
  function positions() {
    var out = null;
    [].forEach.call(document.querySelectorAll('table'), function (t) {
      if (out) return;
      var head = [].map.call(t.querySelectorAll('thead th, thead td'), txt);
      if (!head.length) { var fr = t.querySelector('tr'); head = fr ? [].map.call(fr.children, txt) : []; }
      var h = headerIndex(head);
      if (h.symbol == null || h.side == null || h['avg fill price'] == null) return;
      out = [];
      [].forEach.call(t.querySelectorAll('tbody tr'), function (tr) {
        var r = [].map.call(tr.children, txt); if (!r[h.symbol]) return;
        out.push({ symbol: r[h.symbol], side: pick(r, h, ['side']), qty: num(pick(r, h, ['qty', 'quantity'])), entry: num(pick(r, h, ['avg fill price'])), profit: num(pick(r, h, ['profit', 'unrealized p&l', 'p&l'])),
          stop: num(pick(r, h, ['stop loss'])), target: num(pick(r, h, ['take profit'])), opened: pick(r, h, ['date/time', 'time']), id: num(pick(r, h, ['position id', 'id'])) });
      });
    });
    return out;
  }
  function account() {
    try { var q = new URLSearchParams((window.top.location || location).search); return q.get('tsAccountId') || ''; } catch (e) { return new URLSearchParams(location.search).get('tsAccountId') || ''; }
  }
  function scan() {
    var bal = summary('Balance'), eq = summary('Equity'), pl = summary('P/L'), ps = positions();
    if (bal == null && eq == null && !ps) return; // nothing of the Account Manager in this frame
    var snap = { account: account(), balance: bal, equity: eq, pnl: pl, positions: ps || [], ver: chrome.runtime.getManifest().version };
    var key = JSON.stringify(snap), now = Date.now();
    if (key === last && now - lastSent < 30000) return;
    if (now - lastSent < 3000) return;
    last = key; lastSent = now;
    try { chrome.runtime.sendMessage({ type: 'snapshot', snap: snap }); } catch (e) {}
  }
  setInterval(scan, 5000); setTimeout(scan, 2500);
})();
