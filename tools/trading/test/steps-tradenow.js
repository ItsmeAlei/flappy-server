// Menu > Trade now ▸ (1.0.28): arrow opens MT5 / Tradovate / TradingView; Tradovate shows the best futures trade to enter by hand (1.0.29), TradingView opens the chart.
// node tools/trading/test/run.js --steps tools/trading/test/steps-tradenow.js
module.exports = async (page, t) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#appMenu summary');
  t.check(await page.isVisible('#menuNow') && !(await page.isVisible('#menuMt5')), 'Trade now shown, sub-list closed');
  t.check(!(await page.isVisible('#appMenu .amenu-list > #menuMt5')), 'no plain MT5 item at top level');
  await page.click('#menuNow');
  t.check(await page.isVisible('#menuMt5') && await page.isVisible('#menuTdv') && await page.isVisible('#menuTv'), 'arrow opens MT5, Tradovate, TradingView');
  t.check(await page.evaluate(() => document.getElementById('appMenu').open), 'menu stays open');
  const pos = await page.evaluate(() => { const a = document.getElementById('menuNow').getBoundingClientRect(), s = document.getElementById('menuNowList').getBoundingClientRect(); return { right: s.left >= a.right, below: s.top >= a.bottom - 6, onScreen: s.left >= 0 && s.right <= document.documentElement.clientWidth }; });
  t.check(pos.onScreen && (pos.right || pos.below), 'flyout beside the menu (or below on a narrow phone), on screen: ' + JSON.stringify(pos));
  await t.shot('tradenow-menu');
  await page.click('#menuTdv'); await page.waitForSelector('#towPop:not([hidden])');
  await page.waitForFunction(() => !/Checking/.test(document.getElementById('towBody').textContent), null, { timeout: 20000 });
  const a = await page.textContent('#towBody');
  t.check(/Tradovate/.test(await page.textContent('#towH')) && /Enter it yourself/.test(a) && ((/Contract(M?ES|M?NQ|M?CL|M?GC)/.test(a) && /Stop loss\d+ ticks/.test(a) && /Win chance\d+%/.test(a)) || /No futures trade fits/.test(a)), 'Tradovate panel: manual futures plan: ' + a.slice(0, 260));
  const href = await page.getAttribute('#towBody [data-tv]', 'href').catch(() => null);
  t.check(!href || /tradingview\.com\/chart\/\?symbol=(CME_MINI|NYMEX|COMEX)/.test(href), 'Tradovate panel chart link: ' + href);
  await t.shot('tradenow-tradovate');
  await page.click('#towX');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#appMenu summary');
  t.check(!(await page.isVisible('#menuMt5')), 'sub-list closed again on reopen');
  await page.click('#menuNow'); await page.click('#menuTv'); await page.waitForSelector('#towPop:not([hidden])');
  const b = await page.textContent('#towBody');
  const h2 = await page.getAttribute('#towBody [data-tv]', 'href');
  t.check(/TradingView/.test(await page.textContent('#towH')) && /Opens/.test(b) && /tradingview\.com\/chart\/\?symbol=FX%3A[A-Z]{6}/.test(h2), 'TradingView opens the selected pair: ' + h2);
  await t.shot('tradenow-tradingview');
  await page.click('#towX');
};
