// 1.0.118 inbox alerts: news ahead for an open pair, a watched Trade prospect hitting its target.
//   ALERTS_TEST=1 FF_SOON=1 node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-alerts.js
module.exports = async (page, t) => {
  await page.waitForSelector('#inboxBtn:not([hidden])', { timeout: 8000 });
  const post = (u, b) => page.evaluate(([u, b]) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json()), [u, b]);
  // the page sends this week's top prospects when Trade prospects opens
  const wq = page.waitForRequest((r) => r.url().includes('/api/alerts/watch'), { timeout: 30000 });
  await page.click('#appMenu summary'); await page.click('#menuProsp'); await page.waitForSelector('#towBody .prow', { timeout: 20000 });
  const sent = JSON.parse((await wq).postData());
  t.check(sent.items.length > 0 && sent.items.length <= 6 && sent.items.every((x) => x.pair && x.entry > 0 && x.stop > 0 && x.target > 0), 'page sends top prospects to watch: ' + sent.items.length);
  await page.click('#towX');
  // a watched prospect already past its target -> inbox W; one in the middle -> nothing
  await page.waitForTimeout(61000); // let the mocked Twelve Data minute budget refill after page load
  const fxr = await page.evaluate(() => fetch('/api/fx?pair=EURUSD').then((r) => r.text())); const px = JSON.parse(fxr).price; if (!px) t.log('FX ' + fxr.slice(0, 300));
  const w = await post('/api/alerts/watch', { items: [{ pair: 'EURUSD', dir: 'long', entry: px - 0.01, stop: px - 0.02, target: px - 0.002, name: 'Test idea' }, { pair: 'EURUSD', dir: 'short', entry: px, stop: px + 0.05, target: px - 0.05 }, { pair: 'XXXYYY', dir: 'long', entry: 1, stop: 0.9, target: 1.1 }] });
  t.check(w.watching === 2, 'bad pairs dropped: ' + JSON.stringify(w) + ' px ' + px);
  // an open live journal trade on EURUSD -> USD news 30 min ahead; a sim trade on GBPJPY gives nothing
  await post('/api/trades', { pair: 'EURUSD', dir: 'long', entry: px, stop: px - 0.01, target: px + 0.01, mode: 'live' });
  await post('/api/trades', { pair: 'GBPJPY', dir: 'long', entry: 190, mode: 'sim' });
  await post('/api/alerts/check', {}); await post('/api/alerts/check', {});
  const box = (await page.evaluate(() => fetch('/api/inbox').then((r) => r.json()))).msgs;
  const wk = new Date().getUTCDay(), weekend = wk === 6 || wk === 0;
  const pr = box.filter((m) => m.src === 'prospect');
  if (!weekend) t.check(pr.length === 1 && pr[0].kind === 'win' && /EURUSD buy hit its target/.test(pr[0].title), 'prospect target alert once: ' + JSON.stringify(pr.map((m) => m.title)));
  const nw = box.filter((m) => m.kind === 'news');
  t.check(nw.length === 1 && /High-impact news in about (29|30) min: USD Fed Chair Speaks/.test(nw[0].title) && /EURUSD/.test(nw[0].text), 'news alert once: ' + JSON.stringify(nw.map((m) => m.title)));
  await page.evaluate(() => window.__inboxLoad && window.__inboxLoad());
  await page.click('#inboxBtn'); await page.waitForSelector('#inbox:not([hidden]) .ibm');
  t.check(await page.$$eval('#inbox .wl.n', (e) => e.length === 1 && e[0].textContent === '!'), 'news tag in the inbox');
  await t.shot('inbox-alerts');
};
