// MT5 bridge (1.0.23): Menu > MT5, a fake EA in the page checks in, an order goes through it, the close reaches the inbox.
//   MT5_KEY=<40 chars> MT5_ALLOW=tester@example.com node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-mt5.js   (run --only phone and --only pc separately: they share one server and EA state)
module.exports = async (page, t) => {
  page.on('dialog', (d) => d.accept());
  const key = process.env.MT5_KEY;
  const open = async () => { await page.evaluate(() => window.scrollTo(0, 0)); await page.click('#appMenu summary'); await page.click('#menuNow'); await page.click('#menuMt5'); await page.waitForSelector('#towPop:not([hidden])'); };
  if (!t.signedIn) {
    await open(); await page.waitForFunction(() => /Sign in/.test(document.getElementById('towBody').textContent), null, { timeout: 8000 });
    t.check(true, 'signed out: asks to sign in');
    const st = await page.evaluate(() => fetch('/api/mt5/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT5-Key': 'wrong-wrong-wrong-wrong-wrong-wrong-wrong!' }, body: '{}' }).then((r) => r.status));
    t.check(st === 401, 'EA with a wrong key is refused (401)');
    t.check(await page.evaluate(() => fetch('/mt5/AleiappsBridge.mq5').then((r) => r.text()).then((x) => /WebRequest/.test(x))), 'EA file downloads');
    return;
  }
  await open();
  await page.waitForFunction(() => /Offline/.test(document.getElementById('towBody').textContent), null, { timeout: 8000 });
  t.check(true, 'shows Offline before the EA checks in');
  await t.shot('mt5-offline');
  // EA running but MT5 not logged in (login 0), with the PC clock 17 s ahead: no negative time, clear warning
  await page.evaluate((key) => fetch('/api/mt5/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT5-Key': key }, body: JSON.stringify({ v: 1, account: { login: '0', balance: 0, equity: 0 }, positions: [] }) }), key);
  await page.waitForFunction(() => /logged into a trading account/.test(document.getElementById('towBody').textContent), null, { timeout: 8000 });
  t.check(!/-\d+s ago/.test(await page.textContent('#towBody')), 'login 0: warning shown, no negative check-in time');
  await t.shot('mt5-no-login');
  // fake EA: same protocol as tools/mt5/AleiappsBridge.mq5
  await page.evaluate((key) => {
    const ea = window.__ea = { positions: [], deals: [], results: [], want: [], cmds: [] };
    const tick = async () => {
      const quotes = {}; ea.want.forEach((p) => { quotes[p] = p === 'EURUSD' ? { bid: 1.1, ask: 1.1001 } : p === 'NZDCHF' ? { err: 'no symbol' } : { bid: 1.3, ask: 1.3002 }; });
      const body = { v: 1, ver: 4, account: { login: '5550001', server: 'Demo-Server', company: 'Test Broker', currency: 'USD', demo: true, balance: 100000, equity: 100000 + ea.positions.reduce((a, p) => a + p.profit, 0), profit: ea.positions.reduce((a, p) => a + p.profit, 0), today: 0 },
        positions: ea.positions, quotes, deals: ea.deals, results: ea.results };
      const r = await fetch('/api/mt5/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT5-Key': key }, body: JSON.stringify(body) });
      const txt = await r.text();
      txt.split('\n').forEach((l) => { const f = l.split('|');
        if (f[0] === 'WANT') ea.want = f[1].split(',');
        if (f[0] === 'CMD') { ea.cmds.push(l); const tk = String(777 + ea.positions.length + ea.deals.length); ea.positions.push({ ticket: tk, symbol: f[3] + '.r', type: f[2], volume: +f[4], open: f[3] === 'GBPUSD' ? 1.3 : 1.1001, sl: +f[5], tp: +f[6], profit: 12.5, time: Math.floor(Date.now() / 1000) });
          ea.results.push({ id: f[1], ok: true, order: '9001', position: tk, price: f[3] === 'GBPUSD' ? 1.3 : 1.1001 }); }
        if (f[0] === 'MODIFY') { ea.cmds.push(l); const p = ea.positions.find((x) => x.ticket === f[2]); if (p) { p.sl = +f[3]; p.tp = +f[4]; } ea.results.push({ id: f[1], ok: !!p, position: f[2], error: p ? '' : 'position not found' }); }
        if (f[0] === 'CLOSE') { ea.cmds.push(l); const i = ea.positions.findIndex((x) => x.ticket === f[2]); if (i > -1) ea.positions.splice(i, 1); ea.results.push({ id: f[1], ok: i > -1, position: f[2], price: 1.1003 }); } });
    };
    ea.timer = setInterval(tick, 700); tick();
  }, key);
  await page.waitForFunction(() => /Online/.test(document.getElementById('towBody').textContent) && /Test Broker/.test(document.getElementById('towBody').textContent), null, { timeout: 10000 });
  t.check(true, 'goes Online with the account once the EA checks in');
  t.check(/EA version 4/.test(await page.textContent('#towBody')) && !/the latest is/.test(await page.textContent('#towBody')), 'pop-up shows EA version 4, no update warning');
  const nq = await page.evaluate(() => fetch('/api/broker/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pair: 'NZDCHF', dir: 'long', stopPips: 30, targetPips: 60, riskPct: 0.5, account: 100000, rules: 'hs' }) }).then((r) => r.json()));
  t.check(/no symbol called NZDCHF/.test(nq.error || ''), 'EA reason reaches the error: ' + nq.error);
  const bs = await page.evaluate(() => fetch('/api/broker/status').then((r) => r.json()));
  t.check(bs.allowed && bs.name === 'MT5' && bs.account && bs.account.balance === 100000, 'site broker is MT5 while the EA is online: ' + JSON.stringify({ name: bs.name, err: bs.error }));
  const o = await page.evaluate(() => fetch('/api/broker/order', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: 'mt5test' + Date.now(), pair: 'EURUSD', dir: 'long', lots: 1, stop: 1.095, target: 1.11, account: 100000, rules: 'hs', confirm: true }) }).then(async (r) => ({ s: r.status, j: await r.json() })));
  t.check(o.s === 200 && o.j.trade && o.j.trade.broker && o.j.trade.broker.positionId === '777', 'order placed through the EA: ' + JSON.stringify(o).slice(0, 200));
  const cmd = await page.evaluate(() => window.__ea.cmds);
  t.check(cmd.length === 1 && /^CMD\|[^|]+\|buy\|EURUSD\|1\|1\.095\|1\.11$/.test(cmd[0]), 'EA got exactly one command: ' + cmd.join(' / '));
  await page.waitForFunction(() => /EURUSD Buy 1/.test(document.getElementById('towBody').textContent), null, { timeout: 8000 });
  t.check(true, 'pop-up lists the open position');
  await t.shot('mt5-online');
  // pop-up floats and can be dragged by its title; the page behind stays clickable
  const bg = await page.evaluate(() => getComputedStyle(document.getElementById('towPop')).pointerEvents);
  const hb = await page.locator('#towH').boundingBox();
  await page.mouse.move(hb.x + 30, hb.y + 10); await page.mouse.down(); await page.mouse.move(hb.x + 30, hb.y + 90, { steps: 5 }); await page.mouse.up();
  const tr = await page.evaluate(() => document.querySelector('#towPop .mbox').style.transform);
  t.check(bg === 'none' && /translate\(0px, ?80px\)|translate\(-?\d+px, ?\d+px\)/.test(tr) && !/, ?0px\)/.test(tr), 'MT5 pop-up drags by its title, page stays usable: ' + bg + ' ' + tr);
  // manual order ticket: Sell GBPUSD, 20 pip stop, 40 pip target, 0.5% risk of $100,000 -> 2.5 lots
  await page.click('#towBody [data-newor]'); await page.waitForSelector('#otModal:not([hidden])');
  await page.selectOption('#otPair', 'GBPUSD'); await page.click('#otSell'); await page.fill('#otSL', '20'); await page.fill('#otTP', '40'); await page.selectOption('#otRisk', '0.5');
  await t.shot('mt5-ticket');
  await page.click('#otRec'); await page.waitForFunction(() => /Best trade this week|No setup/.test(document.getElementById('otMsg').textContent), null, { timeout: 30000 });
  const rec = await page.evaluate(() => ({ m: document.getElementById('otMsg').textContent, p: document.getElementById('otPair').value, sl: document.getElementById('otSL').value }));
  t.check(/No setup/.test(rec.m) || (rec.m.indexOf(rec.p) > -1 && +rec.sl >= 5), 'Recommendation fills the ticket: ' + rec.m.slice(0, 120) + ' | SL ' + rec.sl);
  await page.waitForFunction(() => /Duration:/.test(document.getElementById('otMsg').textContent) || /No setup/.test(document.getElementById('otMsg').textContent), null, { timeout: 30000 });
  t.check(/Win chance \d+% \(\d+ of \d+/.test(await page.textContent('#otMsg')) || /No setup/.test(await page.textContent('#otMsg')), 'recommendation shows win chance and duration: ' + (await page.textContent('#otMsg')).slice(-200));
  await page.click('#otGo'); await page.waitForSelector('#tlModal:not([hidden])', { timeout: 10000 });
  t.check(/Win chance/.test(await page.textContent('#tlNote')), 'order review repeats win chance and duration');
  await t.shot('mt5-review-rec');
  await page.click('#tlCancel'); await page.click('#towBody [data-newor]'); await page.waitForSelector('#otModal:not([hidden])');
  await t.shot('mt5-recommend');
  await page.mouse.click(5, 5); await page.waitForTimeout(200);
  t.check(await page.isHidden('#otModal'), 'tapping outside closes New order');
  await page.click('#towBody [data-newor]'); await page.waitForSelector('#otModal:not([hidden])');
  await page.selectOption('#otPair', 'GBPUSD'); await page.click('#otSell'); await page.fill('#otSL', '20'); await page.fill('#otTP', '40'); await page.selectOption('#otRisk', '0.5');
  await page.click('#otGo'); await page.waitForSelector('#tlModal:not([hidden])', { timeout: 10000 });
  const dl = await page.textContent('#tlDl');
  t.check(/Sell/.test(dl) && /2\.5 lots/.test(dl) && /20 pips/.test(dl) && /40 pips/.test(dl), 'ticket review: ' + dl.replace(/\s+/g, ' ').slice(0, 160));
  await page.click('#tlSend'); await page.waitForFunction(() => { const x = document.getElementById('tlMsg').textContent; return x && !/Sending/.test(x); }, null, { timeout: 25000 });
  t.check(/Filled/.test(await page.textContent('#tlMsg')), 'ticket order filled: ' + (await page.textContent('#tlMsg')).slice(0, 120));
  await page.click('#tlCancel');
  const c2 = await page.evaluate(() => window.__ea.cmds.slice(-1)[0]);
  t.check(/^CMD\|[^|]+\|sell\|GBPUSD\|2\.5\|1\.302\|1\.296$/.test(c2), 'EA got the ticket order: ' + c2);
  // edit the first trade's stop, then close it, both from the pop-up
  await page.waitForSelector('#towBody [data-edit="777"]', { timeout: 8000 });
  await page.click('#towBody [data-edit="777"]'); await page.waitForSelector('#pmModal:not([hidden])');
  await page.fill('#pmSL', '1.096'); await page.click('#pmGo');
  await page.waitForFunction(() => document.getElementById('pmModal').hidden, null, { timeout: 25000 });
  t.check(await page.evaluate(() => window.__ea.cmds.some((l) => /^MODIFY\|[^|]+\|777\|1\.096\|1\.11$/.test(l))), 'EA got MODIFY for the stop');
  const far = await page.evaluate(() => fetch('/api/broker/modify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ positionId: '777', stop: 1.05, target: 1.11, account: 100000 }) }).then((r) => r.json()));
  t.check(/more than 1%/.test(far.error || ''), 'stop that risks over 1% is refused: ' + far.error);
  // 1.0.130 Aggressive risk model: real orders may size up to 1.5%, otherwise still capped at 1%
  const pv = (body) => page.evaluate((b) => fetch('/api/broker/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json()), body);
  const pb = { pair: 'EURUSD', dir: 'long', stopPips: 20, targetPips: 40, riskPct: 1.5, account: 100000, rules: 'hs' };
  const capd = await pv(pb), ag = await pv(Object.assign({ riskModel: 'aggr' }, pb));
  t.check(capd.risk > 900 && capd.risk <= 1000 && ag.risk > 1400 && ag.risk <= 1500, 'preview: 1.5% capped at 1% unless Aggressive: ' + capd.risk + ' / ' + ag.risk);
  const farA = await page.evaluate(() => fetch('/api/broker/modify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ positionId: '777', stop: 1.05, target: 1.11, account: 100000, riskModel: 'aggr' }) }).then((r) => r.json()));
  t.check(/more than 1\.5%/.test(farA.error || ''), 'Aggressive edit names the 1.5% cap: ' + farA.error);
  await page.click('#towBody [data-close="778"]');
  await page.waitForFunction(() => window.__ea.cmds.some((l) => /^CLOSE\|[^|]+\|778$/.test(l)), null, { timeout: 25000 });
  t.check(true, 'Close sends CLOSE to the EA');
  // the trade hits its target in MT5: position gone, close deal reported -> journal + inbox
  await page.evaluate(() => { const ea = window.__ea; ea.positions = []; ea.deals = [{ pos: '777', price: 1.11, net: 999.5, time: Math.floor(Date.now() / 1000) }]; });
  await page.waitForTimeout(6500);
  await page.evaluate(() => fetch('/api/broker/status').then((r) => r.json()));
  const ib = await page.evaluate(() => fetch('/api/inbox').then((r) => r.json()));
  t.check(ib.msgs.length >= 1 && /EURUSD buy won \+\$999\.5/.test(ib.msgs[0].title) && /Closed on MT5/.test(ib.msgs[0].text), 'close reached the inbox: ' + JSON.stringify(ib.msgs.map((m) => m.title)));
  // MT5 (demo) as the prop firm: size = live MT5 balance, no loss limits, orders checked against the real balance
  await page.click('#towX').catch(() => {});
  await page.evaluate(() => document.getElementById('bkRefresh').click());
  await page.waitForTimeout(800); await page.selectOption('#firm', 'mt5'); await page.waitForTimeout(300);
  const md = await page.evaluate(() => ({ acct: document.getElementById('account').value, opt: document.getElementById('account').selectedOptions[0].textContent, rules: document.getElementById('rules').value, line: document.getElementById('rulesLine').textContent, note: document.getElementById('firmNote').textContent }));
  t.check(md.acct === '100000' && /MT5 balance/.test(md.opt) && md.rules === 'md' && /Max loss none/.test(md.line) && /Connected: .*#5550001/.test(md.note), 'MT5 (demo): size from MT5 balance, no limits: ' + JSON.stringify(md));
  await t.shot('mt5-demo-firm');
  await page.selectOption('#rules', 'mdp'); await page.waitForTimeout(200);
  t.check(/Daily 5% · Max loss 10%/.test(await page.textContent('#rulesLine')), 'practice rules option shows 5% / 10%');
  await page.selectOption('#rules', 'md');
  await page.waitForTimeout(61000 - 0); // per-pair 1-minute duplicate rule
  const mo = await page.evaluate(() => fetch('/api/broker/order', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: 'mt5demo' + Date.now(), pair: 'GBPUSD', dir: 'short', lots: 2, stop: 1.304, target: 1.296, account: 5000, rules: 'md', confirm: true }) }).then(async (r) => ({ s: r.status, j: await r.json() })));
  t.check(mo.s === 200 && mo.j.trade && mo.j.trade.account === 100000, 'MT5 (demo) order uses the real MT5 balance, not the size sent: ' + JSON.stringify(mo).slice(0, 220));
  await page.evaluate(() => clearInterval(window.__ea.timer));
  await page.waitForTimeout(16000);
  const off = await page.evaluate(() => fetch('/api/broker/order', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce: 'mt5off' + Date.now(), pair: 'USDJPY', dir: 'long', lots: 1, stop: 150, target: 152, account: 100000, rules: 'md', confirm: true }) }).then((r) => r.json()));
  t.check(/needs MT5 online/.test(off.error || ''), 'MT5 (demo) order refused while the EA is offline: ' + off.error);
  await page.evaluate(() => document.getElementById('bkRefresh').click()); await page.waitForTimeout(500);
  const ofn = await page.evaluate(() => ({ acct: document.getElementById('account').value, note: document.getElementById('firmNote').textContent }));
  t.check(ofn.acct === '100000' && /last known balance/.test(ofn.note), 'EA offline: keeps last known balance: ' + JSON.stringify(ofn));
};
