// 1.0.120: "The5ers terminal not open/closed" shows an Add extension button on a PC when this browser has no working extension.
//   node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-addext.js   (phone: no button)
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  await page.selectOption('#nav', 'live'); await page.waitForSelector('#extBox details.extguide', { timeout: 20000 });
  await page.click('#lvKeyBtn');
  await page.waitForFunction(() => /[a-f0-9]{40}/.test((document.getElementById('lvKey') || {}).textContent || ''), null, { timeout: 8000 });
  const key = (await page.textContent('#lvKey')).match(/[a-f0-9]{40}/)[0];
  const post = (u, b) => page.evaluate(([k, u, b]) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(b) }).then((r) => r.status), [key, u, b]);
  await post('/api/live/snapshot', { account: '60017', balance: '9999.2', equity: '9971.36', pnl: '-27.84', ver: '1.0.7', positions: [{ symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '-23.67', id: '1' }] });
  await post('/api/live/closed', {});
  await page.waitForFunction(() => /terminal (closed|not open)/.test(document.body.textContent), null, { timeout: 15000 });
  const pc = t.device === 'pc';
  if (!pc) { await page.waitForTimeout(1000); t.check(!(await page.$('.lvaddext:visible')), 'phone: no Add extension button'); return; }
  await page.click('#appMenu summary'); await page.click('#menuAcc'); await page.waitForSelector('#accPop:not([hidden]) .lvaddext', { timeout: 15000 });
  t.check(true, 'Active accounts red note has Add extension');
  await t.shot('add-extension');
  await page.click('#accPop .lvaddext');
  await page.waitForFunction(() => { const g = document.querySelector('#extBox details.extguide'); const r = g && g.getBoundingClientRect(); return g && g.open && r.top < innerHeight && r.bottom > 0; }, null, { timeout: 8000 });
  t.check(await page.isHidden('#accPop'), 'pop-up closed, install guide open and in view on Live Trading');
  // a browser where the extension reports itself with a key: no button
  await page.evaluate(() => window.postMessage({ source: 'aleiapps-ext', type: 'status', d: { version: '1.0.7', hasKey: true, keyEnd: 'abcd' } }, '*'));
  await page.waitForTimeout(4000);
  t.check(!(await page.$('.lvaddext:visible')), 'extension present: no button');
};
