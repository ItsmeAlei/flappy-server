// Per-user live accounts (1.0.45): nothing shown signed out; each Google account adds its own; terminal button; extension box only for The5ers TradingView.
module.exports = async (page, t) => {
  await page.context().route('https://hub.the5ers.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  await page.selectOption('#nav', 'live');
  await page.waitForSelector('#lvAccts', { state: 'visible' });
  await page.waitForTimeout(800);
  if (!t.signedIn) {
    const tx = await page.textContent('#t5Pop');
    t.check(/Sign in with Google/.test(tx) && !/60017/.test(tx) && await page.isHidden('#extBox') && await page.isHidden('#t5Bridge'), 'signed out: only a sign-in prompt, no account, no extension or MT5 sections');
    return;
  }
  await page.waitForSelector('#lvForm', { timeout: 10000 });
  t.check(await page.isHidden('#extBox') && await page.isHidden('#t5Bridge'), 'no accounts yet: form only, no extension or MT5 sections');
  await page.selectOption('#lvFirm', '5ers'); await page.selectOption('#lvProg', 'hs'); await page.selectOption('#lvSize', '10000'); await page.selectOption('#lvPlat', 'tradingview');
  await page.fill('#lvNo', '60017'); await page.click('#lvAdd');
  await page.waitForSelector('#lvAccts [data-term]', { timeout: 8000 });
  t.check(/The5ers High Stakes · \$10,000/.test(await page.textContent('#lvAccts')) && await page.isVisible('#extBox') && await page.isHidden('#t5Bridge'), 'The5ers TradingView account added: card + extension box, no MT5 section');
  const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#lvAccts [data-term]')]);
  t.check(/tsAccountId=60017$/.test(pop.url()), 'terminal button opens this account: ' + pop.url()); await pop.close();
  const saved = await page.evaluate(() => fetch('/api/live').then((r) => r.json()));
  t.check(saved.accts.length === 1 && saved.accts[0].acctNo === '60017', 'saved on the server for this user');
  await t.shot('live-accounts');
  await page.click('#lvNew'); await page.selectOption('#lvFirm', 'lucid'); await page.selectOption('#lvPlat', 'tradovate'); await page.fill('#lvNo', 'LT12345'); await page.click('#lvAdd');
  await page.waitForFunction(() => document.querySelectorAll('#lvAccts .lvcard').length === 2, null, { timeout: 8000 });
  t.check(/Open Tradovate/.test(await page.textContent('#lvAccts')), 'Lucid account added with a Tradovate button');
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuAcc').click(); });
  await page.waitForFunction(() => /The5ers High Stakes/.test(document.getElementById('accBody').textContent) && /Lucid/.test(document.getElementById('accBody').textContent), null, { timeout: 8000 });
  t.check(true, 'Active accounts lists both live accounts');
  await t.shot('live-accounts-pop');
  await page.click('#accX');
  const rm = page.locator('#lvAccts [data-lvrm]').nth(1); await rm.click(); await rm.click();
  await page.waitForFunction(() => document.querySelectorAll('#lvAccts .lvcard').length === 1, null, { timeout: 8000 });
  t.check(true, 'Remove (two taps) deletes a live account');
};
