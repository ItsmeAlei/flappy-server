// Prop firm strategies risk model (1.0.128; 0.5/1/1.5% since 1.0.129): Conservative / Consistent / Aggressive dropdown tailors the pop-up.
module.exports = async (page, t) => {
  await page.evaluate(() => { localStorage.removeItem('strat-risk-v1'); window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuStrat').click(); });
  await page.waitForSelector('#stRisk', { timeout: 8000 });
  const txt = () => page.textContent('#towBody');
  t.check(await page.$eval('#stRisk', s => s.value) === 'steady', 'defaults to Consistent');
  t.check(await page.$eval('#stRisk', s => [...s.options].map(o => o.textContent).join('|')) === 'Conservative (0.5% per trade)|Consistent (1% per trade)|Aggressive (\u26a0\ufe0f 1.5% per trade)', 'three options with their risk');
  t.check(!(await page.$('.strat-ctl #stRisk')), 'not inside the firm/program/size row');
  await page.selectOption('#stSize', '10000'); await page.waitForTimeout(200);
  let tx = await txt();
  t.check(/Risk per trade \(Consistent\): \$100 \(1%\)/.test(tx) && /0\.50 lots/.test(tx), 'Consistent: $100, 0.50 lots on 20 pips');
  await page.selectOption('#stRisk', 'cons'); await page.waitForTimeout(200);
  tx = await txt();
  t.check(/Risk per trade \(Conservative\): \$50 \(0\.5%\)/.test(tx) && /0\.25 lots/.test(tx) && /Conservative:/.test(tx), 'Conservative: $50, 0.25 lots, description');
  await t.shot('strat-risk-cons');
  await page.selectOption('#stRisk', 'aggr'); await page.waitForTimeout(200);
  tx = await txt();
  t.check(/Risk per trade \(Aggressive\): \$150 \(1\.5%\)/.test(tx) && /0\.75 lots/.test(tx) && /losses in a row at 1\.5% risk/.test(tx), 'Aggressive: $150, 0.75 lots, lines at 1.5%');
  t.check(await page.$eval('#stSize', s => s.value) === '10000', 'account size kept when the risk model changes');
  await t.shot('strat-risk-aggr');
  t.check(await page.evaluate(() => localStorage.getItem('strat-risk-v1')) === 'aggr', 'choice saved');
  t.check(/\u26a0/.test(await page.textContent('#towBody .strat-rdesc')), 'warning sign next to Aggressive');
  const ro = () => page.evaluate(() => ['otRisk', 't5Risk'].map((id) => { const o = document.querySelector('#' + id + ' option.rk-aggr'); return o && !o.hidden && !o.disabled; }));
  t.check((await ro()).every(Boolean), 'Aggressive: 1.5% shows in New order and Live Trading risk pickers');
  // Trade prospects (1.0.129): same Risk model, shared choice, sizes the rows
  await page.click('#towX');
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuProsp').click(); });
  await page.waitForSelector('#towBody .prow', { timeout: 15000 });
  t.check(await page.$eval('#towBody .prk', s => s.value) === 'aggr' && !(await page.$('.pacct .prk')), 'prospects: risk model shown, own row, same choice (Aggressive)');
  t.check(/at 1\.5% risk/.test(await page.textContent('#towBody .prow .pd')), 'prospects rows at 1.5% risk');
  await t.shot('prosp-risk-aggr');
  await page.selectOption('#towBody .prk', 'cons'); await page.waitForSelector('#towBody .prow', { timeout: 15000 }); await page.waitForTimeout(200);
  t.check((await ro()).every((x) => !x), 'Conservative: 1.5% hidden from the order risk pickers again');
  t.check(/at 0\.5% risk/.test(await page.textContent('#towBody .prow .pd')) && await page.evaluate(() => localStorage.getItem('strat-risk-v1')) === 'cons', 'prospects: Conservative rows at 0.5%, saved');
  await page.click('#towBody .ptabs button[data-w="track"]'); await page.waitForSelector('#towBody .tnote', { timeout: 20000 });
  t.check(/Each trade risks 0\.5% of/.test(await page.textContent('#towBody .tnote')) && !!(await page.$('#towBody .prk')), 'track record follows the risk model');
  await page.click('#towX');
  await page.evaluate(() => localStorage.removeItem('strat-risk-v1'));
};
