// 1.0.115: advisor replies render Markdown (bold, lists, headings) with no raw HTML.
//   ADVISOR_USER_DAILY=30 node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-advmd.js
module.exports = async (page, t) => {
  await page.waitForSelector('#inboxBtn:not([hidden])', { timeout: 8000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#helpFab'); await page.click('#advBtn'); await page.waitForSelector('#advForm:not([hidden])');
  await page.fill('#advText', 'MDTEST please'); await page.click('#advSend');
  await page.waitForFunction(() => { const m = [...document.querySelectorAll('#advMsgs .am')].pop(); return m && !m.classList.contains('typing') && /done/.test(m.textContent); }, null, { timeout: 15000 });
  const r = await page.evaluate(() => { const m = [...document.querySelectorAll('#advMsgs .am')].pop();
    return { strong: [...m.querySelectorAll('strong')].map((x) => x.textContent), em: [...m.querySelectorAll('em')].map((x) => x.textContent), li: m.querySelectorAll('li').length, ul: m.querySelectorAll('ul').length, ol: m.querySelectorAll('ol').length, h: (m.querySelector('.mdh') || {}).textContent, code: (m.querySelector('code') || {}).textContent,
      stars: /\*\*/.test(m.textContent), imgs: m.querySelectorAll('img,script').length, xss: window.__xss || 0, raw: /<img/.test(m.textContent) }; });
  t.check(r.strong.includes('EURUSD') && r.strong.includes('1.0950'), 'bold rendered ' + JSON.stringify(r.strong));
  t.check(!r.stars, 'no raw ** left');
  t.check(r.em[0] === 'weak', 'italic rendered');
  t.check(r.ul === 1 && r.ol === 1 && r.li === 4, 'bullet + numbered lists ' + JSON.stringify(r));
  t.check(r.h === 'Plan' && r.code === '1.0850', 'heading and code');
  t.check(r.imgs === 0 && r.xss === 0 && r.raw, 'HTML shown as text, not run');
  await t.shot('advisor-markdown');
};
