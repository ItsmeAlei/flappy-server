// Tap the pair label on the simulator chart to change the pair (1.0.40).
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart .ctag');
  await page.waitForTimeout(800);
  const before = await page.textContent('#simChart .ctag b');
  await page.click('#simChart .ctag');
  t.check(await page.isVisible('#pairPop'), 'pair list opens from the chart label');
  await t.shot('chartpair');
  const target = await page.evaluate((b) => { const bs = [...document.querySelectorAll('#pairBody [data-p]')]; const x = bs.find((e) => !b.startsWith(e.dataset.p) && !/^(ES|MES|NQ|MNQ|YM|MYM|RTY|M2K|CL|MCL|GC|MGC)$/.test(e.dataset.p)); return x && x.dataset.p; }, before);
  await page.click('#pairBody [data-p="' + target + '"]');
  await page.waitForFunction((p) => document.querySelector('#simChart .ctag b').textContent.startsWith(p), target, { timeout: 30000 });
  t.check(true, 'chart switched from ' + before + ' to ' + target);
  await page.click('#simBuy');
  await page.click('#simChart .ctag');
  t.check(await page.isVisible('#simPop') && !(await page.isVisible('#pairPop')), 'blocked while a trade is open');
};
