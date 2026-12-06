// "Why it failed/worked" news explainer (1.0.14): (?) next to High-impact news, summary + numbers + price move, time zone shown.
// node tools/trading/test/run.js --steps tools/trading/test/steps-news.js
module.exports = async (page, t) => {
  // prime the server's saved Forex Factory weeks (the mock feed has events for the last 6 weeks)
  await page.evaluate(() => { const d = new Date().toISOString().slice(0, 10); return fetch('/api/news?from=' + d + '&to=' + d + '&ccy=USD').then((r) => r.json()); });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.selectOption('#nav', 'missed');
  await page.waitForSelector('#missed .mcard', { timeout: 30000 });
  const n = Math.min((await page.$$('#missed .mcard')).length, 12);
  let found = false;
  for (let i = 0; i < n && !found; i++) {
    const card = page.locator('#missed .mcard').nth(i);
    await card.scrollIntoViewIfNeeded(); await card.click();
    const why = await page.waitForSelector('#tchartWhy', { timeout: 15000 }).catch(() => null);
    if (why) {
      await page.waitForTimeout(1500); await why.click();
      await page.waitForSelector('#twhyPop:not([hidden])');
      await page.waitForFunction(() => !/Still checking/.test(document.getElementById('twhyBody').textContent), null, { timeout: 15000 }).catch(() => {});
      if (await page.$('#nwQ')) { found = true; break; }
      await page.click('#twhyX');
    }
    await page.evaluate(() => { const c = document.getElementById('tchart'); if (c && !c.hidden) c.hidden = true; });
    await page.waitForTimeout(300);
  }
  t.check(found, 'a Why popup has the (?) next to High-impact news');
  if (!found) return;
  const before = await page.textContent('#twhyBody');
  t.check(/\d:\d\d (AM|PM) (GMT|UTC|[A-Z]{2,5}\b)/.test(before), 'news times show a time zone: ' + (before.match(/\d+:\d\d (AM|PM) \S+/) || [''])[0]);
  t.check(await page.isHidden('#nwX'), 'explainer starts closed');
  await page.click('#nwQ');
  t.check(await page.isVisible('#nwX'), '(?) opens the explainer');
  const x = await page.textContent('#nwX');
  t.check(/What it is:/.test(x) && /Usual effect:/.test(x) && /The numbers:/.test(x) && /What the price did:/.test(x), 'explainer has all four parts');
  t.check(/not in our free news feed|Came in at|No forecast/.test(x), 'numbers are honest about missing actual results');
  t.log(x.slice(0, 1400).replace(/\s+/g, ' '));
  await page.locator('#nwQ').scrollIntoViewIfNeeded();
  await t.shot('news-explainer');
  await page.click('#nwQ');
  t.check(await page.isHidden('#nwX'), '(?) closes it again');
};
