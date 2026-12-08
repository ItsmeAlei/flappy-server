// 1.0.117: Menu > Trade prospects > Track record: past weeks backfilled, overall win rate and total P&L, tap a week to drill in.
// node tools/trading/test/run.js --steps tools/trading/test/steps-track.js
module.exports = async (page, t) => {
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  await page.click('#towBody .ptabs button[data-w="track"]');
  await page.waitForSelector('#towBody .trow', { timeout: 30000 });
  const n = await page.$$eval('#towBody .trow', (e) => e.length);
  t.check(n >= 4, 'several past weeks: ' + n);
  const wr = await page.textContent('#towBody .pwr');
  t.check(/Win rate (\d+%|–) \(\d+W \d+L\)/.test(wr), 'overall win rate: ' + wr.replace(/\s+/g, ' '));
  const sm = (await page.textContent('#towBody .tsum')).replace(/\s+/g, ' ');
  t.check(/All prospects[+-]\$[\d,.]+[+-]\d+\.\d% · \d+ trades/.test(sm) && /Top idea each week[+-]\$[\d,.]+/.test(sm), 'totals: ' + sm.slice(0, 200));
  // total equals the sum of weeks
  const ok = await page.evaluate(() => { const v = (s) => Number(s.replace(/[^\d.-]/g, '')) * (/^-/.test(s.trim()) ? 1 : 1);
    const weeks = [...document.querySelectorAll('#towBody .trow .tt b')].map((b) => (b.textContent.trim()[0] === '-' ? -1 : 1) * Number(b.textContent.replace(/[^\d.]/g, '')));
    const tot = document.querySelector('#towBody .tsum b'), tv = (tot.textContent.trim()[0] === '-' ? -1 : 1) * Number(tot.textContent.replace(/[^\d.]/g, ''));
    return Math.abs(weeks.reduce((a, b) => a + b, 0) - tv) < 0.05 * weeks.length + 0.01; });
  t.check(ok, 'total = sum of the weeks');
  t.check(await page.$$eval('#towBody .trow', (e) => e.every((x) => /Top: (W|L|open) [A-Z0-9]+ (Buy|Sell)/.test(x.textContent))), 'each week shows its top idea');
  await t.shot('track-record');
  // filter keeps the tab
  const sel = await page.$('#towBody .pflt');
  if (sel) { await page.selectOption('#towBody .pflt', 'major'); await page.waitForSelector('#towBody .trow'); t.check(await page.getAttribute('#towBody .ptabs button[data-w="track"]', 'aria-pressed') === 'true', 'filter stays on Track record'); await page.selectOption('#towBody .pflt', 'all'); await page.waitForSelector('#towBody .trow'); }
  // drill into a week
  const wk = await page.getAttribute('#towBody .trow:nth-child(3)', 'data-wk');
  await page.click('#towBody .trow:nth-child(3)'); await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  t.check(/picked at the start of that week/.test(await page.textContent('#towBody .advice-week')), 'week view: ' + wk);
  t.check(await page.$$eval('#towBody .prow .wl', (e) => e.length > 0), 'week rows have badges');
  await page.click('#towBody .ptrk'); await page.waitForSelector('#towBody .trow');
  t.check(true, 'back to the track record');
  await page.click('#towBody .ptabs button[data-w="this"]'); await page.waitForSelector('#towBody .prow');
  t.check(/this week/.test(await page.textContent('#towBody .advice-week')), 'This week tab still works');
};
