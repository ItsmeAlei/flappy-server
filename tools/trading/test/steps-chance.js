// "?% chance of succeeding" next to Open The5ers terminal (1.0.132).
//   node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-chance.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  // 1.0.134: on the live site the currency table (Frankfurter) never answered, so GBPJPY had no $ value and the chance stayed "…%". Make it hang here too.
  await page.context().route(/api\.frankfurter\.dev/, () => {});
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^fxall|^hc:/.test(k)) localStorage.removeItem(k); });
  await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'tradingview', acctNo: '60017' }] }) }));
  const key = await page.evaluate(() => fetch('/api/live/key', { method: 'POST' }).then((r) => r.json()).then((j) => j.key));
  const snap = { account: '60017', balance: '10096.34', equity: '10111.21', pnl: '14.87', ver: '1.0.6', positions: [
    { symbol: 'GBPJPY', side: 'Buy', qty: '0.15', entry: '210.266', profit: '0.00', stop: '209.99', target: '211.076' },
    { symbol: 'GBPJPY', side: 'Buy', qty: '0.15', entry: '210.268', profit: '-0.19', stop: '209.99', target: '211.076' },
    { symbol: 'GBPJPY', side: 'Buy', qty: '0.15', entry: '210.279', profit: '-1.21', stop: '209.99', target: '211.076' },
    { symbol: 'USDJPY', side: 'Buy', qty: '0.1', entry: '160.903', profit: '17.87', stop: '159.796', target: '162.056' }] };
  await page.evaluate(([k, s]) => fetch('/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(s) }), [key, snap]);
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; });
  await page.click('#menuAcc');
  await page.waitForFunction(() => { const e = document.querySelector('#accBody .lvchance'); return e && /\d+%\s*chance of succeeding/.test(e.textContent); }, null, { timeout: 20000 });
  const tx = await page.textContent('#accBody .lvchance');
  const tip = await page.getAttribute('#accBody .lvchance', 'title');
  const pct = +tx.match(/(\d+)%/)[1];
  t.check(pct > 5 && pct < 60, 'combined chance looks sane: ' + tx + ' | ' + tip);
  t.check(/GBPJPY Buy \d+%/.test(tip) && /USDJPY Buy \d+%/.test(tip), 'tooltip lists each trade');
  const box = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  const term = await box('#accBody [data-term]'), ch = await box('#accBody .lvchance');
  if (t.device === 'pc') t.check(ch.x > term.x + term.width - 2 && Math.abs((ch.y + ch.height / 2) - (term.y + term.height / 2)) < 12, 'sits to the right of Open The5ers terminal');
  if (t.device === 'phone') t.check(ch.x + ch.width <= 390 && ch.x >= 0, 'fully on screen on the phone');
  await page.waitForFunction(() => /SL 209\.99 \(-\$[\d.,]+\) · TP 211\.076 \(\+\$[\d.,]+\)/.test(document.querySelector('#accBody .accpos').textContent), null, { timeout: 15000 });
  const line = await page.textContent('#accBody .accpos > div');
  t.check(/GBPJPY Buy 0\.15 1:2\.9 @ 210\.266 · SL 209\.99 \(-\$\d+\.\d\d\) · TP 211\.076 \(\+\$\d+\.\d\d\)/.test(line), 'SL/TP price + money in brackets, reward to risk next to size: ' + line);
  t.check(/ · now \$0\.00/.test(line), 'current P/L labelled now');
  await t.shot('chance');
  await page.click('#accX');
  await page.selectOption('#nav', 'live');
  await page.waitForSelector('#lvAccts .lvcard', { timeout: 15000 }).catch(() => {}); t.check(!!(await page.$('#lvAccts .lvcard')), 'live card rendered'); await page.waitForSelector('#lvAccts .lvchance', { timeout: 5000 });
  t.check(true, 'also on the Live Trading account card');
  await page.waitForFunction(() => /SL 209\.99 \(-\$/.test(document.querySelector('#lvAccts .accpos').textContent), null, { timeout: 15000 });
  t.check(true, 'Live Trading lines show SL/TP money too');
  await t.shot('chance-live');
  // drag Active accounts by its title (1.0.134)
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; });
  await page.click('#menuAcc');
  const hb = await box('#accH'), b0 = await box('#accPop .mbox');
  await page.mouse.move(hb.x + 40, hb.y + hb.height / 2); await page.mouse.down();
  await page.mouse.move(hb.x + 40 - 30, hb.y + hb.height / 2 + 60, { steps: 5 }); await page.mouse.up();
  const b1 = await box('#accPop .mbox');
  t.check(Math.abs(b1.y - b0.y - 60) < 3 && (t.device === 'phone' ? b1.x >= 3 && b1.x <= b0.x : Math.abs(b1.x - b0.x + 30) < 3), 'Active accounts pop-up drags by its title: moved ' + Math.round(b1.x - b0.x) + ',' + Math.round(b1.y - b0.y));
  await page.click('#accX');
  await page.evaluate(() => { document.getElementById('appMenu').open = true; });
  await page.click('#menuAcc');
  const b2 = await box('#accPop .mbox');
  t.check(Math.abs(b2.y - b1.y) < 3 && Math.abs(b2.x - b1.x) < 3, 'keeps its spot when opened again');
  const hb2 = await box('#accH'); await page.mouse.move(hb2.x + 20, hb2.y + hb2.height / 2); await page.mouse.down(); await page.mouse.move(-500, -500, { steps: 4 }); await page.mouse.up();
  const b3 = await box('#accPop .mbox');
  t.check(b3.x >= 3 && b3.y >= 3, 'stays on screen when dragged off the edge: ' + Math.round(b3.x) + ',' + Math.round(b3.y));
  await t.shot('acc-dragged');
};
