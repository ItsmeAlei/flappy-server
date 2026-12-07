// Prop firm strategies (1.0.56): firm / program / size pickers inside the pop-up; numbers follow the choice.
module.exports = async (page, t) => {
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; document.getElementById('menuStrat').click(); });
  await page.waitForSelector('#stFirm', { timeout: 8000 });
  const txt = () => page.textContent('#towBody');
  t.check(/Sizing for \$100,000/.test(await txt()) && /lots/.test(await txt()), 'opens on the current The5ers account with forex sizing');
  await page.selectOption('#stSize', '5000'); await page.waitForTimeout(200);
  let tx = await txt();
  t.check(/Sizing for \$5,000/.test(tx) && /\$25 \(0\.5%\)/.test(tx) && /0\.12 lots/.test(tx), '$5K: 0.5% = $25, 0.12 lots on a 20-pip stop');
  await page.selectOption('#stFirm', 'lucid'); await page.waitForTimeout(200);
  tx = await txt();
  t.check(/Lucid Trading/.test(tx) && /Micros at 0\.5% risk/.test(tx) && /MES/.test(tx) && /4:45 PM ET/.test(tx), 'Lucid: futures sizing in micros and Lucid notes');
  await page.selectOption('#stProg', 'lf'); await page.waitForTimeout(200);
  tx = await txt();
  t.check(/No daily loss limit/.test(tx) && /50% consistency/.test(tx), 'LucidFlex: no daily limit, 50% consistency');
  await page.selectOption('#stFirm', 'acg'); await page.waitForTimeout(200);
  t.check(/does not take US residents/.test(await txt()), 'Alpha Capital note');
  await t.shot('strat');
  t.check(await page.evaluate(() => document.getElementById('rules').value) === 'hs', 'main page program unchanged');
};
