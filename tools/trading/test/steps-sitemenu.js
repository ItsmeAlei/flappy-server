// aleiapps.com Menu (1.0.62): Flappy + Trading links and Settings; the color is shared with trading.aleiapps.com through a domain cookie.
//   node tools/trading/test/run.js --ext --steps tools/trading/test/steps-sitemenu.js
module.exports = async (page, t) => {
  if (!t.ext) { t.check(false, 'run with --ext (needs the real https site addresses)'); return; }
  await t.ctx.route(/^https:\/\/aleiapps\.com\//, async (r) => { const u = new URL(r.request().url()); const h = Object.assign({}, r.request().headers(), { 'x-forwarded-host': 'aleiapps.com' });
    r.fulfill({ response: await r.fetch({ url: t.local + u.pathname + u.search, headers: h }) }); });
  const main = await t.ctx.newPage();
  const errs = []; main.on('pageerror', (e) => errs.push(e.message));
  await main.goto('https://aleiapps.com/');
  await main.click('#appMenu summary');
  const items = await main.$$eval('#appMenu .amenu-list > *', (a) => a.map((x) => x.textContent.trim() + (x.href ? ' -> ' + x.href : '')));
  t.check(/^Flappy.*flappy\.aleiapps\.com/.test(items[0]) && /^Trading.*trading\.aleiapps\.com/.test(items[1]) && /^Settings$/.test(items[2]) && !/Coming soon/.test(items.join()), 'menu: ' + items.join(' | '));
  await main.screenshot({ path: '/tmp/trading-shots/' + t.device + '-site-menu.png' });
  await main.click('#menuSet');
  await main.waitForSelector('#setPop:not([hidden])');
  await main.click('#setPre button[data-c="#0f9d8a"]');
  await main.waitForTimeout(600);
  const bg = await main.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  t.check(bg && bg !== '#f3f7fb' && bg !== '#0b1522', 'aleiapps.com recolors with Teal: --bg ' + bg);
  await main.screenshot({ path: '/tmp/trading-shots/' + t.device + '-site-settings.png' });
  const ck = (await t.ctx.cookies('https://trading.aleiapps.com')).find((c) => c.name === 'alei_theme');
  t.check(ck && ck.domain.replace(/^\./, '') === 'aleiapps.com', 'shared cookie for the whole domain: ' + (ck && ck.domain));
  await main.click('#setDone');
  // the trading page picks it up when it becomes visible again (or on reload)
  await page.bringToFront(); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(500);
  const tr = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), JSON.parse(localStorage.getItem('theme-v1') || 'null')]);
  t.check(tr[0] === bg && tr[1] && tr[1].hex === '#0f9d8a', 'trading.aleiapps.com uses the same color: ' + JSON.stringify(tr));
  // and back: change on trading, aleiapps.com follows
  await page.evaluate(() => { document.getElementById('appMenu').open = true; }); await page.click('#menuSet');
  await page.click('#setPre button[data-c="#7c4dff"]'); await page.waitForTimeout(800); await page.click('#setDone');
  await main.reload();
  const hx = await main.evaluate(() => JSON.parse(localStorage.getItem('theme-v1') || 'null'));
  t.check(hx && hx.hex === '#7c4dff', 'aleiapps.com follows a change made on the trading site: ' + JSON.stringify(hx));
  await main.click('#appMenu summary'); await main.click('#menuSet'); await main.click('#setReset'); await main.waitForTimeout(300);
  t.check((await main.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())) !== bg, 'Reset to default works');
  t.check(!errs.length, 'no page errors on aleiapps.com ' + errs.join('; '));
};
