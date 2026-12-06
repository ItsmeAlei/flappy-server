// Inbox for live trade results + chat clearing after 24 hours (1.0.22).
//   CHAT_TTL_HOURS=0.0006 node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-inbox.js
module.exports = async (page, t) => {
  page.on('dialog', (d) => d.accept());
  if (!t.signedIn) { await page.waitForTimeout(3500); t.check(await page.isHidden('#inboxBtn'), 'signed out: no inbox button');
    const st = await page.evaluate(() => fetch('/api/inbox').then((r) => r.status)); t.check(st === 401, 'server refuses signed-out inbox (401)'); return; }
  await page.waitForSelector('#inboxBtn:not([hidden])', { timeout: 8000 });
  t.check(true, 'inbox button shows when signed in');
  const r = await page.evaluate(async () => {
    const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.json());
    const a = await post('/api/trades', { pair: 'EURUSD', dir: 'long', entry: 1.1, stop: 1.09, target: 1.12, mode: 'live' });
    const s = await post('/api/trades', { pair: 'GBPUSD', dir: 'short', entry: 1.3, mode: 'sim' });
    await post('/api/trades/' + a.trade.id, { result: 'win', exit: 1.12, pnl: 200 });
    await post('/api/trades/' + s.trade.id, { result: 'loss', pnl: -100 });
    await post('/api/trades/' + a.trade.id, { result: 'win' }); // no duplicate
    return fetch('/api/inbox').then((x) => x.json());
  });
  t.check(r.msgs.length === 1 && /EURUSD buy won \+\$200/.test(r.msgs[0].title) && r.unread === 1, 'one message for the live win, none for the sim loss: ' + JSON.stringify(r.msgs.map((m) => m.title)));
  await page.evaluate(() => window.__inboxLoad());
  await page.waitForFunction(() => !document.getElementById('inboxN').hidden, null, { timeout: 5000 });
  t.check((await page.textContent('#inboxN')) === '1', 'unread badge shows 1');
  await page.click('#inboxBtn'); await page.waitForSelector('#inbox:not([hidden]) .ibm');
  t.check(/EURUSD buy won/.test(await page.textContent('#inboxMsgs')) && (await page.textContent('#inbox .wl')) === 'W', 'inbox shows a green W message');
  await t.shot('inbox');
  await page.waitForFunction(() => document.getElementById('inboxN').hidden, null, { timeout: 5000 });
  t.check(true, 'opening marks messages read');
  await page.click('#inbox .ibx'); await page.waitForTimeout(400);
  t.check((await page.evaluate(() => fetch('/api/inbox').then((x) => x.json()))).msgs.length === 0, 'delete removes it on the server');
  await page.click('#inboxX');
  // chat clears after CHAT_TTL_HOURS (test sets about 2 seconds)
  const c = await page.evaluate(async () => {
    await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hello ttl' }) });
    const a = await fetch('/api/chat?since=0').then((x) => x.json());
    await new Promise((ok) => setTimeout(ok, 3000));
    const b = await fetch('/api/chat?since=0').then((x) => x.json());
    return { before: a.msgs.length, after: b.msgs.length, ttl: b.ttlHours };
  });
  t.check(c.before >= 1 && c.after === 0, 'chat messages clear after the time limit ' + JSON.stringify(c));
  t.check(/clear automatically after 24 hours/.test(await page.textContent('#chatNote')), 'chat note says messages clear after 24 hours');
};
