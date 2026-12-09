// Menu > Prop firm strategies (1.0.21): honest tips fitted to the selected program.
// node tools/trading/test/run.js --steps tools/trading/test/steps-strategies.js
module.exports = async (page, t) => {
  const open = async () => { await page.evaluate(() => window.scrollTo(0, 0)); await page.click('#appMenu summary'); await page.click('#menuStrat'); await page.waitForSelector('#towPop:not([hidden]) .strat-warn'); };
  await open();
  const txt = await page.textContent('#towBody');
  t.check(/Prop firm strategies/.test(await page.textContent('#towH')), 'pop-up title');
  t.check(/No strategy here is proven to win/.test(txt) && /Most prop firm accounts fail/.test(txt), 'honest warning first');
  t.check(/Risk 0\.5% per trade \(\$[\d,]+\)/.test(txt), 'risk per trade in dollars for this account (Consistent by default, 1.0.128)');
  t.check(/Max loss: \$[\d,]+ = about \d+ losses in a row/.test(txt), 'max loss fitted to the account');
  t.check(/news rule/.test(txt), 'The5ers news rule mentioned: ' + (txt.match(/news rule[^.]*\./) || [''])[0]);
  t.check(/Forex strategies/.test(txt) && /rollover/.test(txt) && !/micros/.test(txt), 'The5ers: forex set');
  await t.shot('strategies-5ers');
  await page.click('#towX');
  await page.selectOption('#firm', 'lucid'); await page.waitForTimeout(400);
  await open();
  const tl = await page.textContent('#towBody');
  t.check(/Futures strategies/.test(tl) && /trails/.test(tl) && /micros/.test(tl) && /4:45 PM ET/.test(tl) && !/5 PM New York/.test(tl), 'Lucid: futures set (trailing drawdown, micros, flat by 4:45)');
  t.check(/Lucid Trading/.test(tl) && /lucidtrading\.com/.test(tl), 'Lucid firm name and site');
  await t.shot('strategies-lucid');
  await page.click('#towX');
  t.check(await page.isHidden('#towPop'), 'closes');
};
