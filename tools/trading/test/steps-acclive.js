// Active accounts Live section (1.0.42): real broker account with balance, open P&L and positions; labelled LIVE vs SIM.
//   MT5_KEY=<40 chars> MT5_ALLOW=tester@example.com node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-acclive.js
module.exports = async (page, t) => {
  const openAcc = async () => { await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; }); await page.click('#menuAcc'); };
  if (!t.signedIn) { await openAcc(); t.check(/Sign in with Google/.test(await page.textContent('#accBody')) && !/60017/.test(await page.textContent('#accBody')), 'signed out: live section asks to sign in, shows no account'); return; }
  await openAcc();
  await page.waitForFunction(() => /No live accounts yet/.test(document.getElementById('accBody').textContent), null, { timeout: 8000 });
  t.check(true, 'EA offline: live section says not connected: ' + (await page.textContent('#accBody')).slice(0, 120));
  await page.click('#accX');
  await page.evaluate((key) => {
    const ea = window.__ea = { positions: [
      { ticket: '586031577651153', symbol: 'USDJPY', type: 'buy', volume: 0.1, open: 160.903, sl: 159.796, tp: 162.056, profit: -3.48, time: Math.floor(Date.now() / 1000) - 7200 },
      { ticket: '586031577638441', symbol: 'GBPJPY', type: 'buy', volume: 0.1, open: 208.795, sl: 207.505, tp: 210.453, profit: 1.37, time: Math.floor(Date.now() / 1000) - 9000 }] };
    const tick = () => fetch('/api/mt5/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT5-Key': key }, body: JSON.stringify({ v: 1, ver: 4, account: { login: '26001234', server: 'FivePercentOnline-Real', company: 'The5ers', demo: false, balance: 10000, equity: 9997.89, profit: -2.11 }, positions: ea.positions, quotes: {}, deals: [], results: [] }) });
    ea.timer = setInterval(tick, 700); tick();
  }, process.env.MT5_KEY);
  await page.waitForTimeout(1500);
  await openAcc();
  await page.waitForFunction(() => /LIVE MT5 #26001234/.test(document.getElementById('accBody').textContent), null, { timeout: 10000 });
  const tx = await page.textContent('#accBody');
  t.check(/Open P&L -\$2\.11/.test(tx) && /USDJPY Buy 0\.1/.test(tx) && /GBPJPY Buy 0\.1/.test(tx) && /2 open trades/.test(tx), 'live account with both positions and open P&L: ' + tx.slice(0, 260));
  await t.shot('accounts-live');
  await page.click('#accBody [data-live]');
  await page.waitForSelector('#lvAccts', { state: 'visible' });
  t.check(await page.isHidden('#accPop') && (await page.inputValue('#nav')) === 'live', 'Open on the live account goes to the Live Trading page');
  await page.evaluate(() => clearInterval(window.__ea.timer));
};
