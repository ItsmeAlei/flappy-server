// Live Trading chart = TradingView Advanced Chart widget (1.0.45): follows pair/timeframe and theme; futures only with a Lucid account.
module.exports = async (page, t) => {
  await page.context().route('https://s3.tradingview.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.__tvw=(window.__tvw||0)+1;' }));
  await page.selectOption('#nav', 'live'); await page.waitForTimeout(1000);
  if (!t.signedIn) { t.check(await page.isHidden('#lvChart'), 'signed out: no chart'); return; }
  const add = (accts) => page.evaluate((a) => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: a }) }), accts);
  await add([{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }]);
  await page.selectOption('#nav', 'journal'); await page.selectOption('#nav', 'live');
  await page.waitForSelector('#lvChart', { state: 'visible', timeout: 15000 });
  const cfg = () => page.evaluate(() => { const s = document.querySelector('#t5Chart script'); return s ? JSON.parse(s.text) : null; });
  await page.selectOption('#t5Pair', 'GBPJPY');
  let c = await cfg();
  t.check(c && c.symbol === 'FX:GBPJPY' && c.autosize && /^(dark|light)$/.test(c.theme), 'widget shows FX:GBPJPY: ' + JSON.stringify(c).slice(0, 120));
  await page.click('#t5Tf button[data-tf="4h"]'); c = await cfg();
  t.check(c.interval === '240', 'timeframe 4h -> interval 240');
  t.check(!(await page.$('#t5Pair option[value="ES"]')), 'no futures without a Lucid account');
  await t.shot('tv-chart');
  await add([{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }, { firm: 'lucid', program: 'lp', size: 50000, platform: 'tradovate', acctNo: 'L1' }]);
  await page.waitForFunction(() => !!document.querySelector('#t5Pair option[value="ES"]'), null, { timeout: 25000 }).catch(async () => { throw new Error('no ES: ' + await page.evaluate(() => [document.querySelectorAll('#t5Pair option').length, document.querySelectorAll('#lvAccts .lvcard').length].join(','))); });
  await page.selectOption('#t5Pair', 'ES'); c = await cfg();
  t.check(c.symbol === 'CME_MINI:ES1!', 'with a Lucid account, futures are in the list: ES -> CME_MINI:ES1!');
};
