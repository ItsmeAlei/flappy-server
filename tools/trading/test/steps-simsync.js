// Simulator session + Active accounts sync across devices of the same Google account (1.0.46).
//   node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-simsync.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  const tag = (p) => p.evaluate(() => { const e = document.querySelector('#simChart .ctag'); return e ? e.textContent : ''; });
  await page.selectOption('#major', 'GBPUSD');
  await page.locator('#simStart').scrollIntoViewIfNeeded(); await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(2500);
  t.check(/GBPUSD/.test(await tag(page)), 'device A runs GBPUSD');
  // device B: same Google account (cookies), its own empty browser storage
  const ctxB = await t.newDevice(await page.context().cookies());
  const b = await ctxB.newPage();
  await b.goto(page.url().split('#')[0]);
  await b.waitForSelector('#appVer, #p:visible', { timeout: 20000 });
  if (await b.locator('#p').isVisible().catch(() => false)) { await b.fill('#p', process.env.PW || require('fs').readFileSync('.trading-pw', 'utf8').trim()); await b.click('#b'); }
  await b.waitForSelector('#appVer', { timeout: 20000 });
  await b.waitForFunction(() => /GBPUSD/.test((document.querySelector('#simChart .ctag') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
  t.check(/GBPUSD/.test(await tag(b)), 'device B opens on the same GBPUSD session: ' + await tag(b));
  // A removes the account; B sees it gone
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuAcc').click(); });
  await page.click('#accBody [data-r]'); await page.click('#accBody [data-r]'); await page.waitForTimeout(1500);
  await b.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuAcc').click(); });
  await b.waitForFunction(() => document.querySelectorAll('#accBody .accrow:not(.live)').length === 0, null, { timeout: 8000 }).catch(() => {});
  t.check((await b.$$('#accBody .accrow:not(.live)')).length === 0, 'Remove on device A also removes it on device B');
  await b.evaluate(() => document.getElementById('accX').click());
  // B moves to a new session; A picks it up when its tab becomes visible again
  await b.selectOption('#major', 'USDJPY'); await b.locator('#simStart').scrollIntoViewIfNeeded(); await b.click('#simStart'); await b.waitForTimeout(3000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => /USDJPY/.test((document.querySelector('#simChart .ctag') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
  t.check(/USDJPY/.test(await tag(page)), 'device A follows device B to USDJPY: ' + await tag(page));
  await b.waitForTimeout(31000);
  t.check(/USDJPY/.test(await tag(b)) && /USDJPY/.test(await tag(page)), 'no ping-pong after 30 s: both still USDJPY');
  await ctxB.close();
};
