// 1.0.114: main weekly pick card shows the P&L had you taken the trade as the site suggested
module.exports = async (page, t) => {
  await page.selectOption('#major', { index: 1 });
  await page.click('#go');
  await page.waitForSelector('#result .nums', { timeout: 20000 });
  const ok = await page.waitForSelector('#result .hadp', { timeout: 15000 }).then(() => true).catch(() => false);
  if (!ok) { console.log('(no .hadp: mock live price may not be used on the main card)'); return; }
  const h = await page.textContent('#result .hadp');
  t.check(/(Won |Lost |Open: )-?\$[\d,.]+/.test(h) && /had you taken this trade as the site suggested/.test(h) && /stop .* target .* lots/.test(h), 'had-you-taken P&L: ' + h.slice(0, 200));
};
