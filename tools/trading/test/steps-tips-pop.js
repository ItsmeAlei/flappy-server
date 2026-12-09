// Tips pop-up (1.0.33): drag by the header (position kept), tap outside closes, taps inside and drags don't.
// node tools/trading/test/run.js --steps tools/trading/test/steps-tips-pop.js
module.exports = async (page, t) => {
  const open = async () => { if (await page.isHidden('#tips')) { await page.click('#helpFab'); await page.click('#tipsBtn'); } await page.waitForSelector('#tips:not([hidden])'); };
  await page.evaluate(() => window.scrollTo(0, 0));
  await open();
  const r0 = await page.locator('#tips').boundingBox();
  const h = await page.locator('#tipsTitle').boundingBox();
  await page.mouse.move(h.x + 10, h.y + h.height / 2); await page.mouse.down();
  await page.mouse.move(h.x + 10, h.y - 120, { steps: 6 }); await page.mouse.move(h.x - 400, h.y - 300, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(100);
  const r1 = await page.locator('#tips').boundingBox();
  t.check(Math.abs(r1.y - r0.y) > 50, 'header drag moves the pop-up (' + Math.round(r0.y) + ' -> ' + Math.round(r1.y) + ')');
  const vw = await page.evaluate(() => [innerWidth, innerHeight]);
  t.check(r1.x >= 0 && r1.y >= 0 && r1.x + r1.width <= vw[0] + 1, 'stays on screen');
  t.check(await page.isVisible('#tips'), 'drag ending outside does not close it');
  await page.click('#tLater'); await page.waitForTimeout(200);
  t.check(await page.isVisible('#tips'), 'tapping a button inside keeps it open');
  await page.click('#tStar'); await page.waitForTimeout(200); await page.click('#tStar'); await page.waitForTimeout(200);
  t.check(await page.isVisible('#tips'), 'star keeps it open');
  await t.shot('tips-dragged');
  await page.mouse.click(vw[0] - 20, vw[1] / 2 > r1.y + r1.height ? vw[1] - 150 : 5 + 0);
  await page.waitForTimeout(150);
  if (await page.isVisible('#tips')) { await page.mouse.click(5, vw[1] - 5); await page.waitForTimeout(150); }
  t.check(await page.isHidden('#tips'), 'tap outside closes');
  await open(); await page.waitForTimeout(100);
  const r2 = await page.locator('#tips').boundingBox();
  t.check(Math.abs(r2.y - r1.y) < 3 && Math.abs(r2.x - r1.x) < 3, 'reopens where it was left');
  await page.click('#tipsClose');
  t.check(await page.isHidden('#tips'), 'Close still works');
  await page.evaluate(() => localStorage.removeItem('tips-box-pos-v1'));
};
