// 1.0.121: a blank/zero balance from the terminal never shows as $0.00; predictive equity = balance + predictive P&L.
//   node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-livebal.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  await page.selectOption('#nav', 'live'); await page.waitForSelector('#extBox details.extguide', { timeout: 20000 });
  await page.click('#lvKeyBtn');
  await page.waitForFunction(() => /[a-f0-9]{40}/.test((document.getElementById('lvKey') || {}).textContent || ''), null, { timeout: 8000 });
  const key = (await page.textContent('#lvKey')).match(/[a-f0-9]{40}/)[0];
  const snd = (b) => page.evaluate(([k, b]) => fetch('/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(b) }).then((r) => r.status), [key, b]);
  const P = (sym, profit) => ({ symbol: sym, side: 'Buy', qty: '0.1', entry: sym === 'USDJPY' ? '160.903' : '208.795', profit, id: sym === 'USDJPY' ? '1' : '2' });
  const live = async () => (await page.evaluate(() => fetch('/api/live').then((r) => r.json()))).live;
  // first ever snapshot already has a blank balance: derived from equity - open P&L
  await snd({ account: '60017', balance: '', equity: '10,028.90', pnl: '', ver: '1.0.7', positions: [P('USDJPY', '-2.53'), P('GBPJPY', '38.10')] });
  let L = await live();
  t.check(Math.abs(L.balance - 9993.33) < 0.01, 'blank balance -> equity minus open P&L: ' + L.balance);
  // good read, then a zero read: the good balance is kept
  await page.waitForTimeout(2200); await snd({ account: '60017', balance: '$9,999.20', equity: '10,020.00', pnl: '20.80', ver: '1.0.7', positions: [P('USDJPY', '-2.53'), P('GBPJPY', '23.33')] });
  await page.waitForTimeout(2200); await snd({ account: '60017', balance: '0', equity: '10,028.90', pnl: '29.70', ver: '1.0.7', positions: [P('USDJPY', '-2.53'), P('GBPJPY', '32.23')] });
  L = await live();
  t.check(L.balance === 9999.2, 'zero read keeps the last good balance: ' + L.balance);
  // GBPJPY disappears while the balance reads 0: closed with its last P&L, not a -$9,999 'balance change'
  await page.waitForTimeout(2200); await snd({ account: '60017', balance: '0', equity: '10,000', pnl: '', ver: '1.0.7', positions: [P('USDJPY', '-2.53')] });
  await page.waitForTimeout(8500); await snd({ account: '60017', balance: '', equity: '10,000', pnl: '', ver: '1.0.7', positions: [P('USDJPY', '-2.53')] });
  const g = (await page.evaluate(() => fetch('/api/trades').then((r) => r.json()))).trades.find((x) => x.broker && x.broker.name === 'The5ers' && x.pair === 'GBPJPY');
  t.check(g && g.result === 'win' && g.pnl === 32.23, 'close with a bad balance read uses the last P&L: ' + JSON.stringify(g && [g.result, g.pnl]));
  await page.click('#appMenu summary'); await page.click('#menuAcc'); await page.waitForSelector('#accPop:not([hidden]) .accpnl', { timeout: 15000 });
  const txt = await page.textContent('#accPop');
  t.check(/Balance \$9,999\.20/.test(txt) && !/Balance \$0\.00/.test(txt), 'card shows Balance $9,999.20');
};
