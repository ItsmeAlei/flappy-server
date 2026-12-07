// 1.0.83: Missed trades "Show" has a Still open option that lists only open missed trades.
module.exports = async (page, t) => {
  await page.evaluate(() => { location.hash = '#missed'; });
  await page.selectOption('#nav', 'missed').catch(() => {});
  await page.waitForSelector('.mcard, #mOut .sub', { timeout: 60000 });
  t.check(await page.$$eval('#mLoss option', (o) => o.some((x) => x.value === 'open' && /Still open/.test(x.textContent))), 'Show has a Still open option');
  await page.selectOption('#mLoss', 'open'); await page.waitForTimeout(500);
  const cls = await page.$$eval('#mOut .mlist .mcard:not(.skip)', (c) => c.map((x) => x.className));
  const msg = await page.textContent('#mOut');
  t.check(cls.every((c) => /\bopen\b/.test(c)) && (cls.length > 0 || /Nothing is still open/.test(msg)), 'only open trades (or the empty message): ' + cls.length);
  await t.shot('missed-open');
  await page.selectOption('#mLoss', 'all'); await page.waitForTimeout(300);
  await page.click('.mcard:not(.skip)'); await page.waitForSelector('#tchartSub .sl', { timeout: 20000 });
  const lines = await page.$$eval('#tchartSub .sl', (e) => e.map((x) => [x.textContent, x.className]));
  t.check(lines.length === 2 && /^Missed (win|loss|trade)/.test(lines[0][0]) && /\(\d+%\)$/.test(lines[1][0]) && (/win/.test(lines[0][0]) ? /up/.test(lines[0][1]) : true), 'subtitle has one line per part, win coloured: ' + JSON.stringify(lines));
  await t.shot('tchart-sub');
};
