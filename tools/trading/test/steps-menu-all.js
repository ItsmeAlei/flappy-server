// Every Menu item opens its pop-up on every view (1.0.33: pop-ups were hidden on Journal/Missed/Lab).
// node tools/trading/test/run.js --steps tools/trading/test/steps-menu-all.js
module.exports = async (page, t) => {
  const items = [['menuTow', '#towPop', '#towX'], ['menuTol', '#towPop', '#towX'], ['menuStrat', '#towPop', '#towX'], ['menuMt5', '#towPop', '#towX', 1], ['menuTdv', '#towPop', '#towX', 1], ['menuTv', '#towPop', '#towX', 1], ['menuSet', '#setPop', '#setX']];
  for (const view of ['main', 'journal', 'missed', 'lab']) {
    await page.selectOption('#nav', view); await page.waitForTimeout(300);
    for (const [id, pop, x, sub] of items) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('#appMenu summary'); await page.waitForTimeout(100);
      if (sub) await page.click('#menuNow');
      await page.click('#' + id); await page.waitForTimeout(250);
      const ok = await page.isVisible(pop);
      t.check(ok, view + ': ' + id + ' opens');
      if (ok) await page.click(x);
    }
  }
  const first = await page.$eval('#appMenu .amenu-list button', (b) => b.textContent);
  t.check(first === 'Main page', 'Main page is first in the menu: ' + first);
  for (const view of ['journal', 'missed', 'lab']) {
    await page.selectOption('#nav', view); await page.waitForTimeout(200);
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.evaluate(() => window.scrollTo(0, 0)); await page.click('#appMenu summary'); await page.click('#menuHome'); await page.waitForTimeout(200);
    const st = await page.evaluate(() => [document.querySelector('main').dataset.view, document.getElementById('nav').value, scrollY, document.getElementById('appMenu').open]);
    t.check(st[0] === 'main' && st[1] === 'main' && st[2] < 5 , view + ': Main page goes back to the main view at the top ' + JSON.stringify(st));
  }
  await page.selectOption('#nav', 'journal'); await page.waitForTimeout(200);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.click('#appMenu summary'); await page.click('#menuStrat'); await page.waitForTimeout(250);
  await t.shot('menu-strat-journal');
  await page.click('#towX'); await page.selectOption('#nav', 'main'); await page.waitForTimeout(200);
};
