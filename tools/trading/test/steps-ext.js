// Live P&L extension (1.0.45): key, snapshot from the extension, shown on Live Trading + Active accounts; zip downloads.
//   node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-ext.js
module.exports = async (page, t) => {
  const zip = await page.evaluate(() => fetch('/ext/aleiapps-the5ers.zip').then((r) => r.status + ' ' + r.headers.get('content-type')));
  t.check(zip === '200 application/zip', 'extension zip downloads: ' + zip);
  const cfg = await page.evaluate(() => fetch('/ext/the5ers-config.json').then((r) => r.json()));
  t.check(cfg && cfg.labels && cfg.headers && cfg.latestExt, 'reading rules served as JSON (1.0.52), latest extension ' + (cfg && cfg.latestExt));
  const bad = await page.evaluate(() => fetch('/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + 'a'.repeat(40) }, body: '{}' }).then((r) => r.status));
  t.check(bad === 401, 'snapshot with an unknown key is refused');
  if (!t.signedIn) return;
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  await page.selectOption('#nav', 'live');
  await page.waitForSelector('#extBox details.extguide', { timeout: 20000 });
  await page.click('#lvKeyBtn');
  await page.waitForFunction(() => /[a-f0-9]{40}/.test((document.getElementById('lvKey') || {}).textContent || ''), null, { timeout: 8000 });
  const key = (await page.textContent('#lvKey')).match(/[a-f0-9]{40}/)[0];
  t.check(true, 'key made and shown once');
  await t.shot('ext-guide');
  const snap = { account: '60017', balance: '9999.20', equity: '10004.04', pnl: '4.84', ver: '1.0.0', positions: [
    { symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '2.11', stop: '159.796', target: '162.056', opened: '12/06/2026, 19:40:42', id: '586031577651153' },
    { symbol: 'GBPJPY', side: 'Buy', qty: '0.1', entry: '208.795', profit: '2.73', stop: '207.505', target: '210.453', opened: '12/06/2026, 19:11:13', id: '586031577638441' }] };
  const st = await page.evaluate(([k, s]) => fetch('/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(s) }).then((r) => r.status), [key, snap]);
  t.check(st === 200, 'extension snapshot accepted');
  await page.waitForFunction(() => /Live from your The5ers terminal/.test(document.getElementById('extBox').textContent), null, { timeout: 15000 });
  const tx = await page.textContent('#extBox');
  t.check(/\$9,999\.20/.test(tx) && /\$10,004\.04/.test(tx) && /USDJPY Buy 0\.1/.test(tx) && /GBPJPY Buy 0\.1/.test(tx), 'Live Trading shows balance, equity and both trades: ' + tx.slice(0, 200));
  await t.shot('ext-live');
  const subOpen = await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; return !document.getElementById('menuNowList').hidden; });
  t.check(!subOpen, 'Trade now sub-list is closed when the menu opens');
  await page.evaluate(() => document.getElementById('menuAcc').click()); // a mouse move across Trade now would open its flyout on top
  await page.waitForFunction(() => /USDJPY Buy 0\.1/.test(document.getElementById('accBody').textContent), null, { timeout: 8000 });
  t.check(/P\/L \$4\.84/.test(await page.textContent('#accBody')), 'Active accounts live box shows P/L and trades');
  await t.shot('ext-accounts');
  await page.click('#accX');
};
