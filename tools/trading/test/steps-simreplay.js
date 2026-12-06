// Sim order row: Replay button after a trade closes (1.0.38).
// node tools/trading/test/run.js --steps tools/trading/test/steps-simreplay.js
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas');
  await page.waitForTimeout(800);
  t.check(!(await page.isVisible('#simReplay')), 'no Replay before any trade');
  await page.selectOption('#simSpeed', { index: (await page.$$eval('#simSpeed option', (o) => o.length)) - 1 });
  await page.click('#simBuy');
  t.check(!(await page.isVisible('#simReplay')), 'no Replay while trade is open');
  await page.click('#simPlay');
  await page.waitForSelector('#simPop:not([hidden])', { timeout: 60000 });
  await page.click('#simPopOk');
  t.check(await page.isVisible('#simReplay'), 'Replay shows after trade closed');
  t.check(/Last trade/.test(await page.textContent('#simElapsed')) && await page.isVisible('#simElapsed'), 'time line stays: ' + (await page.textContent('#simElapsed')));
  await page.click('#simHist');
  t.check(await page.isVisible('#simHistPop') && /1 closed trade/.test(await page.textContent('#simHistBody')), 'History lists the trade: ' + (await page.textContent('#simHistBody')).slice(0, 80));
  await t.shot('simhist');
  await page.click('#simHistX');
  t.check(!(await page.isVisible('#simHistPop')), 'History closes');
  const before = await page.textContent('#simInfo');
  await page.click('#simReplay');
  await page.waitForSelector('#wiBar:not([hidden])');
  t.check(/Replay/.test(await page.textContent('#wiTxt')), 'replay bar: ' + (await page.textContent('#wiTxt')));
  await page.waitForTimeout(300);
  await t.shot('simreplay-mid');
  await page.click('#wiSkip').catch(() => {});
  await page.waitForTimeout(300);
  t.check(/after/.test(await page.textContent('#wiTxt')), 'replay result: ' + (await page.textContent('#wiTxt')));
  await t.shot('simreplay-done');
  await page.click('#wiBack');
  t.check(before === await page.textContent('#simInfo'), 'back to where the session was');
  t.check(await page.isVisible('#simReplay'), 'Replay still offered');
  await page.click('#simBuy');
  t.check(!(await page.isVisible('#simReplay')), 'Replay hides when a new trade opens');
  t.check(/In trade/.test(await page.textContent('#simElapsed')), 'time line switches to the new trade');
};
