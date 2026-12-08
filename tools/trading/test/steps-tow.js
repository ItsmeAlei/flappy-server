// Trade of the week in the header Menu (1.0.13): live forex, Take me there closes it, futures firm; since 1.0.57 the simulator does not change it.
// node tools/trading/test/run.js --steps tools/trading/test/steps-tow.js
module.exports = async (page, t) => {
  async function openTow() {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('#appMenu summary');
    await page.click('#menuTow');
    await page.waitForSelector('#towPop:not([hidden]) #towBody .tmbtn', { timeout: 20000 });
    await page.waitForTimeout(600);
    return page.textContent('#towBody');
  }
  let txt = await openTow();
  const h = await page.textContent('#towH');
  t.check(/Trade of the week · [A-Z][a-z]{2} \d+ to ([A-Z][a-z]{2} )?\d+, 20\d\d/.test(h), 'title has the date range: ' + h);
  t.check(/(Long|Short)/.test(txt) && /Entry/.test(txt) && /Stop/.test(txt) && /Target/.test(txt), 'shows pair, direction, entry, stop, target');
  t.check(/Risking \$/.test(txt) && /Weekly timeframe/.test(txt) && /53%/.test(txt), 'shows 1% size, timeframe and the honest note');
  t.check(/What happens/i.test(txt) || !!(await page.$('#towBody .logrow button')), 'has What happens button');
  t.log((await page.textContent('#towBody h3')).trim() + ' | ' + txt.match(/right \d+%/));
  await t.shot('tow-live');
  await page.screenshot({ path: '/tmp/trading-shots/' + t.device + '-tow-live-full.png', fullPage: false });
  await page.click('#towX');
  // futures firm
  await page.evaluate(() => window.scrollTo(0, 0));
  if (await page.$('#firm option[value="lucid"]')) {
    await page.selectOption('#firm', 'lucid'); await page.waitForTimeout(500);
    txt = await openTow();
    t.check(/Futures/.test(txt) && /(ES|NQ|CL|GC|MES|MNQ|MCL|MGC) (Long|Short)/.test(await page.textContent('#towBody h3')), 'futures firm shows a futures trade: ' + (await page.textContent('#towBody h3')).trim());
    await t.shot('tow-futures');
    await page.click('#towX');
    await page.selectOption('#firm', '5ers'); await page.waitForTimeout(500);
  }
  txt = await openTow();
  await page.click('#towBody .tmbtn');
  await page.waitForTimeout(1200);
  t.check(await page.isHidden('#towPop'), 'Take me there closes the popup');
  // trade of last week
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#appMenu summary'); await page.click('#menuTol');
  await page.waitForSelector('#towPop:not([hidden]) .tolh', { timeout: 20000 });
  const lh = await page.textContent('#towH'), lb = await page.textContent('#towBody');
  t.check(/Trade of last week · [A-Z][a-z]{2} \d+ to/.test(lh), 'last week title with dates: ' + lh);
  t.check(/(W|L|open)$/.test((await page.textContent('#towBody .tolh')).trim()), 'heading ends with W or L: ' + (await page.textContent('#towBody .tolh')).trim());
  t.check(/Entry · \w{3}, \w{3} \d+ close/.test(lb) && /\$[\d,.]+/.test(lb) && /Result: [+-]\d|So far: [+-]?-?\d/.test(lb), 'entry/exit dates and $ / % result');
  await t.shot('tol');
  await page.click('#towBody button:has-text("Open chart")');
  await page.waitForSelector('#tchart:not([hidden])', { timeout: 10000 });
  t.check(await page.isHidden('#towPop'), 'Open chart opens the trade chart');
  await page.evaluate(() => { document.getElementById('tchart').hidden = true; });
  // simulator: as of the replay date
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  const per = await page.$$eval('#simPeriod option', (o) => o.map((x) => x.value));
  await page.selectOption('#simPeriod', per.includes('1y') ? '1y' : per[per.length - 1]);
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(800);
  await page.click('#simSell');
  txt = await openTow();
  t.check(!/As of the simulator date/.test(txt), 'simulator running: still the real week, no simulator date (1.0.57)');
  t.check((await page.textContent('#towH')) === h, 'simulator running: same week heading as live: ' + (await page.textContent('#towH')));
  await t.shot('tow-sim');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#appMenu summary'); await page.click('#menuTol');
  await page.waitForSelector('#towPop:not([hidden]) .tolh', { timeout: 20000 });
  t.check((await page.textContent('#towH')) === lh, 'simulator running: last week is the real last week: ' + (await page.textContent('#towH')));
  await page.keyboard.press('Escape');
  t.check(await page.isHidden('#towPop'), 'Escape closes');
};
