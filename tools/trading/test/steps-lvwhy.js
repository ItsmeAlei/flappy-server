// "Reasoning behind this trade" (1.0.56): a button per open live trade explains it by the site's rules.
//   node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-lvwhy.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  const key = await page.evaluate(() => fetch('/api/live/key', { method: 'POST' }).then((r) => r.json()).then((j) => j.key));
  const snap = { account: '60017', balance: '9999.20', equity: '9995.53', pnl: '-3.67', ver: '1.0.6', positions: [
    { symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '-4.73', stop: '159.796', target: '162.056', opened: '12/06/2026, 19:40:42' },
    { symbol: 'GBPJPY', side: 'Buy', qty: '0.1', entry: '208.795', profit: '1.12', stop: '207.505', target: '210.453', opened: '12/06/2026, 19:11:13' }] };
  await page.evaluate(([k, s]) => fetch('/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(s) }), [key, snap]);
  await page.selectOption('#nav', 'live');
  await page.waitForSelector('#extBox [data-lvwhy]', { timeout: 15000 });
  t.check((await page.$$('#extBox [data-lvwhy]')).length === 2, 'one Reasoning button per open trade');
  await page.click('#extBox [data-lvwhy="0"]');
  await page.waitForFunction(() => /The plan/.test(document.getElementById('towBody').textContent), null, { timeout: 15000 });
  const tx = await page.textContent('#towBody');
  t.check(/110\.7 pips/.test(tx) && /115\.3 pips/.test(tx) && /Reward to risk 1:1\.04/.test(tx), 'plan: stop/target pips and reward to risk: ' + tx.slice(0, 400));
  t.check(/Overlap:/.test(tx) && /GBPJPY Buy/.test(tx) && /short JPY/.test(tx), 'warns both trades are short JPY');
  t.check(/The site's view of USDJPY/.test(tx) && /(agrees|goes against|no setup|isn't available)/.test(tx), 'site view of the pair');
  await t.shot('lvwhy');
  await page.click('#lvWhyAsk');
  await page.waitForFunction(() => /Explain my open trade/.test(document.getElementById('advMsgs').textContent), null, { timeout: 10000 });
  t.check(true, 'Ask the AI advisor sends the trade to the advisor');
};
