// Trade prospects (1.0.66): Menu item opens a pop-up with ranked ideas; tapping one selects the pair.
module.exports = async (page, t) => {
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  const n = await page.$$eval('#towBody .prow', (e) => e.length);
  t.check(n >= 3, 'lists several prospects: ' + n);
  t.check(/Trade prospects/.test(await page.textContent('#towH')), 'title');
  await t.shot('prospects');
  await page.waitForFunction(() => /hold about/.test(document.querySelector('#towBody .pdur').textContent), null, { timeout: 20000 });
  t.check(/take \w{3}, hold about/.test(await page.textContent('#towBody .pdur')), 'this week shows day and hold: ' + (await page.textContent('#towBody .pdur')));
  const r0 = await page.textContent('#towBody .pdur');
  const opts = await page.$$eval('#towBody .psz option', (o) => o.map((x) => x.value));
  t.check(opts.length >= 2, 'account sizes offered: ' + opts.join(','));
  await page.selectOption('#towBody .psz', opts[0]);
  await page.waitForFunction((b) => document.querySelector('#towBody .pdur') && document.querySelector('#towBody .pdur').textContent !== b, r0, { timeout: 20000 });
  t.check((await page.textContent('#towBody .pdur')) !== r0, 'risk follows account size: ' + (await page.textContent('#towBody .pdur')));
  const pair = await page.getAttribute('#towBody .prow', 'data-pair');
  await page.click('#towBody .prow');
  t.check(await page.$eval('#towPop', (e) => e.hidden), 'pop-up closes on tap');
  await page.waitForTimeout(500);
  t.check(!!pair, 'tapped ' + pair);
  // last week tab: rows start with W or L
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow'); await page.click('#towBody .ptabs button[data-w=last]');
  await page.waitForSelector('#towBody .prow .wl', { timeout: 20000 });
  const wl = await page.$$eval('#towBody .prow .wl', (e) => e.map((x) => x.textContent));
  t.check(wl.length >= 3 && wl.some((x) => x === 'W' || x === 'L'), 'last week rows have W/L: ' + wl.slice(0, 6).join(','));
  const lt = await page.textContent('#towBody .prow .pd');
  t.check(/at 1% risk · \w{3} (to \w{3}, |, open )?\d+ day|at 1% risk · \w{3}(, open | to \w{3}, )\d+ day/.test(lt), 'last week shows day and duration: ' + lt);
  t.check(/(Major|Minor) pair/.test(await page.textContent('#towBody .prow .pn')), 'major/minor label');
  await t.shot('prospects-last');
};
