// Simulator Play (1.0.12): popup with no open trade; with a trade, plays until it closes, then pauses with a popup.
// node tools/trading/test/run.js --steps tools/trading/test/steps-play.js
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas');
  await page.waitForTimeout(800);
  // no trade: Play shows the popup and does not start
  await page.click('#simPlay');
  t.check(await page.isVisible('#simPop'), 'popup when no trade');
  t.check(/No ongoing trades/.test(await page.textContent('#simPopH')), 'popup title');
  t.check((await page.textContent('#simPlay')).trim() === 'Play', 'did not start playing');
  await t.shot('play-no-trade');
  await page.click('#simPopOk');
  t.check(!(await page.isVisible('#simPop')), 'popup closes');
  // open a trade, play at fastest speed until it closes
  // fastest timed speed (the last option is Instant since 1.0.35, which closes the trade before we can look)
  await page.selectOption('#simSpeed', { index: (await page.$$eval('#simSpeed option', (o) => o.length)) - 2 });
  await page.click('#simBuy');
  await page.click('#simPlay');
  t.check((await page.textContent('#simPlay')).trim() === 'Pause', 'playing with a trade');
  await page.waitForSelector('#simPop:not([hidden])', { timeout: 60000 });
  t.check(/Trade closed/.test(await page.textContent('#simPopH')), 'popup when trade closes: ' + (await page.textContent('#simPopP')));
  t.check((await page.textContent('#simPlay')).trim() === 'Play', 'stopped after close');
  const i1 = await page.textContent('#simInfo'); await page.waitForTimeout(1500);
  t.check(i1 === await page.textContent('#simInfo'), 'replay stays paused');
  await t.shot('play-trade-closed');
};
