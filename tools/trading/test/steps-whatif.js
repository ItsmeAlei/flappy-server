// Simulator what-if preview on the main chart + time in trade (1.0.15).
// node tools/trading/test/run.js --steps tools/trading/test/steps-whatif.js
module.exports = async (page, t) => {
  const bars = () => page.evaluate(() => document.querySelector('#simChart').__bars || null);
  const info = () => page.textContent('#simInfo');
  await page.selectOption('#major', { index: 1 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(800);
  const i0 = await info(), bal0 = await page.textContent('#simStats');
  // 1) What happens button in the simulator's weekly pick / What do I do now box
  await page.click('#simWdn'); await page.waitForTimeout(1500);
  let wbtn = page.locator('#simAdvice button', { hasText: 'What happens' }).first();
  if (!(await wbtn.count())) wbtn = page.locator('#simPick button', { hasText: 'What happens' }).first();
  t.check((await wbtn.count()) > 0, 'found a What happens button in the simulator');
  if (await wbtn.count()) {
    await wbtn.scrollIntoViewIfNeeded(); await wbtn.click();
    await page.waitForSelector('#wiBar:not([hidden])', { timeout: 5000 });
    t.check(/What-if preview/.test(await page.textContent('#wiTxt')), 'chart switches to a labelled What-if preview');
    await page.waitForTimeout(700); await t.shot('whatif-playing');
    await page.click('#wiSkip');
    const done = await page.textContent('#wiTxt');
    t.check(/(Win|Loss|Still open).*balance did not change/.test(done), 'shows the result: ' + done.replace(/\s+/g, ' ').slice(0, 140));
    t.check(await page.isDisabled('#simBuy'), 'trading buttons are off during the preview');
    await page.locator('#wiBar').scrollIntoViewIfNeeded(); await t.shot('whatif-result');
    await page.click('#wiBack');
    t.check(await page.isHidden('#wiBar'), 'Back to replay hides the preview');
    t.check((await info()) === i0 && (await page.textContent('#simStats')) === bal0, 'replay clock and balance unchanged');
    t.check(!(await page.isDisabled('#simBuy')), 'buttons back on');
  }
  // 2) Play with plan lines (Take me there) animates the what-if instead of "No ongoing trades"
  const tm = page.locator('#simAdvice .tmbtn, #simPick .tmbtn').first();
  if (await tm.count()) {
    await tm.scrollIntoViewIfNeeded(); await tm.click(); await page.waitForTimeout(1500);
    await page.locator('#simPlay').scrollIntoViewIfNeeded(); await page.click('#simPlay');
    t.check(await page.isHidden('#simPop'), 'no "No ongoing trades" popup when a plan is shown');
    t.check(await page.isVisible('#wiBar'), 'Play animates the what-if of the plan');
    await page.waitForFunction(() => /balance did not change/.test(document.getElementById('wiTxt').textContent), null, { timeout: 60000 });
    t.check(true, 'Play preview reaches the result');
    await page.click('#wiBack');
    t.check((await info()) === i0, 'replay clock still unchanged');
  } else t.log('no Take me there button shown (skipped Play-with-plan check)');
  // 3) time in trade
  t.check(await page.isHidden('#simElapsed'), 'no time-in-trade line without a trade');
  await page.locator('#simBuy').scrollIntoViewIfNeeded(); await page.click('#simBuy');
  t.check(/In trade: 0m \(0 candles/.test(await page.textContent('#simElapsed')), 'time in trade starts at 0');
  await page.click('#simNext');
  const e1 = await page.textContent('#simElapsed');
  t.check(/In trade: (\d+d \d+h|\d+h \d+m)/.test(e1) && !/\(0 candles/.test(e1), 'time in trade grows with Go: ' + e1.replace(/\s+/g, ' '));
  await page.locator('#simElapsed').scrollIntoViewIfNeeded(); await t.shot('time-in-trade');
};
