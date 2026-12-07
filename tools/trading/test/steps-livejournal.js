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
};
