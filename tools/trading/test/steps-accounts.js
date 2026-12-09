// Menu > Active accounts (1.0.38): saved from the simulator, Open, Remove (two taps).
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas');
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.getElementById('appMenu').open = true);
  const fab = await page.evaluate(() => getComputedStyle(document.getElementById('helpFab')).opacity);
  t.check(fab !== '0', 'Help button stays visible with the menu open (1.0.49)');
  await page.click('#menuAcc');
  t.check(await page.isVisible('#accPop') && (await page.$$('#accBody .accrow:not(.live)')).length === 1, 'one saved account: ' + (await page.textContent('#accBody')).slice(0, 90));
  await t.shot('accounts');
  await page.click('#accBody [data-o]');
  t.check(!(await page.isVisible('#accPop')), 'Open closes the pop-up');
  await page.evaluate(() => document.getElementById('appMenu').open = true);
  await page.click('#menuAcc');
  await page.click('#accBody [data-r]');
  t.check((await page.$$('#accBody .accrow:not(.live)')).length === 1, 'first tap only asks to confirm');
  await page.click('#accBody [data-r]');
  t.check((await page.$$('#accBody .accrow:not(.live)')).length === 0 && /No simulator accounts/.test(await page.textContent('#accBody')), 'second tap removes it');
};
