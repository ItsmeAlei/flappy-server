// Trade prospects (1.0.72): both tabs list ranked ideas with a W/L/open badge, Major/Minor label and one description line.
module.exports = async (page, t) => {
  await page.click('#appMenu summary'); await page.click('#menuProsp');
  await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  const n = await page.$$eval('#towBody .prow', (e) => e.length);
  t.check(n >= 3, 'lists several prospects: ' + n);
  t.check(/Trade prospects/.test(await page.textContent('#towH')), 'title');
  t.check(await page.$$eval('#towBody .prow', (e) => e.every((x) => x.querySelector('.wl'))), 'every this-week row has a badge');
  t.check(/(Major|Minor) pair/.test(await page.textContent('#towBody .prow .pn')), 'major/minor label');
  t.check(/at 1% risk/.test(await page.textContent('#towBody .prow .pd')), 'description: ' + (await page.textContent('#towBody .prow .pd')));
  const d2 = await page.textContent('#towBody .prow .pd2');
  t.check(/Taken \w{3} \d{1,2}:\d{2} [AP]M/.test(d2), 'day and time on its own line: ' + d2);
  await page.waitForFunction(() => /Lot size \d/.test(document.querySelector('#towBody .plot').textContent), null, { timeout: 15000 });
  t.check(true, 'lot size line: ' + (await page.textContent('#towBody .plot')));
  const tot = await page.textContent('#towBody .ptot');
  t.check(/^Would have made [+-]\$[\d,.]+ \([+-]\d+\.\d%\) on \$[\d,]+/.test(tot), 'total P&L line: ' + tot);
  const pn = await page.$$eval('#towBody .prow .pnlr:not(.pnlc)', (e) => e.map((x) => x.textContent));
  t.check(pn.length > 0 && pn.every((x) => /^-?\$[\d,.]+As of: \w{3}, \w{3} \d+, [\d:]+ [AP]M (\(daily close\)|\(live price [\d.]+\))$/.test(x)), 'open rows show P&L with As of: ' + pn[0]);
  await page.click('#towBody .prow .ph'); await page.waitForSelector('#tchartNums .tmoney', { timeout: 20000 });
  await page.waitForFunction(() => /if hit/.test((document.getElementById('tcStopM') || {}).textContent || ''), null, { timeout: 15000 });
  const sm = await page.textContent('#tcStopM'), tp = await page.textContent('#tcTpM');
  t.check(/^-\$[\d,.]+ \(-?1\.00%\) if hit$/.test(sm) && /^\$[\d,.]+ \(\+?1\.00%\) if hit$/.test(tp), 'stop/target money at 1% of the account: ' + sm + ' / ' + tp);
  await t.shot('tchart-money');
  await page.click('#tchartX').catch(() => page.keyboard.press('Escape')); await page.waitForTimeout(300);
  if (!(await page.isVisible('#towBody .prow'))) { await page.click('#appMenu summary'); await page.click('#menuProsp'); await page.waitForSelector('#towBody .prow'); }
  await page.click('#towBody .prow .pq');
  await page.waitForSelector('#towBody .pback');
  const why = await page.textContent('#towBody');
  t.check(/Strategy: /.test(why) && /How the % is worked out/.test(why) && /\d+ of \d+ = \d+%/.test(why) && (await page.$$eval('#towBody .phist div', (e) => e.length)) > 5, 'why pop-up: ' + why.slice(0, 160));
  await page.click('#towBody .pback'); await page.waitForSelector('#towBody .prow');
  {
    const ci = await page.$$eval('#towBody .prow', (e) => e.findIndex((x) => x.querySelector('.wl.w,.wl.l')));
    if (ci >= 0) {
      await page.click('#towBody .prow:nth-child(' + (ci + 1) + ') .pq');
      await page.waitForSelector('#towBody .pwhy');
      await page.waitForFunction(() => !/Checking the price/.test(document.querySelector('#towBody .pwhy').textContent), null, { timeout: 15000 });
      const wy = await page.textContent('#towBody .pwhy');
      t.check(/Why it (won|lost)/.test(wy) && /(Target|Stop) hit/.test(wy) && /on \w{3} \d{4}-\d\d-\d\d/.test(wy), 'closed row explains result: ' + wy.slice(0, 200));
      await page.click('#towBody .pback'); await page.waitForSelector('#towBody .prow');
    } else console.log('(no closed row to check)');
  }
  // the account picker sits on its own row under the two tab buttons and stays inside the pop-up
  const bx = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const p = r('#towPop .mbox'); return { tabs: r('#towBody .ptabs'), sel: r('#towBody .psz'), pop: p, b: [...document.querySelectorAll('#towBody .ptabs button')].map((x) => x.getBoundingClientRect()) }; });
  t.check(bx.sel.top >= bx.tabs.bottom - 1, 'picker below the buttons');
  t.check(bx.sel.right <= bx.pop.right && bx.sel.left >= bx.pop.left, 'picker inside pop-up');
  t.check(bx.b[0].width > 100 && bx.b[1].width > 100, 'tab buttons stay wide: ' + bx.b.map((x) => Math.round(x.width)).join(','));
  await t.shot('prospects');
  const r0 = await page.textContent('#towBody .pd');
  const opts = await page.$$eval('#towBody .psz option', (o) => o.map((x) => x.value));
  t.check(opts.length >= 2, 'account sizes offered: ' + opts.join(','));
  await page.selectOption('#towBody .psz', opts[0]);
  await page.waitForFunction((b) => document.querySelector('#towBody .pd') && document.querySelector('#towBody .pd').textContent !== b, r0, { timeout: 20000 });
  t.check((await page.textContent('#towBody .pd')) !== r0, 'result follows account size');
  await page.click('#towBody .ptabs button[data-w=last]');
  await page.waitForFunction(() => /last week/.test(document.querySelector('#towBody .advice-week') ? document.querySelector('#towBody .advice-week').textContent : ''), null, { timeout: 20000 });
  const wl = await page.$$eval('#towBody .prow .wl', (e) => e.map((x) => x.textContent));
  t.check(wl.length >= 3 && wl.some((x) => x === 'W' || x === 'L'), 'last week rows have W/L: ' + wl.slice(0, 6).join(','));
  await page.selectOption('#towBody .pflt', 'major');
  await page.waitForFunction(() => document.querySelector('#towBody .pflt').value === 'major', null, { timeout: 20000 });
  await page.waitForTimeout(300);
  const lab = await page.$$eval('#towBody .prow .pn small', (e) => e.map((x) => x.textContent));
  t.check(lab.length >= 1 && lab.every((x) => /Major/.test(x)), 'major filter keeps only majors: ' + lab.length);
  await page.selectOption('#towBody .pflt', 'minor');
  await page.waitForFunction(() => document.querySelector('#towBody .pflt').value === 'minor', null, { timeout: 20000 });
  await page.waitForTimeout(300);
  const lab2 = await page.$$eval('#towBody .prow .pn small', (e) => e.map((x) => x.textContent));
  t.check(lab2.length >= 1 && lab2.every((x) => /Minor/.test(x)), 'minor filter keeps only minors: ' + lab2.length);
  const wr = await page.textContent('#towBody .pwr');
  const nW = await page.$$eval('#towBody .prow .wl.w', (e) => e.length), nL = await page.$$eval('#towBody .prow .wl.l', (e) => e.length);
  t.check(nW + nL === 0 ? /–/.test(wr) : wr.includes(Math.round(nW / (nW + nL) * 100) + '%') && wr.includes(nW + 'W ' + nL + 'L'), 'win rate matches shown rows: ' + wr);
  await t.shot('prospects-last');
  await page.click('#towBody .prow');
  t.check(await page.$eval('#towPop', (e) => e.hidden), 'pop-up closes on tap');
};
