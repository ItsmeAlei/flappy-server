// Prop firm strategies risk model (1.0.128): Conservative / Consistent / Aggressive dropdown tailors the pop-up.
module.exports = async (page, t) => {
  await page.evaluate(() => { localStorage.removeItem('strat-risk-v1'); window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuStrat').click(); });
  await page.waitForSelector('#stRisk', { timeout: 8000 });
  const txt = () => page.textContent('#towBody');
  t.check(await page.$eval('#stRisk', s => s.value) === 'steady', 'defaults to Consistent');
  t.check(await page.$eval('#stRisk', s => [...s.options].map(o => o.textContent).join('|')) === 'Conservative (0.25% per trade)|Consistent (0.5% per trade)|Aggressive (1% per trade)', 'three options with their risk');
  t.check(!(await page.$('.strat-ctl #stRisk')), 'not inside the firm/program/size row');
  await page.selectOption('#stSize', '10000'); await page.waitForTimeout(200);
  let tx = await txt();
  t.check(/Risk per trade \(Consistent\): \$50 \(0\.5%\)/.test(tx) && /0\.25 lots/.test(tx), 'Consistent: $50, 0.25 lots on 20 pips');
  await page.selectOption('#stRisk', 'cons'); await page.waitForTimeout(200);
  tx = await txt();
  t.check(/Risk per trade \(Conservative\): \$25 \(0\.25%\)/.test(tx) && /0\.12 lots/.test(tx) && /Conservative:/.test(tx), 'Conservative: $25, 0.12 lots, description');
  await t.shot('strat-risk-cons');
  await page.selectOption('#stRisk', 'aggr'); await page.waitForTimeout(200);
  tx = await txt();
  t.check(/Risk per trade \(Aggressive\): \$100 \(1%\)/.test(tx) && /0\.50 lots/.test(tx) && /losses in a row at 1% risk/.test(tx) && !/0\.5% risk/.test(tx), 'Aggressive: $100, 0.50 lots, every line at 1%');
  t.check(await page.$eval('#stSize', s => s.value) === '10000', 'account size kept when the risk model changes');
  await t.shot('strat-risk-aggr');
  t.check(await page.evaluate(() => localStorage.getItem('strat-risk-v1')) === 'aggr', 'choice saved');
  await page.evaluate(() => localStorage.removeItem('strat-risk-v1'));
};
