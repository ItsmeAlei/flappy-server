// Spacing (1.0.47): floating Tips/AI advisor never overlap each other or the Menu; extension Download button on its own line; room at the bottom on phones.
module.exports = async (page, t) => {
  const hit = (a, b) => a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2;
  const rects = () => page.evaluate(() => ['tipsBtn', 'advBtn', 'appMenu'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width }; }));
  // both buttons saved at the same spot on top of the Menu (Al's phone)
  await page.evaluate(() => { localStorage.setItem('tips-pos-v1', JSON.stringify({ x: 0.03, y: 0.06 })); localStorage.setItem('adv-pos-v1', JSON.stringify({ x: 0.03, y: 0.06 })); });
  await page.reload(); await page.waitForSelector('#appVer', { timeout: 20000 });
  if (await page.isVisible('#p')) { await page.fill('#p', process.env.PW || require('fs').readFileSync('.trading-pw', 'utf8').trim()); await page.press('#p', 'Enter'); await page.waitForSelector('#appVer', { timeout: 20000 }); }
  await page.waitForTimeout(800);
  const [tp, ad, mn] = await rects();
  t.check(tp.w && ad.w && !hit(tp, ad), 'Tips and AI advisor apart after load');
  t.check(!hit(tp, mn) && !hit(ad, mn), 'neither covers the Menu');
  if (t.signedIn) {
    await page.selectOption('#nav', 'live'); await page.waitForSelector('#lvAccts', { state: 'visible' });
    await page.waitForSelector('#lvForm, #lvAccts .lvcard', { timeout: 10000 });
    if (!(await page.$('#lvAccts .lvcard'))) { await page.selectOption('#lvFirm', '5ers'); await page.selectOption('#lvPlat', 'tradingview'); await page.fill('#lvNo', '60017'); await page.click('#lvAdd'); }
    await page.waitForSelector('#extBox:not([hidden]) .extguide', { timeout: 8000 });
    const ok = await page.evaluate(() => { const el = [...document.querySelectorAll('.extguide li>a.btn')].find((x) => x.offsetWidth); const a = el.getBoundingClientRect(); const w = document.createTreeWalker(el.parentElement, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !/Unzip/.test(n.data)); const rg = document.createRange(); rg.selectNodeContents(n); return rg.getClientRects()[0].top >= a.bottom - 1; });
    t.check(ok, 'Download button sits above the step text, not on it');
    const pb = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('main')).paddingBottom));
    t.check(page.viewportSize().width > 900 || pb >= 80, 'room at the bottom on phone: ' + pb);
    await page.locator('.extguide').scrollIntoViewIfNeeded(); await t.shot('spacing-ext');
  }
};
