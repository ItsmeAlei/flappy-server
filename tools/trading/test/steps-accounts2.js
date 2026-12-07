// Active accounts (1.0.41): Open loads the account in the simulator; Current P&L shown on each card.
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(800);
  const first = await page.inputValue('#account');
  const other = await page.evaluate(() => { const s = document.getElementById('account'); const o = [].find.call(s.options, (x) => x.value !== s.value); return o.value; });
  await page.selectOption('#account', other);
  await page.click('#simStart'); await page.waitForTimeout(1500);
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; });
  await page.click('#menuAcc');
  const txt = await page.textContent('#accBody');
  t.check((await page.$$('#accBody .accrow:not(.live)')).length === 2 && /Current P&L \$0\.00/.test(txt), 'two accounts with Current P&L: ' + txt.slice(0, 200));
  await t.shot('accounts-pnl');
  const idx = await page.evaluate((v) => JSON.parse(localStorage.getItem('sim-accts-v1')).findIndex((x) => String(x.size) === v), first);
  await page.click('#accBody [data-o="' + idx + '"]');
  t.check(await page.isHidden('#accPop'), 'Open closes the pop-up');
  await page.waitForFunction(() => /^Opened /.test(document.getElementById('simMsg').textContent), null, { timeout: 15000 });
  t.check((await page.inputValue('#account')) === first, 'Open switched the account size back to ' + first + ' and loaded the simulator: ' + await page.textContent('#simMsg'));
};
