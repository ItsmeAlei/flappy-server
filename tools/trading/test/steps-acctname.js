// 1.0.127 (Al): with a Google picture the header shows only the picture + Sign out (name as tooltip); without one, the name stays.
//   node tools/trading/test/run.js --signed-in --steps tools/trading/test/steps-acctname.js
module.exports = async (page, t) => {
  if (!t.signedIn) return;
  t.check(/Test User/.test(await page.textContent('#acct')), 'no picture: name shown');
  const pic = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="#c33"/></svg>');
  await page.route('**/api/me', async (route) => { const r = await route.fetch(); const j = await r.json(); if (j.user) j.user.picture = pic; await route.fulfill({ response: r, json: j }); });
  await page.reload(); await page.waitForSelector('#acct img', { timeout: 20000 });
  const tx = (await page.textContent('#acct')).trim();
  t.check(tx === 'Sign out' && (await page.getAttribute('#acct img', 'title')) === 'Test User', 'picture: only the picture and Sign out (name as tooltip): "' + tx + '"');
  await t.shot('acct-name');
  await page.unroute('**/api/me');
};
