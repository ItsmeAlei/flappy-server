// Tips and AI advisor buttons stay fixed while scrolling (1.0.38).
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas');
  const pos = () => page.evaluate(() => ['tipsBtn', 'advBtn'].map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.top); }).join(' '));
  const a = await pos();
  for (const y of [0, 400, 900, 1500]) { await page.evaluate((y) => window.scrollTo(0, y), y); await page.waitForTimeout(1500); t.check(a === await pos(), 'buttons stay at ' + a + ' at scroll ' + y); }
};
