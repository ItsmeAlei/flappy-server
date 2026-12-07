// "+ Add a live account" adds the real The5ers account the extension saw open (1.0.51).
//   node tools/trading/test/run.js --signed-in --only phone --steps tools/trading/test/steps-liveseen.js
module.exports = async (page, t) => {
  const key = await page.evaluate(() => fetch('/api/live/key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json()).then((j) => j.key));
  t.check(/^[a-f0-9]{40}$/.test(key || ''), 'key made');
  const s = await page.evaluate((k) => fetch('/api/live/seen', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify({ acctNo: '60017', title: '$10K High Stakes 10%', platform: 'TradingView' }) }).then((r) => r.status), key);
  t.check(s === 200, 'extension reports the open account');
  await page.selectOption('#nav', 'live');
  await page.waitForSelector('#lvNew', { timeout: 15000 });
  t.check(/#60017/.test(await page.textContent('#lvNew')), 'button offers the real account: ' + (await page.textContent('#lvNew')));
  await page.click('#lvNew');
  await page.waitForSelector('#lvAccts .lvcard', { timeout: 8000 });
  const tx = await page.textContent('#lvAccts');
  t.check(/The5ers High Stakes · \$10,000/.test(tx) && /TradingView · #60017/.test(tx) && /Added #60017/.test(tx), 'added from the terminal: ' + tx.slice(0, 160));
  await t.shot('liveseen-added');
  await page.click('#lvNew'); await page.waitForSelector('#lvForm', { timeout: 5000 });
  t.check(/Tip: with the live P&L extension on/.test(await page.textContent('#lvForm')), 'nothing new seen: form with the tip');
};
