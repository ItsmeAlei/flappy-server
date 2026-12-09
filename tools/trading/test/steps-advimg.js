// AI advisor chart images (1.0.51): only allowed Google accounts (server-enforced). Run both:
//   ADVISOR_IMAGE_USERS=tester@example.com node tools/trading/test/run.js --signed-in --only phone --steps tools/trading/test/steps-advimg.js   (allowed)
//   node tools/trading/test/run.js --signed-in --only phone --steps tools/trading/test/steps-advimg.js                                    (default list: test user not allowed)
module.exports = async (page, t) => {
  const allowed = process.env.ADVISOR_IMAGE_USERS === 'tester@example.com';
  const st = await page.evaluate(() => fetch('/api/advisor/status').then((r) => r.json()));
  t.check(st.images === allowed, 'status images flag = ' + st.images);
  // 1x1 png
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const r = await page.evaluate((png) => fetch('/api/advisor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'What is this?' }], images: [{ media_type: 'image/png', data: png }] }) }).then(async (x) => x.status + ' ' + (await x.text()).split('\n').map((l) => { try { const j = JSON.parse(l); return j.t || (j.error ? ' error: ' + j.error : ''); } catch (e) { return ''; } }).join('').slice(0, 300)), png);
  if (!allowed) { t.check(/^403/.test(r), 'image refused by the server for other accounts: ' + r.slice(0, 80)); await page.click('#helpFab'); await page.click('#advBtn'); await page.waitForTimeout(800); t.check(await page.isHidden('#advAtt'), 'no attach button'); return; }
  t.check(/^200/.test(r) && /\[image image\/png\] What is this\?/.test(r), 'image reaches the model with the question: ' + r.slice(0, 160));
  const bad = await page.evaluate(() => fetch('/api/advisor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }], images: [{ media_type: 'text/html', data: 'PGI+' }] }) }).then((x) => x.status));
  t.check(bad === 400, 'non-image refused');
  await page.click('#helpFab'); await page.click('#advBtn'); await page.waitForSelector('#advAtt:not([hidden])', { timeout: 8000 });
  t.check(true, 'attach button shown');
  const buf = Buffer.from(png, 'base64');
  await page.setInputFiles('#advFile', { name: 'chart.png', mimeType: 'image/png', buffer: buf });
  await page.waitForSelector('#advImgs:not([hidden]) img', { timeout: 5000 });
  await t.shot('advimg-attached');
  await page.fill('#advText', 'Check my chart'); await page.click('#advSend');
  await page.waitForFunction(() => /\[image image\/jpeg\] Check my chart/.test(document.getElementById('advMsgs').textContent), null, { timeout: 15000 });
  t.check(/📷 1 image/.test(await page.textContent('#advMsgs')) && await page.isHidden('#advImgs'), 'sent: bubble shows the image marker, tray cleared');
  await t.shot('advimg-sent');
};
