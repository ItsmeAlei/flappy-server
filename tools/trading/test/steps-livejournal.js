// 1.0.76: trades the The5ers extension sees are copied into the Live journal, then closed (no duplicates, P&L from balance change).
//   node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-livejournal.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  await page.selectOption('#nav', 'live'); await page.waitForSelector('#extBox details.extguide', { timeout: 20000 });
  await page.click('#lvKeyBtn');
  await page.waitForFunction(() => /[a-f0-9]{40}/.test((document.getElementById('lvKey') || {}).textContent || ''), null, { timeout: 8000 });
  const key = (await page.textContent('#lvKey')).match(/[a-f0-9]{40}/)[0];
  const snd = (s) => page.evaluate(([k, s]) => fetch('/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(s) }).then((r) => r.status), [key, s]);
  const jr = async () => (await page.evaluate(() => fetch('/api/trades').then((r) => r.json()))).trades.filter((x) => x.broker && x.broker.name === 'The5ers');
  const P = (id, sym, profit) => ({ symbol: sym, side: 'Buy', qty: '0.1', entry: sym === 'USDJPY' ? '160.903' : '208.795', profit, stop: '1', target: '999', opened: '12/06/2026, 19:40:42', id });
  const snap = (bal, eq, pos) => ({ account: '60017', balance: String(bal), equity: String(eq), pnl: '0', ver: '1.0.7', positions: pos });
  await snd(snap(10000, 10005, [P('111', 'USDJPY', '3'), P('222', 'GBPJPY', '2')]));
  await page.waitForTimeout(2300); await snd(snap(10000, 10006, [P('111', 'USDJPY', '4'), P('222', 'GBPJPY', '2')]));
  let j = await jr();
  t.check(j.length === 2 && j.every((x) => x.result === 'open' && x.mode === 'live'), 'two open trades copied once each: ' + j.length);
  await page.waitForTimeout(2300); await snd(snap(10000, 10002, [P('222', 'GBPJPY', '2')]));
  j = await jr(); t.check(j.every((x) => x.result === 'open'), 'one missed snapshot does not close it');
  await page.waitForTimeout(8500); await snd(snap(10004.5, 10006.5, [P('222', 'GBPJPY', '2')]));
  j = await jr(); const c = j.find((x) => x.pair === 'USDJPY');
  t.check(c && c.result === 'win' && c.pnl === 4.5 && j.length === 2, 'gone trade closed as win with balance-change P&L: ' + JSON.stringify(c && [c.result, c.pnl]));
  await page.waitForTimeout(2300); await snd(snap(10004.5, 10004.5, []));
  await page.waitForTimeout(8500); await snd(snap(10003.1, 10003.1, []));
  j = await jr(); const g = j.find((x) => x.pair === 'GBPJPY');
  t.check(g && g.result === 'loss' && g.pnl === -1.4, 'second trade closed as loss: ' + JSON.stringify(g && [g.result, g.pnl]));
  const inbox = await page.evaluate(() => fetch('/api/inbox').then((r) => r.json()));
  t.check(/won|lost/.test(JSON.stringify(inbox)), 'inbox got win/loss messages');
  // 1.0.86: live-account trades are locked (no edit / result change / delete) and show live P&L
  await page.waitForTimeout(2300); await snd(snap(10003.1, 10002.6, [P('444', 'USDJPY', '-0.5')]));
  const lt = (await jr()).find((x) => x.broker.positionId === '444');
  const codes = await page.evaluate((i) => Promise.all([fetch('/api/trades/' + i, { method: 'DELETE' }), fetch('/api/trades/' + i, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"result":"win"}' })]).then((r) => r.map((x) => x.status)), lt.id);
  t.check(codes[0] === 403 && codes[1] === 403, 'server refuses delete and edit of a live-account trade: ' + codes);
  // a hand-logged trade can be moved to Simulation; live-account trades carry the firm label
  const mk = await page.evaluate(() => fetch('/api/trades', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pair: 'GBPUSD', dir: 'long', entry: 1.3, stop: 1.29, target: 1.32, lots: 0.1, setup: 'Momentum: last 4 weeks', mode: 'live' }) }).then((r) => r.json()));
  const hid = mk.trade.id;
  const mv = await page.evaluate((i) => fetch('/api/trades/' + i, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"mode":"sim"}' }).then((r) => r.json()), hid);
  t.check(mv.trade && mv.trade.mode === 'sim' && /^\d{4}-\d\d-\d\d$/.test(mv.trade.week), 'hand-logged trade moved to Simulation: ' + JSON.stringify(mv.trade && [mv.trade.mode, mv.trade.week]));
  const mvb = await page.evaluate((i) => fetch('/api/trades/' + i, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"mode":"sim"}' }).then((r) => r.status), lt.id);
  t.check(mvb === 403, 'live-account trade cannot be moved: ' + mvb);
  t.check(/The5ers/.test(lt.broker.label || '') && /#60017/.test(lt.broker.label || ''), 'trade carries its firm label: ' + lt.broker.label);
  await page.reload(); await page.waitForTimeout(1500);
  await page.selectOption('#nav', 'journal'); await page.waitForTimeout(500);
  // 1.0.87 standing rule: trades that are not synced from a live account (hand-logged, mode live or not) are in Simulation, never Live
  await page.evaluate(() => fetch('/api/trades', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pair: 'EURUSD', dir: 'short', entry: 1.1, stop: 1.11, target: 1.08, lots: 0.1, setup: 'Trend: 10-week vs 30-week average', mode: 'live' }) }));
  await page.reload(); await page.waitForTimeout(1500); await page.selectOption('#nav', 'journal'); await page.waitForTimeout(500);
  const tabRows = async (id) => { await page.evaluate((i) => document.getElementById(i).click(), id); await page.waitForTimeout(300); return page.$$eval('#jrows tr', (rs) => rs.map((r) => r.textContent)); };
  const simRows = await tabRows('tabSim');
  t.check(simRows.some((x) => /EURUSD/.test(x)) && !simRows.some((x) => /USDJPY/.test(x)), 'hand-logged trade is in Simulation, live-account ones are not');
  const liveRows = await tabRows('tabLive');
  t.check(!liveRows.some((x) => /EURUSD|GBPUSD/.test(x)) && liveRows.some((x) => /USDJPY/.test(x)), 'Live tab holds only the synced live-account trades');
  await page.waitForSelector('#jrows tr', { timeout: 10000 });
  const row = await page.$$eval('#jrows tr', (rs) => rs.map((r) => ({ txt: r.textContent, sel: !!r.querySelector('select'), btns: [].map.call(r.querySelectorAll('button'), (b) => b.textContent) })).filter((r) => /USDJPY/.test(r.txt)));
  t.check(row.length > 0 && row.every((r) => !r.sel && r.btns.indexOf('Edit') < 0 && r.btns.indexOf('Delete') < 0 && r.btns.indexOf('Chart') > -1), 'Live tab: no Result dropdown, Edit or Delete on live-account rows, Chart kept: ' + JSON.stringify(row[0] && row[0].btns));
  t.check(!/Opened on/.test(row[0].txt) && /The5ers/.test(row[0].txt), 'setup column says The5ers, not Opened on');
  t.check(await page.$$eval('#jrows .fromfirm img.firmlogo', (e) => e.length > 0 && /^data:image\/png/.test(e[0].src) && e[0].naturalWidth > 0), 'small firm logo (PNG) before the firm name');
  t.check(row.some((r) => /The5ers/.test(r.txt) && /#60017/.test(r.txt)), 'row shows the prop firm: ' + (row[0] && row[0].txt.slice(0, 110)));
  t.check(row.some((r) => /-\$0\.50 live/.test(r.txt)), 'live P&L shown: ' + (row[0] && row[0].txt.slice(0, 90)));
  await t.shot('journal-live-locked');
  // 1.0.92: the journal follows new terminal snapshots by itself (no reload) and keeps showing the last value, with an "as of" note, when stale
  await page.waitForTimeout(2300); await snd(snap(10003.1, 10001.1, [P('444', 'USDJPY', '-2.00')]));
  await page.waitForFunction(() => /-\$2\.00 live/.test(document.getElementById('jrows').textContent), null, { timeout: 12000 });
  t.check(true, 'journal P&L followed the new snapshot without a reload');
  // stale snapshot value (terminal closed): still shown, with "as of"
  await page.route('**/api/trades', async (route) => { const r = await route.fetch(); const j = await r.json(); j.trades.forEach((x) => { if (x.live) x.live.ago = 3600 * 1000; }); await route.fulfill({ response: r, json: j }); });
  await page.waitForFunction(() => /-\$[\d.]+/.test(document.getElementById('jrows').textContent) && /as of /.test(document.getElementById('jrows').textContent), null, { timeout: 12000 });
  t.check(true, 'stale value shown with an as-of note: ' + (await page.$eval('#jrows .asof', (e) => e.parentElement.textContent)));
  const gap = await page.$eval('#jrows .asof', (e) => { const r = document.createRange(); r.selectNodeContents(e.parentElement.firstChild); return Math.round(e.getBoundingClientRect().top - r.getBoundingClientRect().bottom); });
  t.check(gap <= 3, 'as-of note sits snugly under the amount (gap ' + gap + 'px)');
  await page.unroute('**/api/trades');
  // 1.0.97: silent for over 2 h -> predictive P&L from the price feed, labelled; real numbers come back when fresh
  await page.route('**/api/fx?pair=*', (route) => route.fulfill({ json: { price: 150.5, pair: 'USDJPY', source: 'twelvedata' } }));
  await page.route('**/api/trades', async (route) => { const r = await route.fetch(); const j = await r.json(); j.trades.forEach((x) => { if (x.live) x.live.ago = 3 * 3600 * 1000; }); await route.fulfill({ response: r, json: j }); });
  await page.waitForFunction(() => /predictive/.test(document.getElementById('jrows').textContent), null, { timeout: 15000 });
  t.check(true, 'over 2 h silent: journal shows a predictive P&L: ' + (await page.$eval('#jrows', (e) => (/[+-]\$[\d,.]+ predictive/.exec(e.textContent) || [''])[0])));
  await page.unroute('**/api/trades');
  await page.waitForFunction(() => !/predictive/.test(document.getElementById('jrows').textContent), null, { timeout: 12000 });
  t.check(true, 'fresh terminal data switches predictive mode off');
  await page.unroute('**/api/fx?pair=*');
};
