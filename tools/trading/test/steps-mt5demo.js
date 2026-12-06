// Prop firm = MT5 (demo) (1.0.33) without the EA: last known balance, forex features keep working.
// node tools/trading/test/run.js --steps tools/trading/test/steps-mt5demo.js
module.exports = async (page, t) => {
  await page.selectOption('#firm', 'mt5'); await page.waitForTimeout(300);
  t.check(await page.inputValue('#account') === '10000' && /last known balance \(\$10,000\)/.test(await page.textContent('#firmNote')), 'offline: last known balance $10,000');
  t.check(await page.isVisible('#majorCard') && await page.isHidden('#futCard'), 'forex pickers shown');
  await page.selectOption('#major', 'EURUSD');
  await page.click('#wdn'); await page.waitForTimeout(2500);
  const out = await page.textContent('#advice').catch(() => '');
  t.check(/\$10,000|Take a position|Wait|lots/i.test(out) && !/error/i.test(out), 'What do I do now works: ' + out.slice(0, 160));
  await t.shot('mt5demo-wdn');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#appMenu summary'); await page.click('#menuStrat'); await page.waitForSelector('#towPop:not([hidden])');
  t.check(/MT5 demo/.test(await page.textContent('#towBody')), 'Prop firm strategies uses MT5 demo');
  await page.click('#towX');
  const pf = await page.evaluate(() => JSON.parse(localStorage.getItem('trade-prefs-v1') || '{}'));
  t.check(pf.rules === 'md', 'choice saved for refresh: ' + pf.rules);
};
