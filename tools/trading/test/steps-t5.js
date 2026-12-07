// The5ers live pop-up (1.0.41): Menu > Trade now > Forex / The5ers, chart + live price from a fake EA, Buy with the confirm screen, Close.
//   MT5_KEY=<40 chars> MT5_ALLOW=tester@example.com node tools/trading/test/run.js --signed-in --only phone --steps tools/trading/test/steps-t5.js
module.exports = async (page, t) => {
  page.on('dialog', (d) => d.accept());
  const open = async () => { if (t.signedIn) await page.evaluate(() => fetch('/api/live/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accts: [{ firm: '5ers', program: 'hs', size: 10000, platform: 'mt5', acctNo: '26001234' }] }) })); await page.evaluate(() => window.scrollTo(0, 0)); await page.click('#appMenu summary'); await page.click('#menuNow'); await page.click('#menu5ers'); await page.waitForSelector('#t5Pop', { state: 'visible' }); };
  await open();
  if (!t.signedIn) { await page.waitForTimeout(1000); t.check(await page.isHidden('#t5Bridge'), 'signed out: no MT5 trading section'); return; }
  await page.waitForSelector('#t5Chart script[src*="embed-widget-advanced-chart"]', { state: 'attached', timeout: 15000 });
  t.check(true, 'Live Trading page opens with a chart for an MT5 account');
  await page.waitForFunction(() => /offline/i.test(document.getElementById('t5St').textContent), null, { timeout: 8000 });
  t.check(await page.isDisabled('#t5Buy'), 'MT5 offline: Buy disabled');
  await page.evaluate((key) => {
    const ea = window.__ea = { positions: [], results: [], want: [], cmds: [], server: 'FivePercentOnline-Real' };
    const tick = async () => {
      const quotes = {}; ea.want.forEach((p) => { quotes[p] = p === 'EURUSD' ? { bid: 1.1, ask: 1.1001 } : { bid: 1.3, ask: 1.3002 }; });
      const pr = ea.positions.reduce((a, p) => a + p.profit, 0);
      const body = { v: 1, ver: 4, account: { login: '26001234', server: ea.server, company: ea.company || 'The5ers', currency: 'USD', demo: false, balance: 10000, equity: 10000 + pr, profit: pr, today: 0 }, positions: ea.positions, quotes, deals: [], results: ea.results };
      const txt = await (await fetch('/api/mt5/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT5-Key': key }, body: JSON.stringify(body) })).text();
      txt.split('\n').forEach((l) => { const f = l.split('|');
        if (f[0] === 'WANT') ea.want = f[1].split(',');
        if (f[0] === 'CMD') { ea.cmds.push(l); const tk = String(880 + ea.cmds.length); ea.positions.push({ ticket: tk, symbol: f[3], type: f[2], volume: +f[4], open: 1.1001, sl: +f[5], tp: +f[6], profit: -4.2, time: Math.floor(Date.now() / 1000) }); ea.results.push({ id: f[1], ok: true, order: '9', position: tk, price: 1.1001 }); }
        if (f[0] === 'CLOSE') { ea.cmds.push(l); const i = ea.positions.findIndex((x) => x.ticket === f[2]); if (i > -1) ea.positions.splice(i, 1); ea.results.push({ id: f[1], ok: i > -1, position: f[2], price: 1.1003 }); } });
    };
    ea.timer = setInterval(tick, 700); tick();
  }, process.env.MT5_KEY);
  await page.waitForFunction(() => /LIVE #26001234/.test(document.getElementById('t5St').textContent), null, { timeout: 10000 });
  t.check(/Balance\$10,000\.00/.test(await page.textContent('#t5Acct')), 'account box shows balance: ' + await page.textContent('#t5Acct'));
  t.check(!(await page.isDisabled('#t5Buy')), 'The5ers account online: LIVE shown, Buy enabled');
  t.check(await page.isHidden('#t5Warn'), 'no warning for a The5ers server');
  await page.selectOption('#t5Pair', 'EURUSD');
  await page.waitForFunction(() => /Bid 1\.10000/.test(document.getElementById('t5Px').textContent), null, { timeout: 12000 });
  t.check(true, 'live bid/ask from MT5 shown above the chart');
  await t.shot('t5-live');
  await page.click('#t5Buy');
  await page.waitForSelector('#tlModal:not([hidden])', { timeout: 10000 });
  const dl = await page.textContent('#tlDl');
  t.check(/EURUSD/.test(dl) && /Buy/.test(dl) && /\$10,000/.test(dl), 'confirm screen shows pair, side and the The5ers size: ' + dl.slice(0, 160));
  const onTop = await page.evaluate(() => { const r = document.getElementById('tlSend').getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!(e && e.closest('#tlModal')); });
  t.check(onTop, 'confirm screen is above the pop-up');
  await page.click('#tlSend');
  await page.waitForFunction(() => /Filled|accepted/.test(document.getElementById('tlMsg').textContent), null, { timeout: 15000 }).catch(async () => { throw new Error('send: ' + await page.textContent('#tlMsg')); });
  const cmd = await page.evaluate(() => window.__ea.cmds[0]);
  t.check(/^CMD\|[^|]+\|buy\|EURUSD\|/.test(cmd), 'EA got the buy: ' + cmd);
  await page.click('#tlCancel');
  await page.waitForFunction(() => /EURUSD Buy/.test(document.getElementById('t5Pos').textContent), null, { timeout: 8000 });
  t.check(true, 'open trade listed in the pop-up');
  await t.shot('t5-open-trade');
  await page.click('#t5Pos [data-close]');
  await page.waitForFunction(() => window.__ea.cmds.some((c) => /^CLOSE/.test(c)), null, { timeout: 15000 });
  await page.waitForFunction(() => /None/.test(document.getElementById('t5Pos').textContent), null, { timeout: 8000 }).catch(async () => { throw new Error('after close: ' + await page.textContent('#t5Pos') + ' / ' + JSON.stringify(await page.evaluate(() => window.__ea.cmds))); });
  t.check(true, 'Close sends CLOSE to MT5 and the trade disappears');
  // a non-The5ers server gets a plain warning
  await page.evaluate(() => { window.__ea.server = 'MetaQuotes-Demo'; window.__ea.company = 'MetaQuotes'; });
  await page.waitForFunction(() => /doesn't look like The5ers/.test(document.getElementById('t5Warn').textContent), null, { timeout: 8000 }).catch(async () => { throw new Error('warn: ' + await page.textContent('#t5Warn')); });
  t.check(true, 'warns when MT5 is logged in to another server');
  await page.evaluate(() => clearInterval(window.__ea.timer));
  t.check((await page.inputValue('#nav')) === 'live' && /#live$/.test(page.url()), 'Live Trading is its own Go to page (#live)');
  await page.selectOption('#nav', 'journal');
  t.check(await page.isHidden('#t5Pop'), 'leaving Live Trading hides it');
  await page.selectOption('#nav', 'live'); await page.waitForTimeout(500);
  t.check(await page.isVisible('#t5Pop') && await page.isVisible('#t5Chart'), 'Go to > Live Trading opens it again with the chart');
};
