// 1.0.49: Tips/AI advisor stay visible while the Menu is open (and the menu list is above them); smaller on phones; price feed note hidden.
module.exports = async (page, t) => {
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('appMenu').open = true; });
  await page.waitForTimeout(300);
  const st = await page.evaluate(() => ['tipsBtn', 'advBtn'].map((id) => { const b = document.getElementById(id); const cs = getComputedStyle(b); return { vis: b.offsetWidth > 0 && +cs.opacity > 0.5 && cs.pointerEvents !== 'none', h: b.offsetHeight, id }; }));
  t.check(st.every((s) => s.vis || s.id === 'advBtn' && !s.h), 'buttons stay visible with Menu open: ' + JSON.stringify(st));
  const onTop = await page.evaluate(() => [...document.querySelectorAll('#appMenu .amenu-list button')].every((b) => { const r = b.getBoundingClientRect(); if (!r.width) return true; const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !e || b.contains(e); }));
  t.check(onTop, 'menu items not covered by the floating buttons');
  await t.shot('fab-menu');
  await page.evaluate(() => { document.getElementById('appMenu').open = false; });
  const h = await page.evaluate(() => document.getElementById('tipsBtn').offsetHeight);
  t.check(t.device === 'phone' ? h <= 32 : h >= 32, 'button height ' + h);
  t.check(await page.isHidden('#status'), 'price feed note hidden');
};
