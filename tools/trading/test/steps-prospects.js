// Trade prospects (1.0.66): Menu item opens a pop-up with ranked ideas; tapping one selects the pair.
module.exports = async (page, t) => {
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  const n = await page.$$eval('#towBody .prow', (e) => e.length);
  t.check(n >= 3, 'lists several prospects: ' + n);
  t.check(/Trade prospects/.test(await page.textContent('#towH')), 'title');
  await t.shot('prospects');
  const pair = await page.getAttribute('#towBody .prow', 'data-pair');
  await page.click('#towBody .prow');
  t.check(await page.$eval('#towPop', (e) => e.hidden), 'pop-up closes on tap');
  await page.waitForTimeout(500);
  t.check(!!pair, 'tapped ' + pair);
};
