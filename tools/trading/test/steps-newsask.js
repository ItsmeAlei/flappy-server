// "Ask the AI advisor about the news ahead" (1.0.60): button under upcoming high-impact news; opens the advisor with a news question.
//   ADVISOR_USER_DAILY=5 node tools/trading/test/run.js --signed-in --only pc --steps tools/trading/test/steps-newsask.js
module.exports = async (page, t) => {
  await page.evaluate(() => { const d = new Date().toISOString().slice(0, 10); return fetch('/api/news?from=' + d + '&to=' + d + '&ccy=USD').then((r) => r.json()); });
  await page.mouse.move(2, 2);
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; });
  await page.click('#menuTow');
  await page.waitForSelector('#towPop:not([hidden]) #towBody .qbtn', { timeout: 20000 });
  await page.click('#towBody .qbtn');
  await page.waitForFunction(() => { const n = document.querySelector('#towBody .newsbox'); return n && !/Checking/.test(n.textContent); }, null, { timeout: 15000 });
  const nb = await page.textContent('#towBody .newsbox');
  t.log('news: ' + nb.slice(0, 160));
  const btn = await page.$('#towBody .newsbox [data-newsask]');
  t.check(!!btn === !/none scheduled/.test(nb), 'button shows exactly when news is listed');
  if (!btn) return;
  t.check(/Ask the AI advisor about the news ahead/.test(await btn.textContent()), 'button label');
  await t.shot('newsask-button');
  await btn.click();
  await page.waitForSelector('#adv:not([hidden])');
  t.check(await page.isHidden('#towPop'), 'pop-up closes, advisor opens');
  if (t.signedIn) {
    await page.waitForFunction(() => /news ahead/.test(document.getElementById('advMsgs').textContent) && !document.querySelector('#advMsgs .typing'), null, { timeout: 20000 });
    const m = await page.textContent('#advMsgs');
    t.check(/high-impact news ahead for [A-Z]{6}/.test(m) && /open trades/.test(m) && /hold, tighten my stop, or avoid/.test(m), 'question asks what it is, effect on pair and open trades, hold or avoid: ' + m.slice(0, 200));
  } else {
    t.check(/news ahead/.test(await page.inputValue('#advText').catch(() => '')) || /Sign in/.test(await page.textContent('#advMsgs')), 'signed out: advisor asks to sign in');
  }
  await t.shot('newsask-advisor');
};
