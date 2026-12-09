// 1.0.121: predictive P&L on the live account card adds swap/fees back (the terminal's P/L has them, its Profit column doesn't),
// equity = balance + predictive P/L, and a balance the extension couldn't read is equity - P/L instead of $0.00.
//   node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-predpnl.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  await page.selectOption('#nav', 'live'); await page.waitForSelector('#extBox details.extguide', { timeout: 20000 });
  await page.click('#lvKeyBtn');
  await page.waitForFunction(() => /[a-f0-9]{40}/.test((document.getElementById('lvKey') || {}).textContent || ''), null, { timeout: 8000 });
  const key = (await page.textContent('#lvKey')).match(/[a-f0-9]{40}/)[0];
  const post = (u, b) => page.evaluate(([k, u, b]) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(b) }).then((r) => r.status), [key, u, b]);
  // the screenshot's terminal, with the Balance value missing from the page
  await post('/api/live/snapshot', { account: '60017', balance: '', equity: '10,086.75', pnl: '+87.55', ver: '1.0.7', positions: [
    { symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '+19.72', id: '1' }, { symbol: 'GBPJPY', side: 'Buy', qty: '0.1', entry: '208.795', profit: '+73.44', id: '2' }] });
  const L = (await page.evaluate(() => fetch('/api/live').then((r) => r.json()))).live;
  t.check(L.balance === 9999.2 && L.swap === -5.61, 'server: missing balance = equity - P/L (' + L.balance + '), swap = P/L - profits (' + L.swap + ')');
  // 3 h silent -> predictive; feed prices equal the terminal's entry + the move behind its Profit column
  await page.route('**/api/live', async (route) => { const r = await route.fetch(); const j = await r.json(); if (j.live) { j.live.ago = 3 * 3600 * 1000; j.live.stale = true; } await route.fulfill({ response: r, json: j }); });
  await page.route('**/api/fx?pair=*', (route) => { const p = new URL(route.request().url()).searchParams.get('pair'); route.fulfill({ json: { pair: p, price: { USDJPY: 161.221, GBPJPY: 209.98 }[p] || 1, priceAt: Date.now(), source: 'twelvedata' } }); });
  await page.click('#appMenu summary'); await page.click('#menuAcc');
  await page.waitForFunction(() => /predictive/.test(document.getElementById('accBody').textContent) && /swap\/fees/.test(document.getElementById('accBody').textContent), null, { timeout: 20000 });
  const tx = await page.textContent('#accBody');
  const money = (re) => { const m = re.exec(tx); return m ? Number(m[1].replace(/,/g, '')) * (/-\$/.test(m[0]) ? -1 : 1) : NaN; };
  const per = [...tx.matchAll(/JPY Buy 0\.1 @ [\d.]+ · now ([+-]?)\$([\d,.]+)/g)].map((m) => Number(m[2].replace(/,/g, '')) * (m[1] === '-' ? -1 : 1));
  const pl = money(/P\/L -?\$([\d,.]+) predictive/), bal = money(/Balance -?\$([\d,.]+)/), eq = money(/equity -?\$([\d,.]+)/);
  const want = Math.round((per[0] + per[1] - 5.61) * 100) / 100;
  t.check(per.length === 2 && Math.abs(pl - want) < 0.011, 'predictive P/L = positions ' + per.join(' + ') + ' + swap -5.61 = ' + pl);
  t.check(bal === 9999.2 && Math.abs(eq - (bal + pl)) < 0.011, 'balance $' + bal + ' (not $0.00), equity follows: $' + eq);
  await t.shot('pred-pnl-swap');
  // a later snapshot where the page reader got 0 for balance, P/L and profits (what the live card showed on Dec 9): last good balance and swap fill in
  await page.click('#accX');
  await page.waitForTimeout(2200);
  await post('/api/live/snapshot', { account: '60017', balance: '0.00', equity: '10,028.90', pnl: '0', ver: '1.0.7', positions: [
    { symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '0', id: '1' }, { symbol: 'GBPJPY', side: 'Buy', qty: '0.1', entry: '208.795', profit: '0', id: '2' }] });
  const L2 = (await page.evaluate(() => fetch('/api/live').then((r) => r.json()))).live;
  t.check(L2.balance === 9999.2 && L2.swap === -5.61 && L2.pnl == null, 'bad snapshot: balance/swap from the last good one (' + L2.balance + ', ' + L2.swap + '), P/L unknown');
  await page.click('#appMenu summary'); await page.click('#menuAcc');
  await page.waitForFunction(() => /predictive/.test(document.getElementById('accBody').textContent) && /swap\/fees -\$5\.61/.test(document.getElementById('accBody').textContent), null, { timeout: 20000 });
  const tx2 = await page.textContent('#accBody');
  t.check(/Balance \$9,999\.20/.test(tx2) && !/\$0\.00/.test(tx2) && !/10,028\.90/.test(tx2), 'card: balance $9,999.20, no $0.00 and no stale equity as balance: ' + (/Balance[^·]+· equity[^·]+· P\/L [^·]+/.exec(tx2) || [''])[0]);
  await page.click('#accX');
  // what 1.0.121 stored on the live server: balance = old equity, P/L and profits 0
  await page.waitForTimeout(2200);
  await post('/api/live/snapshot', { account: '60017', balance: '10028.90', equity: '10,028.90', pnl: '0', ver: '1.0.7', positions: [
    { symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '0', id: '1' }, { symbol: 'GBPJPY', side: 'Buy', qty: '0.1', entry: '208.795', profit: '0', id: '2' }] });
  const L3 = (await page.evaluate(() => fetch('/api/live').then((r) => r.json()))).live;
  t.check(L3.balance === 9999.2 && L3.swap === -5.61, 'balance = old equity with P/L 0: treated as unread, last good balance/swap used (' + L3.balance + ', ' + L3.swap + ')');
  // 1.0.123: the extension in this browser sees the terminal -> no predictive P&L
  await page.click('#appMenu summary'); await page.click('#menuAcc');
  await page.waitForFunction(() => /predictive/.test(document.getElementById('accBody').textContent), null, { timeout: 20000 });
  await page.evaluate(() => { const ping = () => window.postMessage({ source: 'aleiapps-ext', type: 'status', d: { ver: '1.0.7', hasKey: true, keyEnd: 'abcd', seen: 'Terminal found', seenAt: Date.now(), status: 'Sent 2 position(s), balance 9999.20', statusAt: Date.now(), now: Date.now() } }, '*'); ping(); window.__extPing = setInterval(ping, 2000); });
  await page.waitForFunction(() => !/predictive/i.test(document.getElementById('accBody').textContent) && /extension sees the The5ers terminal/.test(document.getElementById('accBody').textContent), null, { timeout: 15000 });
  t.check(true, 'extension live: predictive off: ' + (/Your extension[^.]+\.[^.]*\./.exec(await page.textContent('#accBody')) || [''])[0]);
  await t.shot('pred-off-ext-live');
  await page.evaluate(() => clearInterval(window.__extPing));
  // 1.0.125: the extension says its key is no longer valid -> Make a new key in the red note, the key goes to the extension
  await page.evaluate(() => { window.__gotKey = null; window.addEventListener('message', (e) => { if (e.data && e.data.source === 'aleiapps-page' && e.data.type === 'key') window.__gotKey = e.data.key; });
    const ping = () => window.postMessage({ source: 'aleiapps-ext', type: 'status', d: { ver: '1.0.7', hasKey: true, keyEnd: 'abcd', seen: 'Terminal found', seenAt: Date.now(), status: 'That extension key is not valid any more. Make a new one on the site.', statusAt: Date.now(), now: Date.now() } }, '*'); ping(); window.__extPing = setInterval(ping, 2000); });
  await page.waitForSelector('#accBody [data-newkey]', { timeout: 15000 });
  await t.shot('key-bad');
  await page.click('#accBody [data-newkey]');
  await page.waitForFunction(() => /^[a-f0-9]{40}$/.test(window.__gotKey || ''), null, { timeout: 8000 });
  t.check(/New key sent/.test(await page.textContent('#accBody')), 'bad key: Make a new key sends a new key to the extension');
  await page.evaluate(() => clearInterval(window.__extPing));
  await page.click('#accX');
  await page.unroute('**/api/live');
  // 1.0.126: terminal gone (no snapshot for 35 s) -> the open card goes back to predictive by itself
  await page.waitForTimeout(2200);
  await post('/api/live/snapshot', { account: '60017', balance: '9999.20', equity: '10,086.75', pnl: '87.55', ver: '1.0.7', positions: [
    { symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '19.72', id: '1' }, { symbol: 'GBPJPY', side: 'Buy', qty: '0.1', entry: '208.795', profit: '73.44', id: '2' }] });
  const t0 = Date.now();
  await page.click('#appMenu summary'); await page.click('#menuAcc');
  await page.waitForFunction(() => /Live from your The5ers terminal/.test(document.getElementById('accBody').textContent), null, { timeout: 10000 });
  await page.waitForFunction(() => /predictive/.test(document.getElementById('accBody').textContent), null, { timeout: 60000 });
  t.check(true, 'silent ' + Math.round((Date.now() - t0) / 1000) + ' s: card switched from live to predictive without a reload');
  await page.click('#accX');
  await page.unroute('**/api/fx?pair=*');
};
