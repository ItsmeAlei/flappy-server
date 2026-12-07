#!/usr/bin/env node
// One-command browser test of the trading page with all outside services faked.
//
//   node tools/trading/test/run.js [--steps my-steps.js] [--only phone|pc] [--signed-in] [--out DIR] [--keep]
//
// Starts server.js on a free port (Twelve Data / Yahoo / Forex Factory / Google keys mocked), unlocks the page with
// the password (env PW or .trading-pw), then on an iPhone 13 and a 1366x800 PC: checks for script errors, takes
// screenshots, presses Select pair and What do I do now, and starts the simulator. --steps adds your own checks:
//   module.exports = async (page, t) => { await page.click('#go'); await t.shot('after-go'); t.check(cond, 'msg'); }
// t has: device ('phone'|'pc'), shot(name, {full}), check(ok, msg), log(msg), base (server URL), signedIn.
// Exits 1 if any page error or failed check. Screenshots go to /tmp/trading-shots (or --out).
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), net = require('net'), c = require('crypto');
const { chromium, devices } = require('playwright');
const S = require('./synth');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? (process.argv[i + 1] || true) : null; };
const OUT = path.resolve(arg('--out') || '/tmp/trading-shots');
const EXT = !!arg('--ext'); // 1.0.54: load the real browser extension (tools/the5ers-ext), serve the site as https://trading.aleiapps.com (pc only)
const ONLY = EXT ? 'pc' : arg('--only'), STEPS = arg('--steps'), SIGNED = !!arg('--signed-in');
const PW = process.env.PW || (() => { try { return fs.readFileSync(path.join(ROOT, '.trading-pw'), 'utf8').replace(/\r?\n$/, ''); } catch (e) { return ''; } })();
if (!PW) { console.error('No password: set PW or create .trading-pw'); process.exit(1); }

// lightweight-charts from npm, cached outside the repo (the page loads it from unpkg)
function chartLib() {
  const dir = path.join(os.homedir(), '.cache', 'trading-test'), f = path.join(dir, 'lightweight-charts-4.2.3.js');
  if (fs.existsSync(f)) return f;
  fs.mkdirSync(dir, { recursive: true });
  cp.execSync('npm pack lightweight-charts@4.2.3 --silent && tar -xzf lightweight-charts-4.2.3.tgz', { cwd: dir, stdio: 'pipe' });
  fs.copyFileSync(path.join(dir, 'package', 'dist', 'lightweight-charts.standalone.production.js'), f);
  return f;
}
function freePort() { return new Promise((ok) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); }); }
// Frankfurter v2: [{date,base,quote,rate}] on weekdays
function frankfurter(u) {
  const q = new URL(u).searchParams, base = q.get('base') || 'EUR', quotes = (q.get('quotes') || 'USD').split(',');
  const end = Math.floor(Date.now() / 86400000) * 86400, from = q.get('from') ? Date.parse(q.get('from') + 'T00:00:00Z') / 1000 : end - 3 * 86400;
  const out = [];
  for (let t = from; t <= end; t += 86400) {
    const wd = new Date(t * 1000).getUTCDay(); if (wd === 0 || wd === 6) continue;
    const d = new Date(t * 1000).toISOString().slice(0, 10);
    quotes.forEach((qq) => out.push({ date: d, base, quote: qq, rate: +(S.ccy(base, t) / S.ccy(qq, t)).toFixed(6) }));
  }
  if (!q.get('from')) return out.slice(-quotes.length);
  return out;
}
const GSI_STUB = 'window.google={accounts:{id:{initialize:function(){},renderButton:function(el){var b=document.createElement("button");b.textContent="Sign in with Google (test)";b.type="button";el.appendChild(b);},prompt:function(){},disableAutoSelect:function(){},cancel:function(){}}}};';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trading-test-'));
  const port = await freePort(), base = 'http://localhost:' + port;
  // fake Google signing key (only used with --signed-in)
  const { privateKey, publicKey } = c.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = Object.assign(publicKey.export({ format: 'jwk' }), { kid: 'test', alg: 'RS256', use: 'sig' });
  fs.writeFileSync(path.join(tmp, 'jwks.json'), JSON.stringify({ keys: [jwk] }));
  const env = Object.assign({}, process.env, { PORT: String(port), FX_CACHE_FILE: path.join(tmp, 'fx.json'), TRADING_DATA_FILE: path.join(tmp, 'trades.json'), VISITORS_FILE: path.join(tmp, 'visitors.json'),
    CHAT_FILE: path.join(tmp, 'chat.json'), MOCK_JWKS: path.join(tmp, 'jwks.json'), GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com' });
  delete env.PW;
  const srv = cp.spawn(process.execPath, ['-r', path.join(__dirname, 'mock-upstream.js'), 'server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvLog = ''; srv.stdout.on('data', (d) => { srvLog += d; }); srv.stderr.on('data', (d) => { srvLog += d; });
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/', { headers: { 'X-Forwarded-Host': 'trading.aleiapps.com' } }); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } }
  const lib = fs.readFileSync(chartLib());
  const browser = await chromium.launch();
  let failures = 0;
  const runs = [['phone', devices['iPhone 13']], ['pc', { viewport: { width: 1366, height: 800 } }]].filter((r) => !ONLY || r[0] === ONLY);
  for (const [device, desc] of runs) {
    // anything else outside the test server is blocked (registered first: later routes win in Playwright)
    const mockCtx = async (c) => {
      await c.route((u) => !/^http:\/\/localhost/.test(u.href) && !/^(data|blob):/.test(u.href), (r) => r.abort());
      await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
      await c.route(/unpkg\.com\/lightweight-charts/, (r) => r.fulfill({ body: lib, contentType: 'application/javascript' }));
      await c.route(/accounts\.google\.com\/gsi/, (r) => r.fulfill({ body: GSI_STUB, contentType: 'application/javascript' }));
      await c.route(/api\.frankfurter\.dev/, (r) => r.fulfill({ body: JSON.stringify(frankfurter(r.request().url())), contentType: 'application/json' }));
    };
    // a second "device" for sync tests: same Google sign-in cookies, its own empty browser storage
    const newDevice = async (cookies) => { const c = await browser.newContext(Object.assign({}, desc, { deviceScaleFactor: 1, timezoneId: 'America/Chicago', extraHTTPHeaders: { 'X-Forwarded-Host': 'trading.aleiapps.com' } })); if (cookies) await c.addCookies(cookies); await mockCtx(c); return c; };
    const extDir = path.join(ROOT, 'tools', 'the5ers-ext');
    const ctx = EXT ? await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'ext-ud-')), { channel: 'chromium', headless: true, viewport: desc.viewport, timezoneId: 'America/Chicago', args: ['--headless=new', '--disable-extensions-except=' + extDir, '--load-extension=' + extDir] })
      : await browser.newContext(Object.assign({}, desc, { deviceScaleFactor: 1, timezoneId: 'America/Chicago', extraHTTPHeaders: { 'X-Forwarded-Host': 'trading.aleiapps.com' } }));
    if (device === 'phone') await ctx.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '*{overflow-anchor:none}'; document.head.appendChild(s); }); });
    await mockCtx(ctx);
    if (EXT) {
      // the real site address, answered by the test server; a fake The5ers terminal page built from Al's screenshot
      await ctx.route(/^https:\/\/trading\.aleiapps\.com\//, async (r) => { const u = new URL(r.request().url()); const h = Object.assign({}, r.request().headers(), { 'x-forwarded-host': 'trading.aleiapps.com' }); try { r.fulfill({ response: await r.fetch({ url: base + u.pathname + u.search, headers: h }) }); } catch (e) { r.abort(); } });
      await ctx.route(/^https:\/\/hub\.the5ers\.com\//, (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'fixtures', process.env.TERMINAL_FIXTURE || 'the5ers-terminal.html')) }));
    }
    const page = EXT ? (ctx.pages()[0] || await ctx.newPage()) : await ctx.newPage();
    const SITE = EXT ? 'https://trading.aleiapps.com' : base;
    const errors = [];
    page.on('pageerror', (e) => errors.push('page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push('console: ' + m.text()); });
    const t = { device, base: SITE, local: base, ext: EXT, ctx, signedIn: SIGNED, newDevice, log: (m) => console.log('  [' + device + '] ' + m),
      check: (ok, m) => { if (!ok) { failures++; console.log('  [' + device + '] FAIL ' + m); } else console.log('  [' + device + '] ok   ' + m); },
      shot: async (name, o) => { const f = path.join(OUT, device + '-' + name + '.png'); await page.screenshot({ path: f, fullPage: !!(o && o.full) }); console.log('  [' + device + '] shot ' + f); return f; } };
    console.log('\n== ' + device + ' ==');
    if (SIGNED) {
      const now = Math.floor(Date.now() / 1000), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const unsigned = b64({ alg: 'RS256', kid: 'test', typ: 'JWT' }) + '.' + b64({ iss: 'accounts.google.com', aud: env.GOOGLE_CLIENT_ID, sub: 'tester-1', email: 'tester@example.com', email_verified: true, name: 'Test User', iat: now, exp: now + 3600 });
      const tok = unsigned + '.' + c.sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
      if (EXT) { await page.goto(SITE + '/'); const st = await page.evaluate((tk) => fetch('/api/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: tk }) }).then((x) => x.status), tok); t.check(st === 200, 'fake Google sign-in'); }
      else { const r = await ctx.request.post(base + '/api/auth/google', { data: { credential: tok } }); t.check(r.status() === 200, 'fake Google sign-in'); }
    }
    await page.goto(SITE + '/');
    await page.waitForSelector('#appVer, #p:visible', { timeout: 20000 });
    if (await page.locator('#p').isVisible().catch(() => false)) { await page.fill('#p', PW); await page.click('#b'); }
    await page.waitForSelector('#appVer', { timeout: 20000 });
    t.log('unlocked: ' + (await page.textContent('#appVer')).trim());
    await page.waitForTimeout(800);
    await t.shot('top');
    try {
      if (STEPS) await require(path.resolve(STEPS))(page, t);
      else {
        await page.selectOption('#major', { index: 1 });
        await page.click('#go'); await page.waitForTimeout(1500);
        t.check(((await page.textContent('#result')) || '').trim().length > 20, 'Select pair shows a result');
        await t.shot('select-pair');
        await page.click('#wdn'); await page.waitForTimeout(1500);
        await t.shot('what-now');
        const sim = await page.$('#simStart');
        if (sim) { await sim.scrollIntoViewIfNeeded(); await sim.click(); await page.waitForTimeout(2500);
          t.check(!!(await page.$('#simChart canvas')), 'simulator chart draws'); await t.shot('simulator'); }
      }
    } catch (e) { failures++; console.log('  [' + device + '] FAIL step threw: ' + e.message.split('\n')[0]); await t.shot('error').catch(() => {}); }
    errors.forEach((e) => console.log('  [' + device + '] ' + e));
    failures += errors.length;
    await ctx.close();
  }
  await browser.close(); srv.kill();
  if (arg('--keep')) console.log('server data kept in ' + tmp); else fs.rmSync(tmp, { recursive: true, force: true });
  if (failures && /Error|error/.test(srvLog)) console.log('\nserver log:\n' + srvLog.slice(-2000));
  console.log(failures ? '\n' + failures + ' problem(s).' : '\nAll good.');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
