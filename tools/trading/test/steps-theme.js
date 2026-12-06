// Menu > Settings (1.0.28): site color wheel, sliders, hex, presets, scope, reset, saved per browser (+ account when signed in).
// node tools/trading/test/run.js --steps tools/trading/test/steps-theme.js [--signed-in]
module.exports = async (page, t) => {
  const v = (n) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), n);
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const con = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const open = async () => { await page.evaluate(() => window.scrollTo(0, 0)); await page.click('#appMenu summary'); await page.click('#menuSet'); await page.waitForSelector('#setPop:not([hidden])'); };
  // signed-in runs share one test user across phone and pc: start from the default color
  await page.waitForTimeout(600); await open();
  if (!(await page.isDisabled('#setReset'))) { await page.click('#setReset'); await page.waitForTimeout(900); }
  await page.click('#setX');
  const def = await v('--sky');
  const items = await page.$$eval('#appMenu .amenu-list button', (b) => b.map((x) => x.textContent));
  t.check(items[items.length - 1] === 'Settings', 'Settings is last in the menu: ' + items.join(' | '));
  await open();
  t.check((await page.inputValue('#setHex')) === '#2f7de1', 'starts at the default color');
  await t.shot('settings-open');
  // pick on the wheel: right edge = hue 90 (yellow-green), full saturation
  const box = await page.locator('#setWheel').boundingBox();
  await page.mouse.click(box.x + box.width * 0.97, box.y + box.height / 2);
  const hx = await page.inputValue('#setHex');
  t.check(/^#[0-9a-f]{6}$/.test(hx) && hx !== '#2f7de1', 'wheel tap changes the color: ' + hx);
  t.check(Math.abs(+(await page.inputValue('#setH')) - 90) <= 3, 'wheel sets hue from angle');
  // a very light yellow: contrast must auto-adjust
  await page.fill('#setHex', '#ffee00'); await page.waitForTimeout(100);
  const sky = await v('--sky'), bg = await v('--bg'), sf = await v('--surface'), ink = await v('--ink'), mu = await v('--muted'), on = await v('--on-sky');
  t.check(con(sky, bg) >= 4.5 && con(sky, sf) >= 4.5, 'accent readable on background (' + sky + ' vs ' + bg + ': ' + con(sky, bg).toFixed(2) + ')');
  t.check(con(ink, bg) >= 7 && con(mu, bg) >= 4.5 && con(mu, sf) >= 4.5, 'text and muted text readable on tinted background');
  t.check(con(on, sky) >= 4.5, 'text on accent buttons readable (' + on + ' on ' + sky + ')');
  t.check(/darker|lighter/.test(await page.textContent('#setNote')), 'says the shade was adjusted');
  t.check(bg !== '#f3f7fb' && bg !== '#0b1522', 'whole site tinted: bg ' + bg);
  await t.shot('settings-yellow');
  // slider
  await page.fill('#setHex', '#7c4dff'); await page.waitForTimeout(50);
  await page.locator('#setL').fill('30'); await page.waitForTimeout(50);
  t.check(/^#[0-9a-f]{6}$/.test(await page.inputValue('#setHex')) && (await page.inputValue('#setHex')) !== '#7c4dff', 'lightness slider updates hex');
  // presets + accent-only scope
  await page.click('#setPre button[data-c="#0f9d8a"]');
  await page.click('#setScope button[data-s="accent"]');
  const bgA = await v('--bg');
  t.check(bgA === '#f3f7fb' || bgA === '#0b1522', 'accent-only keeps default background: ' + bgA);
  t.check((await v('--sky')) !== def, 'accent-only still changes accent: ' + (await v('--sky')));
  await t.shot('settings-teal-accent');
  await page.waitForTimeout(400);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('theme-v1')));
  t.check(saved && saved.hex === '#0f9d8a' && saved.scope === 'accent', 'saved in this browser');
  await page.click('#setDone');
  t.check(await page.isHidden('#setPop'), 'Done closes');
  if (t.signedIn) {
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => fetch('/api/prefs', { credentials: 'same-origin' }).then((x) => x.json()));
    t.check(r.prefs && r.prefs.theme && r.prefs.theme.hex === '#0f9d8a' && r.prefs.theme.scope === 'accent', 'saved to the account: ' + JSON.stringify(r.prefs));
  }
  await open(); await page.click('#setReset');
  t.check((await v('--sky')) === def && (await page.inputValue('#setHex')) === '#2f7de1', 'Reset to default restores colors');
  await page.waitForTimeout(900); await page.click('#setX');
  t.check(await page.isHidden('#setPop'), 'X closes');
};
