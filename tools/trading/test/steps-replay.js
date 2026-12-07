// Trade chart sheet: Replay price action (1.0.27). Opens a Missed trades card and replays it.
// node tools/trading/test/run.js --steps tools/trading/test/steps-replay.js
module.exports = async (page, t) => {
  await page.evaluate(() => { location.hash = '#missed'; });
  await page.waitForTimeout(500);
  await page.selectOption('#nav', 'missed').catch(() => {});
  await page.waitForSelector('.mcard', { timeout: 60000 });
  await page.click('.mcard');
  await page.waitForSelector('#tchart:not([hidden]) #tchartEl canvas', { timeout: 30000 });
  await page.waitForSelector('#tchartPlay:not([hidden])', { timeout: 10000 });
  t.check(true, 'Replay price action button shows on the trade chart');
  await page.locator('#tchartPlay').scrollIntoViewIfNeeded();
  await page.click('#tchartPlay');
  await page.waitForTimeout(700);
  const m1 = await page.textContent('#tchartPlayMsg');
  t.check(/Entry|Day \d+/.test(m1) && /Pause/.test(await page.textContent('#tchartPlay')), 'replay starts at entry: ' + m1);
  await page.click('#tchartPlay'); const p1 = await page.textContent('#tchartPlayMsg'); await page.waitForTimeout(800);
  t.check(p1 === await page.textContent('#tchartPlayMsg') && /Resume/.test(await page.textContent('#tchartPlay')), 'pause holds the candle');
  await t.shot('replay-mid');
  await page.click('#tchartPlay');
  await page.waitForFunction(() => /Replay again/.test(document.getElementById('tchartPlay').textContent), null, { timeout: 20000 });
  t.check(/Target hit|Stopped out|Closed|Day/.test(await page.textContent('#tchartPlayMsg')), 'replay ends: ' + (await page.textContent('#tchartPlayMsg')));
  await t.shot('replay-done');
  t.check(/lasted \d+[dhm]/.test(await page.textContent('#tchartPlayMsg')), 'final line shows how long the trade lasted');
  await page.click('#tchartX');
};
