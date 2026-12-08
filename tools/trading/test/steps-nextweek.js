// Simulator: Next trade of the week + Reset balance (was New session) (1.0.17).
// node tools/trading/test/run.js --steps tools/trading/test/steps-nextweek.js
module.exports = async (page, t) => {
  page.on('dialog', (d) => d.accept());
  await page.selectOption('#major', { index: 1 });
  const per = await page.$$eval('#simPeriod option', (o) => o.map((x) => x.value));
  await page.selectOption('#simPeriod', per.includes('1y') ? '1y' : per[per.length - 1]);
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(800);
  // open a trade first: the button must close it after the confirm
  await page.click('#simSell');
  const d0 = await page.textContent('#simInfo');
  await page.locator('#simNextWk').scrollIntoViewIfNeeded(); await page.click('#simNextWk');
  await page.waitForFunction(() => /Trade of the week for|no trade was opened/.test(document.getElementById('simMsg').textContent), null, { timeout: 30000 });
  const msg = await page.textContent('#simMsg');
  t.check(/Trade of the week for [A-Z][a-z]{2} \d+ to/.test(msg), 'opened next week\'s trade: ' + msg.slice(0, 160));
  t.check(/Trade of the week/.test(await page.textContent('#simElapsed')) || !(await page.isHidden('#simElapsed')), 'a trade is open (time in trade shows)');
  const stats = await page.textContent('#simStats');
  t.check(/Mon/.test(await page.evaluate(() => { const s = document.getElementById('simStats').textContent; const m = s.match(/\d{4}-\d\d-\d\d \d\d:\d\d/); return m ? new Date(m[0].replace(' ', 'T') + 'Z').toUTCString() : ''; })), 'replay clock is on a Monday');
  t.log('stats: ' + stats.replace(/\s+/g, ' ').slice(0, 200) + ' | before: ' + d0.replace(/\s+/g, ' ').slice(0, 80));
  await page.locator('#simChart').scrollIntoViewIfNeeded(); await t.shot('next-trade-of-week');
  // close it, then Reset balance keeps the session
  await page.click('#simClose');
  const pair = (await page.textContent('#simInfo')).slice(0, 40);
  t.check((await page.textContent('#simNew')).trim() === 'Reset balance', 'New session button now says Reset balance');
  await page.locator('#simNew').scrollIntoViewIfNeeded(); await page.click('#simNew'); await page.waitForTimeout(300);
  t.check(/Balance reset to \$/.test(await page.textContent('#simMsg')), 'balance reset');
  t.check(!(await page.isHidden('#simBox')) && (await page.textContent('#simInfo')).slice(0, 40) === pair, 'session, pair and date kept');
  t.check(!(await page.$('#simReset')), 'only one Reset balance button');
};
