// Journal mirrors the live MT5 (The5ers) account (1.0.41): MT5-opened position added, hand-logged trade linked (no duplicate), live P&L, close fills the result.
//   MT5_KEY=<40 chars> MT5_ALLOW=tester@example.com node tools/trading/test/run.js --signed-in --only phone --steps tools/trading/test/steps-t5journal.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  const mk = await page.evaluate(() => fetch('/api/trades', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'live', pair: 'EURUSD', dir: 'short', entry: 1.08277, stop: 1.08901, target: 1.07653, lots: 0.16, setup: 'Trend: 10-week vs 30-week average' }) }).then((r) => r.json()));
  t.check(mk.trade && mk.trade.id, 'hand-logged EURUSD short saved');
  const startEa = (closed) => page.evaluate(([key, closed]) => {
    const ea = window.__ea = { deals: closed ? [{ pos: '5002', price: 199.0, net: -25, time: Math.floor(Date.now() / 1000) }] : [], positions: [
      { ticket: '5001', symbol: 'EURUSD', type: 'sell', volume: 0.16, open: 1.0828, sl: 1.08901, tp: 1.07653, profit: 23.4, time: Math.floor(Date.now() / 1000) - 86400 },
      { ticket: '5002', symbol: 'GBPJPY', type: 'buy', volume: 0.05, open: 199.5, sl: 199.0, tp: 201.0, profit: -7.1, time: Math.floor(Date.now() / 1000) - 3600 }].filter((p) => !closed || p.ticket !== '5002') };
    const tick = async () => {
      const pr = ea.positions.reduce((a, p) => a + p.profit, 0);
      await fetch('/api/mt5/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT5-Key': key }, body: JSON.stringify({ v: 1, ver: 4, account: { login: '26001234', server: 'FivePercentOnline-Real', company: 'The5ers', demo: false, balance: 10000, equity: 10000 + pr, profit: pr }, positions: ea.positions, quotes: {}, deals: ea.deals, results: [] }) });
    };
    ea.timer = setInterval(tick, 700); tick();
  }, [process.env.MT5_KEY, closed]);
  await startEa(false);
  await page.waitForTimeout(2000);
  const tr = await page.evaluate(() => fetch('/api/trades').then((r) => r.json()).then((j) => j.trades.filter((x) => x.mode !== 'sim')));
  const eu = tr.filter((x) => x.pair === 'EURUSD'), gj = tr.find((x) => x.pair === 'GBPJPY');
  t.check(eu.length === 1 && eu[0].broker && eu[0].broker.positionId === '5001', 'hand-logged trade linked to the MT5 position, not duplicated');
  t.check(gj && /Opened in MT5 \(The5ers\)/.test(gj.setup) && gj.live && gj.live.pnl === -7.1, 'position opened in MT5 added with live P&L');
  await page.evaluate(() => { location.hash = '#journal'; });
  await page.evaluate(() => clearInterval(window.__ea.timer)); await page.reload(); await startEa(false); await page.waitForSelector('#jrows tr', { timeout: 15000 });
  await page.waitForFunction(() => /live/.test(document.getElementById('jrows').textContent) && /GBPJPY · MT5/.test(document.getElementById('jrows').textContent), null, { timeout: 20000 });
  t.check(/open P&L \+\$16\.30 \(live from MT5\)/.test(await page.textContent('#jsum')), 'summary shows open P&L: ' + await page.textContent('#jsum'));
  await t.shot('journal-mt5');
  // GBPJPY closes in MT5
  await page.evaluate(() => clearInterval(window.__ea.timer)); await startEa(true);
  await page.waitForTimeout(12500);
  const g2 = await page.evaluate(() => fetch('/api/trades').then((r) => r.json()).then((j) => j.trades.find((x) => x.pair === 'GBPJPY')));
  t.check(g2.result === 'loss' && g2.pnl === -25 && g2.exit === 199, 'close in MT5 fills result, exit and P&L: ' + JSON.stringify({ r: g2.result, p: g2.pnl, e: g2.exit }));
  await page.evaluate(() => clearInterval(window.__ea.timer));
};
