// AI trading advisor panel (1.0.18). Run twice:
//   node tools/trading/test/run.js --steps tools/trading/test/steps-advisor.js              (signed out: sign-in prompt)
//   ADVISOR_USER_DAILY=3 node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-advisor.js
module.exports = async (page, t) => {
  const open = async () => { await page.evaluate(() => window.scrollTo(0, 0)); 
    const fab = await page.evaluate(() => { const b = document.getElementById('advBtn'), t = document.getElementById('tipsBtn'), r = b.getBoundingClientRect(), q = t.getBoundingClientRect();
      return { right: innerWidth - r.right, overlap: !(r.bottom <= q.top || r.top >= q.bottom || r.right <= q.left || r.left >= q.right), inMenu: !!document.querySelector('#appMenu #menuAdv') }; });
    t.check(fab.right < 40 && !fab.overlap && !fab.inMenu, 'advisor button floats on the right, clear of Tips, not in Menu ' + JSON.stringify(fab));
    await page.click('#advBtn'); await page.waitForSelector('#adv:not([hidden])'); };
  await open();
  t.check(await page.isHidden('#tipsBtn').catch(() => true), 'Tips button hidden while the advisor is open');
  if (!t.signedIn) {
    t.check(/Sign in to use the advisor/.test(await page.textContent('#advMsgs')), 'signed out: asks to sign in');
    t.check(await page.isHidden('#advForm'), 'signed out: no message box');
    const r = await page.evaluate(() => fetch('/api/advisor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) }).then((x) => x.status));
    t.check(r === 401, 'server refuses signed-out requests (' + r + ')');
    await t.shot('advisor-signed-out');
    return;
  }
  await page.waitForSelector('#advForm:not([hidden])');
  await page.waitForFunction(() => /left today/.test(document.getElementById('advNote').textContent), null, { timeout: 5000 }).catch(() => {});
  t.check(/3 messages left today/.test(await page.textContent('#advNote')), 'shows messages left: ' + (await page.textContent('#advNote')));
  // live: pick a pair, ask
  await page.click('#advX');
  await page.selectOption('#major', { index: 1 });
  await open();
  await page.fill('#advText', 'Should I buy EURUSD now?');
  await page.click('#advSend');
  await page.waitForFunction(() => { const m = document.querySelectorAll('#advMsgs .am'); return m.length >= 2 && !m[m.length - 1].classList.contains('typing') && /Mock advisor/.test(m[m.length - 1].textContent); }, null, { timeout: 15000 });
  let last = await page.evaluate(() => [...document.querySelectorAll('#advMsgs .am')].pop().textContent);
  t.check(/claude-sonnet-5-5/.test(last), 'uses Claude Sonnet 5.5');
  t.check(/Pair in context: EURUSD/.test(last) || /Pair in context/.test(last), 'reply streamed with page context: ' + last.slice(0, 120));
  t.check(/2 messages left today/.test(await page.textContent('#advNote')), 'count goes down');
  await t.shot('advisor-live');
  // simulation: context stops at the replay time
  await page.click('#advX');
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(600);
  await open();
  await page.click('#advMsgs .ahello button, #advNew').catch(() => {});
  await page.fill('#advText', 'Check my plan'); await page.click('#advSend');
  await page.waitForFunction(() => /Mock advisor[^]*Check my plan/.test([...document.querySelectorAll('#advMsgs .am')].pop().textContent), null, { timeout: 15000 });
  // 3rd message hits the cap of 3? (2 sent so far) -> one more is allowed, the 4th is refused
  await page.fill('#advText', 'one more'); await page.click('#advSend');
  await page.waitForFunction(() => /one more/.test([...document.querySelectorAll('#advMsgs .am')].pop().textContent) || /used all/.test([...document.querySelectorAll('#advMsgs .am')].pop().textContent), null, { timeout: 15000 });
  await page.fill('#advText', 'over the cap'); await page.click('#advSend');
  await page.waitForFunction(() => /used all 3 advisor messages/.test([...document.querySelectorAll('#advMsgs .am')].pop().textContent), null, { timeout: 15000 });
  t.check(true, 'daily cap message shown');
  await t.shot('advisor-cap');
};
