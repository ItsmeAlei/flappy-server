// Live period (1.0.65): starts on the newest candle, Next waits instead of ending, End session really ends.
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.selectOption('#simPeriod', 'live');
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas');
  await page.waitForTimeout(800);
  t.check(/Live/.test(await page.textContent('#simInfo')), 'info says Live: ' + (await page.textContent('#simInfo')));
  await page.click('#simNext'); await page.waitForTimeout(300);
  t.check(/Waiting for the next candle/.test(await page.textContent('#simMsg')), 'Next waits at the live edge: ' + (await page.textContent('#simMsg')));
  t.check(!(await page.isDisabled('#simBuy')), 'session still active');
  await page.click('#simBuy'); await page.click('#simClose');
  await t.shot('live-start');
  await page.click('#simEnd'); await page.waitForTimeout(300);
  t.check(await page.isVisible('#simSummary'), 'End session shows results');
};
