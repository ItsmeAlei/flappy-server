// The5ers terminal button (1.0.44): Live Trading page and Active accounts open hub.the5ers.com in its own window; nothing is read from it.
module.exports = async (page, t) => {
  await page.context().route('https://hub.the5ers.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>hub</title>ok' }));
  await page.evaluate(() => { window.scrollTo(0, 0); }); await page.selectOption('#nav', 'live');
  await page.waitForSelector('#hubOpen', { state: 'visible' });
  t.check((await page.inputValue('#hubId')) === '60017', 'default account 60017');
  let [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#hubOpen')]);
  t.check(/hub\.the5ers\.com\/en\/terminal\?tsAccountId=60017$/.test(pop.url()), 'Live Trading button opens the terminal: ' + pop.url());
  await pop.close();
  await t.shot('hub-live');
  await page.fill('#hubId', '70001'); await page.press('#hubId', 'Tab');
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; }); await page.click('#menuAcc');
  const tx = await page.textContent('#accBody');
  t.check(/The5ers #70001 · TradingView/.test(tx) && !/Start MT5/.test(tx), 'Active accounts live box: TradingView account, no MT5 instructions: ' + tx.slice(0, 160));
  [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#accBody [data-hub]')]);
  t.check(/tsAccountId=70001$/.test(pop.url()), 'Active accounts button opens the terminal for the saved account');
  await pop.close();
  await t.shot('hub-accounts');
};
