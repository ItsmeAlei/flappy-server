// 1.0.84: trade chart sheet vertical adjust works on a phone: the buttons and swiping on the price axis.
//   node tools/trading/test/run.js --signed-in --only phone --steps tools/trading/test/steps-tchartzoom.js
module.exports = async (page, t) => {
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  await page.click('#towBody .prow .ph'); await page.waitForSelector('#tchartEl canvas', { timeout: 30000 });
  await page.waitForTimeout(800);
  const span = () => page.evaluate(() => { const X = window.__tchart(); const a = X.se.coordinateToPrice(0), b = X.se.coordinateToPrice(200); return Math.abs(a - b); });
  const s0 = await span();
  await page.locator('#tchartIn').scrollIntoViewIfNeeded(); await page.click('#tchartIn'); await page.waitForTimeout(300);
  const s1 = await span();
  t.check(s1 < s0 * 0.95, 'the + button zooms in: ' + s0.toFixed(4) + ' -> ' + s1.toFixed(4));
  await page.click('#tchartOut'); await page.click('#tchartOut'); await page.waitForTimeout(300);
  const s2 = await span();
  t.check(s2 > s1 * 1.2, 'the - button zooms out: ' + s2.toFixed(4));
  // swipe on the price axis with real touch events
  await page.locator('#tchartEl').scrollIntoViewIfNeeded();
  const r = await page.evaluate(() => { const b = document.getElementById('tchartEl').getBoundingClientRect(); return { x: b.right - 30, y: b.top + 160 }; });
  const swipe = (dy) => page.evaluate(([x, y, dy]) => { const el = document.getElementById('tchartEl'), tg = document.elementFromPoint(x, y) || el;
    const mk = (type, yy) => new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [new Touch({ identifier: 1, target: tg, clientX: x, clientY: yy })], changedTouches: [new Touch({ identifier: 1, target: tg, clientX: x, clientY: yy })] });
    tg.dispatchEvent(mk('touchstart', y)); for (let i = 1; i <= 6; i++) tg.dispatchEvent(mk('touchmove', y + dy * i / 6)); tg.dispatchEvent(mk('touchend', y + dy)); }, [r.x, r.y, dy]);
  const a = await span();
  await swipe(-80); await page.waitForTimeout(300);
  const b = await span();
  t.check(b < a * 0.95, 'swiping up on the price axis zooms in: ' + a.toFixed(4) + ' -> ' + b.toFixed(4));
  await swipe(100); await page.waitForTimeout(300);
  const c = await span();
  t.check(c > b * 1.05, 'swiping down on the price axis zooms out: ' + c.toFixed(4));
};
