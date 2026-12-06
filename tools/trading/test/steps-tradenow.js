// Menu > Trade now ▸ (1.0.28): arrow opens MT5 / Tradovate / TradingView; the last two show how they could connect.
// node tools/trading/test/run.js --steps tools/trading/test/steps-tradenow.js
module.exports = async (page, t) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#appMenu summary');
  t.check(await page.isVisible('#menuNow') && !(await page.isVisible('#menuMt5')), 'Trade now shown, sub-list closed');
  t.check(!(await page.isVisible('#appMenu .amenu-list > #menuMt5')), 'no plain MT5 item at top level');
  await page.click('#menuNow');
  t.check(await page.isVisible('#menuMt5') && await page.isVisible('#menuTdv') && await page.isVisible('#menuTv'), 'arrow opens MT5, Tradovate, TradingView');
  t.check(await page.evaluate(() => document.getElementById('appMenu').open), 'menu stays open');
  await t.shot('tradenow-menu');
  await page.click('#menuTdv'); await page.waitForSelector('#towPop:not([hidden])');
  const a = await page.textContent('#towBody');
  t.check(/Tradovate/.test(await page.textContent('#towH')) && /\$25\/month/.test(a) && /can't get it/.test(a) && /Manually/.test(a), 'Tradovate panel: API cost, prop accounts, manual');
  await t.shot('tradenow-tradovate');
  await page.click('#towX');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#appMenu summary');
  t.check(!(await page.isVisible('#menuMt5')), 'sub-list closed again on reopen');
  await page.click('#menuNow'); await page.click('#menuTv'); await page.waitForSelector('#towPop:not([hidden])');
  const b = await page.textContent('#towBody');
  t.check(/TradingView/.test(await page.textContent('#towH')) && /no public API/.test(b) && /Essential/.test(b), 'TradingView panel');
  await page.click('#towX');
};
