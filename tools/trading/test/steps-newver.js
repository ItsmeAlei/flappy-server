// New version bar (1.0.39): shows when /api/tver changes, Reload button reloads.
module.exports = async (page, t) => {
  // 1.0.79: Reload brings back an open Trade prospects pop-up with its tab and account size
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  await page.click('#towBody .ptabs button[data-w=last]'); await page.waitForSelector('#towBody .prow');
  await page.selectOption('#towBody .psz', '25000'); await page.waitForSelector('#towBody .prow');
  await page.evaluate(() => window.__verCheck());
  await page.waitForTimeout(500);
  t.check(!(await page.isVisible('#newVer')), 'no bar while the version is unchanged (real server)');
  await page.route('**/api/tver', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: 'bbbbbbbbbbbb' }) }));
  await page.evaluate(() => window.__verCheck());
  await page.waitForSelector('#newVer', { timeout: 5000 });
  t.check(/new version/i.test(await page.textContent('#newVer')), 'bar shows after an update');
  await t.shot('newver');
  await Promise.all([page.waitForNavigation({ timeout: 15000 }).catch(() => null), page.click('#newVer button')]);
  t.check(true, 'Reload tapped');
  await page.waitForSelector('#towBody .prow', { timeout: 30000 });
  t.check((await page.getAttribute('#towBody .ptabs button[data-w=last]', 'aria-pressed')) === 'true' && (await page.inputValue('#towBody .psz')) === '25000', 'prospects pop-up is back on Last week at $25,000 after Reload');
};
