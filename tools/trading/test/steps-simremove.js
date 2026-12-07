// Removing a simulator account in Active accounts sticks after a refresh (1.0.45).
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(1500);
  const open = async () => { await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuAcc').click(); }); };
  await open();
  t.check((await page.$$('#accBody .accrow:not(.live)')).length === 1, 'sim account listed');
  await t.shot('accounts-spacing');
  await page.click('#accBody [data-r]'); await page.click('#accBody [data-r]');
  t.check((await page.$$('#accBody .accrow:not(.live)')).length === 0, 'removed');
  await page.reload(); await page.waitForSelector('#appVer, #p:visible', { timeout: 20000 });
  if (await page.locator('#p').isVisible().catch(() => false)) { await page.fill('#p', process.env.PW || require('fs').readFileSync('.trading-pw', 'utf8').trim()); await page.click('#b'); }
  await page.waitForSelector('#appVer', { timeout: 20000 }); await page.waitForTimeout(4000);
  await open();
  t.check((await page.$$('#accBody .accrow:not(.live)')).length === 0, 'still removed after a refresh (restored session does not add it back)');
  await page.evaluate(() => document.getElementById('accX').click());
  await page.locator('#simStart').scrollIntoViewIfNeeded(); await page.click('#simStart'); await page.waitForTimeout(1500);
  await open();
  t.check((await page.$$('#accBody .accrow:not(.live)')).length === 1, 'a new simulation on it adds it again');
};
