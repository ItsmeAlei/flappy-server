// Active accounts (1.0.58): SIM Open works from any view (Al's bug: it did nothing from Live Trading), no "MT5 MT5" label,
// outlined SIM cards, open-trade warning shown under the tapped card, and a separate Demo accounts section for a demo MT5.
//   MT5_KEY=<40 chars> MT5_ALLOW=tester@example.com node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-acctopen.js
module.exports = async (page, t) => {
  const openAcc = async () => { await page.mouse.move(2, 2); await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; }); await page.click('#menuAcc'); await page.waitForTimeout(300); };
  const simRow = async (re) => { const r = await page.$$eval('#accBody .accrow.accsim > div > b', (b) => b.map((x) => x.textContent)); return r.findIndex((x) => re.test(x)); };
  await page.selectOption('#firm', 'mt5'); await page.waitForTimeout(300);
  await page.selectOption('#major', { index: 2 });
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(1500);
  for (const v of ['live', 'journal']) {
    await page.evaluate((v) => { location.hash = v; }, v); await page.waitForTimeout(800);
    await openAcc();
    const tx = await page.textContent('#accBody');
    t.check(/SIM MT5 demo · \$10,000/.test(tx) && !/MT5 MT5/.test(tx), 'label is "MT5 demo", not "MT5 MT5 demo"');
    const bd = await page.$eval('#accBody .accrow.accsim', (e) => getComputedStyle(e).borderTopWidth + ' ' + getComputedStyle(e).borderTopStyle + ' ' + getComputedStyle(e).borderRadius);
    t.check(/^2px solid 12px/.test(bd), 'SIM card has an outline: ' + bd);
    if (v === 'live') await t.shot('acct-sim-outline');
    await page.click('#accBody .accrow.accsim [data-o="' + await simRow(/MT5/) + '"]'); await page.waitForTimeout(2500);
    const view = await page.evaluate(() => document.querySelector('main').dataset.view), y = await page.evaluate(() => document.getElementById('simChart').getBoundingClientRect().top);
    t.check(view === 'main' && await page.isVisible('#simChart') && y > -50 && y < 700, 'Open from ' + v + ' goes to the simulator: view ' + view + ' chart y ' + Math.round(y));
  }
  // open trade on another account: warning under the tapped card, in sight
  await page.selectOption('#firm', '5ers'); await page.waitForTimeout(300);
  await page.locator('#simStart').scrollIntoViewIfNeeded(); await page.click('#simStart'); await page.waitForTimeout(1500);
  await page.locator('#simSell').scrollIntoViewIfNeeded(); await page.click('#simSell'); await page.waitForTimeout(1200);
  await openAcc();
  await page.click('#accBody .accrow.accsim [data-o="' + await simRow(/MT5/) + '"]'); await page.waitForTimeout(500);
  const m = await page.evaluate(() => { const m = document.querySelector('#accBody .accrow .accmsg'); if (!m) return null; const r = m.getBoundingClientRect(); return { t: m.textContent, ok: r.top >= 0 && r.bottom <= innerHeight }; });
  t.check(m && /Close it first/.test(m.t) && m.ok, 'open-trade warning shows under the card, on screen: ' + JSON.stringify(m));
  await page.click('#accX');
  if (!t.signedIn || !process.env.MT5_KEY) return;
  // demo MT5 account -> Demo accounts section
  await page.evaluate((key) => {
    const tick = () => fetch('/api/mt5/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT5-Key': key }, body: JSON.stringify({ v: 1, ver: 4, account: { login: '116736532', server: 'MetaQuotes-Demo', company: 'MetaQuotes', demo: true, balance: 10000, equity: 10000, profit: 0 }, positions: [], quotes: {}, deals: [], results: [] }) });
    window.__eaT = setInterval(tick, 700); tick();
  }, process.env.MT5_KEY);
  await page.waitForTimeout(1500);
  await openAcc();
  await page.waitForFunction(() => /116736532/.test(document.getElementById('accBody').textContent), null, { timeout: 10000 });
  const heads = await page.$$eval('#accBody .acch', (h) => h.map((x) => x.textContent));
  const where = await page.evaluate(() => { const c = [...document.querySelectorAll('#accBody .accrow.live')].find((e) => /116736532/.test(e.textContent)); let p = c.previousElementSibling; while (p && !p.classList.contains('acch')) p = p.previousElementSibling; return p && p.textContent; });
  t.check(heads.join('|') === 'Live accounts|Demo accounts|Simulator' && where === 'Demo accounts', 'demo MT5 sits in its own Demo accounts section: ' + heads.join('|') + ' / ' + where);
  await t.shot('acct-demo');
  await page.evaluate(() => clearInterval(window.__eaT));
};
