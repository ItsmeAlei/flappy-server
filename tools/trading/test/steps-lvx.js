// 1.0.135 (Al): live account card Remove is a ✕ in the top right (two taps); the terminal's "There are no open positions" row is not a trade.
//   node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-lvx.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  const key = await page.evaluate(() => fetch('/api/live/key', { method: 'POST' }).then((r) => r.json()).then((j) => j.key));
  const snap = { account: '60017', balance: '10013.90', equity: '10013.90', pnl: '0', ver: '1.0.7', positions: [{ symbol: 'There are no open positions', side: 'Buy', qty: '', entry: '', profit: '' }] };
  await page.evaluate(([k, s]) => fetch('/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(s) }), [key, snap]);
  const L = (await page.evaluate(() => fetch('/api/live').then((r) => r.json()))).live;
  t.check(L && L.positions.length === 0, 'server drops the "There are no open positions" row: ' + JSON.stringify(L && L.positions));
  await page.selectOption('#nav', 'live');
  await page.waitForSelector('#lvAccts .lvcard .lvx', { timeout: 15000 });
  const tx = await page.textContent('#lvAccts .lvcard');
  t.check(/0 open trades/.test(tx) && !/Therearen/i.test(tx), 'card shows 0 open trades, no fake row');
  t.check(!/\bRemove\b/.test(await page.textContent('#lvAccts .lvcard .accbtn')), 'no Remove button any more');
  const box = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const c = await box('#lvAccts .lvcard'), x = await box('#lvAccts .lvcard .lvx');
  t.check(x.x + x.w > c.x + c.w - 16 && x.y < c.y + 16, '✕ sits in the top right of the card');
  t.check(await page.evaluate(() => { const b = document.querySelector('#lvAccts .lvcard b'), r = document.createRange(); r.selectNodeContents(b); const x = document.querySelector('#lvAccts .lvcard .lvx').getBoundingClientRect(); return [...r.getClientRects()].every((q) => q.right <= x.left + 1 || q.top >= x.bottom || q.bottom <= x.top); }), 'title text does not run under the ✕');
  await t.shot('lvx');
  await page.click('#lvAccts .lvcard .lvx');
  t.check(/Tap again/.test(await page.textContent('#lvAccts .lvcard .lvx')) && !!(await page.$('#lvAccts .lvcard')), 'first tap only asks to confirm');
  await t.shot('lvx-sure');
  await page.click('#lvAccts .lvcard .lvx');
  await page.waitForFunction(() => !document.querySelector('#lvAccts .lvcard'), null, { timeout: 10000 });
  const A = (await page.evaluate(() => fetch('/api/live').then((r) => r.json()))).accts;
  t.check(A.length === 0, 'second tap removes the account');
};
