// End to end with the REAL extension (1.0.54): site Connection check, key handed to the extension, fake terminal read, numbers on the site.
//   node tools/trading/test/run.js --ext --signed-in --steps tools/trading/test/steps-ext-e2e.js
module.exports = async (page, t) => {
  if (!t.ext) { t.check(false, 'run with --ext'); return; }
  await page.selectOption('#nav', 'live');
  await page.waitForSelector('#lvAccts', { state: 'visible' });
  await page.waitForFunction(() => /Extension 1\.0\.7 found in this browser/.test((document.getElementById('lvDiag') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
  const diag0 = await page.textContent('#lvDiag');
  t.check(/Extension 1\.0\.7 found/.test(diag0) && /No key in the extension yet/.test(diag0), 'connection check before (no account yet): ' + diag0);
  await page.click('#lvKeyToExt');
  await page.waitForFunction(() => /Key saved in the extension/.test(document.getElementById('lvDiag').textContent), null, { timeout: 15000 }).catch(() => {});
  t.check(/Key saved in the extension/.test(await page.textContent('#lvDiag')), 'site put the key into the extension');
  const term = await t.ctx.newPage();
  await term.goto('https://hub.the5ers.com/en/terminal?tsAccountId=60017');
  await term.waitForTimeout(9000);
  await page.bringToFront();
  const sw = t.ctx.serviceWorkers()[0];
  if (sw) t.log('extension storage: ' + await sw.evaluate(() => new Promise((ok) => chrome.storage.local.get(null, (o) => { if (o.key) o.key = '…' + o.key.slice(-4); delete o.cfg; ok(JSON.stringify(o)); }))));
  t.log('server /api/live: ' + await page.evaluate(() => fetch('/api/live').then((r) => r.text())));
  await page.waitForSelector('#lvNew', { timeout: 20000 });
  await page.waitForFunction(() => /#60017/.test((document.getElementById('lvNew') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
  t.check(/#60017/.test(await page.textContent('#lvNew')), 'terminal seen: button offers #60017: ' + (await page.textContent('#lvNew')));
  await page.click('#lvNew');
  await page.waitForFunction(() => /Live from your The5ers terminal/.test((document.getElementById('extBox') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
  const box = await page.textContent('#extBox');
  t.check(/\$9,999\.20/.test(box) && /\$10,005\.23/.test(box) && /USDJPY Buy 0\.1/.test(box), 'live numbers on the site: ' + box.slice(0, 220));
  const diag = await page.textContent('#lvDiag');
  t.check(/Extension 1\.0\.7 found/.test(diag) && /Key saved/.test(diag) && /Terminal: found/.test(diag) && !/positions table|\(\)|hub\.the5ers\.com\)/.test(diag) && /last live data/.test(diag), 'connection check all green: ' + diag);
  t.check(!(await page.$('#extBox details.extguide')), 'install guide hidden once the extension is set up (1.0.56)');
  // live updates (1.0.55 / ext 1.0.6): the terminal is in the background; change its numbers, the site should follow within seconds
  const t0 = Date.now();
  await term.evaluate(() => { const v = [...document.querySelectorAll('.f')].find((f) => /Equity/.test(f.textContent)).querySelector('.v'); v.textContent = '10,123.45'; });
  await page.waitForFunction(() => /\$10,123\.45/.test(document.getElementById('extBox').textContent), null, { timeout: 20000 }).catch(() => {});
  const dt = Date.now() - t0;
  t.check(/\$10,123\.45/.test(await page.textContent('#extBox')) && dt < 8000, 'change in a background terminal tab shows on the site in ' + dt + ' ms (no reload)');
  await page.locator('#extBox').scrollIntoViewIfNeeded(); await t.shot('ext-e2e');
  // 1.0.61 (Al): close the terminal tab -> the site turns red right away ("The5ers terminal closed")
  const t1 = Date.now();
  await term.close();
  await page.waitForFunction(() => /The5ers terminal closed/.test(document.getElementById('extBox').textContent), null, { timeout: 15000 }).catch(() => {});
  const red = await page.evaluate(() => { const e = document.querySelector('#extBox .lvup'); return e ? e.className + ' ' + getComputedStyle(e).color + ' | ' + e.textContent : ''; });
  t.check(/stale/.test(red) && /rgb\(210, 66, 59\)/.test(red) && /The5ers terminal closed · last update/.test(red), 'closing the terminal tab turns it red in ' + (Date.now() - t1) + ' ms: ' + red.slice(0, 140));
  await page.locator('#extBox').scrollIntoViewIfNeeded(); await t.shot('ext-closed');
};
