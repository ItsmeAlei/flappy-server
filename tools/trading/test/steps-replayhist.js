// 1.0.94: the trade chart replay shows the earlier history before the entry (not an empty chart), only the trade candles reveal step by step.
module.exports = async (page, t) => {
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  await page.click('#towBody .prow .ph'); await page.waitForSelector('#tchartEl canvas', { timeout: 30000 });
  await page.waitForSelector('#tchartPlay:not([hidden])', { timeout: 10000 });
  const st = await page.evaluate(() => { const X = window.__tchart(); return { s0: X.s0, n: X.cs.length }; });
  t.check(st.s0 > 30, 'more history is loaded before the entry: ' + st.s0 + ' candles (of ' + st.n + ')');
  await page.locator('#tchartPlay').scrollIntoViewIfNeeded(); await page.click('#tchartPlay');
  const r = await page.evaluate(() => { const X = window.__tchart(), vr = X.ch.timeScale().getVisibleLogicalRange(); return { from: vr.from, s0: X.s0 }; });
  t.check(r.from <= r.s0 - 40, 'replay view starts well before the entry: from ' + Math.round(r.from) + ', entry at ' + r.s0);
  await t.shot('replay-history');
  // 1.0.95: the chart label shows a local time on its own line under the date
  const tag = await page.$$eval('#tchartEl .ctag span', (e) => e.map((x) => [x.firstChild.textContent, x.querySelector('i') && x.querySelector('i').textContent]));
  t.check(tag.length === 1 && /\d{4}$/.test(tag[0][0]) && /^\d{1,2}:\d\d [AP]M [A-Z]{2,5}/.test(tag[0][1] || ''), 'chart label: date, then local time on its own line: ' + JSON.stringify(tag));
};
