// 1.0.124 (Al): Trade prospects / Track record account size picker lists the usual sizes, even on MT5 demo (one size).
// node tools/trading/test/run.js --steps tools/trading/test/steps-psizes.js
module.exports = async (page, t) => {
  await page.selectOption('#firm', 'mt5'); await page.dispatchEvent('#firm', 'change');
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .psz', { timeout: 20000 });
  const opts = await page.$$eval('#towBody .psz option', (e) => e.map((o) => Number(o.value)));
  t.check(opts.length >= 8 && opts.includes(10000) && opts.includes(100000) && opts.includes(250000), 'sizes on MT5 demo: ' + opts.join(','));
  t.check(opts.every((v, i) => !i || v > opts[i - 1]), 'sorted, no repeats');
  await page.selectOption('#towBody .psz', '50000'); await page.waitForSelector('#towBody .prow, #towBody .sub', { timeout: 20000 });
  t.check(await page.$eval('#towBody .psz', (s) => s.value) === '50000', 'picked $50,000 stays selected');
  await page.click('#towBody .ptabs button[data-w="track"]');
  await page.waitForSelector('#towBody .trow', { timeout: 30000 });
  const o2 = await page.$$eval('#towBody .psz option', (e) => e.length);
  t.check(o2 === opts.length && await page.$eval('#towBody .psz', (s) => s.value) === '50000', 'Track record has the same sizes and keeps $50,000');
  await t.shot('psizes');
};
