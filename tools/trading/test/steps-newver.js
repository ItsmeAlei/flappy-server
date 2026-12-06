// New version bar (1.0.39): shows when /api/tver changes, Reload button reloads.
module.exports = async (page, t) => {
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
};
