// UI refresh (1.0.129): view tabs, short Prop firm rules, pairs in one card, pinned buttons on phones, one help button.
// node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-ui.js
module.exports = async (page, t) => {
  const phone = t.device === 'phone';
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  await t.shot('ui-top');
  // pinned buttons: visible at the bottom of the first screen on phones
  const go = await page.evaluate(() => { const r = document.getElementById('wdn').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight }; });
  t.check(!phone || (go.bottom <= go.vh && go.top > go.vh - 120), 'What do I do now? pinned at the bottom on phone ' + JSON.stringify(go));
  // help button not on top of the pinned buttons or the pickers
  const cover = await page.evaluate(() => { const h = document.getElementById('helpFab').getBoundingClientRect(); return ['go', 'wdn', 'account', 'major', 'minor'].filter((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width && h.left < r.right && h.right > r.left && h.top < r.bottom && h.bottom > r.top; }); });
  t.check(!cover.length, 'help button covers nothing: ' + cover.join(','));
  // rules: two lines with a toggle
  const rl = await page.evaluate(() => { const r = document.getElementById('rulesLine'); return { cut: r.scrollHeight > r.clientHeight + 2, btn: !document.getElementById('rulesMore').hidden }; });
  t.check(rl.cut && rl.btn, 'rules cut to two lines with Full rules ' + JSON.stringify(rl));
  await page.click('#rulesMore');
  t.check(await page.evaluate(() => { const r = document.getElementById('rulesLine'); return r.scrollHeight <= r.clientHeight + 2; }), 'Full rules shows everything');
  await page.click('#rulesMore');
  // help menu
  await page.click('#helpFab'); await page.waitForTimeout(300);
  const fm = await page.evaluate(() => { const r = document.getElementById('fabMenu').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight, adv: document.getElementById('advBtn').offsetWidth > 0, tips: document.getElementById('tipsBtn').offsetWidth > 0 }; });
  t.check(fm.adv && fm.tips && fm.l >= 0 && fm.t >= 0 && fm.r <= fm.w && fm.b <= fm.h, 'help menu on screen with AI advisor and Tips ' + JSON.stringify(fm));
  await t.shot('ui-help-menu');
  await page.click('#tipsBtn'); await page.waitForSelector('#tips:not([hidden])');
  t.check(await page.isHidden('#fabMenu'), 'menu closes after choosing Tips');
  await page.click('#tipsClose');
  await page.click('#helpFab'); await page.keyboard.press('Escape'); t.check(await page.isHidden('#fabMenu'), 'Escape closes the menu');
  // tabs
  for (const v of ['journal', 'missed', 'lab', 'live', 'main']) {
    await page.click('#vtabs button[data-v="' + v + '"]'); await page.waitForTimeout(400);
    const st = await page.evaluate(() => [document.querySelector('main').dataset.view, document.getElementById('nav').value, document.querySelector('#vtabs [aria-current]').getAttribute('data-v')]);
    t.check(st[0] === v && st[1] === v && st[2] === v, 'tab ' + v + ' -> ' + st.join('/'));
    if (v === 'live') { await page.waitForSelector('#lvForm, #lvAccts .lvcard', { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(800); await t.shot('ui-live', { full: true }); }
    if (v === 'journal') await t.shot('ui-journal');
  }
  await page.click('#vtabs button[data-v="sim"]'); await page.waitForTimeout(900);
  t.check(await page.evaluate(() => document.querySelector('#vtabs [aria-current]').getAttribute('data-v') === 'sim'), 'Simulator tab marked');
  await page.selectOption('#nav', 'missed'); await page.waitForTimeout(300);
  t.check(await page.evaluate(() => document.querySelector('#vtabs [aria-current]').getAttribute('data-v') === 'missed'), 'tabs follow #nav changes');
  await page.click('#vtabs button[data-v="main"]');
  // futures: pair card hides, futures card shows
  await page.selectOption('#firm', 'lucid'); await page.waitForTimeout(400);
  t.check(await page.isHidden('#pairCard') && await page.isVisible('#futCard'), 'Lucid: pair card hidden, futures shown');
  await page.selectOption('#firm', '5ers'); await page.waitForTimeout(400);
  t.check(await page.isVisible('#pairCard'), 'forex: pair card back');
  // clock shows on phones too
  t.check(await page.evaluate(() => { const c = document.getElementById('tzClock'); return c.offsetWidth > 0 && /\d/.test(c.textContent); }), 'clock visible');
  await page.selectOption('#major', { index: 1 }); await page.click('#wdn'); await page.waitForTimeout(2500);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: (process.env.SHOTS || '/tmp/trading-shots') + '/' + t.device + '-ui-main-full.png', fullPage: true });
};
