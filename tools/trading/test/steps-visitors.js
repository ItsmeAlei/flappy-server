// Visitors (1.0.63): footer "N unique visitors this month" for everyone; Menu > Visitors only for the owner (server-enforced).
//   node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-visitors.js                    (not the owner)
//   VISITORS_ADMINS=tester@example.com node tools/trading/test/run.js --signed-in --only pc (exact counts: one device per run) --steps tools/trading/test/steps-visitors.js
module.exports = async (page, t) => {
  await page.waitForSelector('#visFoot:not([hidden])', { timeout: 10000 }).catch(() => {});
  const foot = await page.textContent('#visFoot');
  t.check(/^\d[\d,]* unique visitors? this month$/.test(foot), 'footer count: ' + foot);
  const admin = !!process.env.VISITORS_ADMINS && t.signedIn;
  const st = await page.evaluate(() => fetch('/api/visitors').then((r) => r.status));
  await page.waitForTimeout(1200);
  const shown = await page.evaluate(() => !document.getElementById('visBtn').hidden);
  if (!admin) {
    t.check(st === (t.signedIn ? 403 : 401) && !shown, 'not the owner: server refuses (' + st + ') and no Visitors button');
    return;
  }
  t.check(st === 200 && shown, 'owner: Visitors button shows (' + st + ')');
  // a second, anonymous browser (no session cookie)
  await page.evaluate(() => fetch('/api/visit', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 'anonvisitor1234567890' }) }));
  // a visitor on aleiapps.com (its own count)
  const mr = await (await page.request.post(t.local + '/api/visit', { headers: { 'X-Forwarded-Host': 'aleiapps.com' }, data: { v: 'mainvisitor1234567890' } })).json();
  const mh = await (await page.request.get(t.local + '/', { headers: { 'X-Forwarded-Host': 'aleiapps.com' } })).text();
  t.check(mr.n === 1 && /unique visitors this month/.test(mh), 'aleiapps.com counts its own visitors this month: ' + JSON.stringify(mr));
  await page.evaluate(() => window.scrollTo(0, 0));
  const pos = await page.evaluate(() => { const a = document.getElementById('acct').getBoundingClientRect(), b = document.getElementById('visBtn').getBoundingClientRect(); return { dy: b.top - a.bottom, dx: b.right - a.right, inMenu: !!document.querySelector('#appMenu #visBtn') }; });
  t.check(!pos.inMenu && pos.dy >= -1 && pos.dy < 30 && Math.abs(pos.dx) < 40, 'Visitors button sits right under the account line: ' + JSON.stringify(pos));
  await t.shot('visitors-btn');
  await page.click('#visBtn');
  await page.waitForSelector('#visPop:not([hidden]) .visite', { timeout: 10000 });
  const tx = await page.textContent('#visBody');
  t.check(/^Month .*aleiapps\.com\s*1\s*unique visitors/.test(tx) && /trading\.aleiapps\.com/.test(tx) && /trading\.aleiapps\.com\s*2\s*unique visitors/.test(tx) && /1\s*signed in/.test(tx) && /1\s*anonymous/.test(tx), 'per-site numbers: ' + tx.slice(0, 200));
  t.check(/Test User/.test(tx) && /tester@example\.com/.test(tx), 'signed-in visitor listed with name and email');
  t.check(!/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|127\.0\.0\.1|::1/.test(tx), 'no IP addresses shown');
  await t.shot('visitors');
};
