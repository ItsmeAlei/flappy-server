// node -r ./tools/trading/test/mock-upstream.js server.js
// Answers the server's calls to Twelve Data, Yahoo and Forex Factory with fake data (see synth.js),
// and Google's sign-in keys (env MOCK_JWKS = a JWKS file), so the trading page can be tested in a sandbox with no internet. Y_FAIL=1 makes Yahoo fail (tests the ETF fallback).
const https = require('https'), { Readable } = require('stream'), { EventEmitter } = require('events');
const S = require('./synth');
const realGet = https.get;
const TD_COUNT = { '1min': 5000, '5min': 5000, '15min': 5000, '1h': 5000, '4h': 2400, '1day': 600, '1week': 600 };
const Y_COUNT = { '7d': 7 * 24 * 60, '60d': 60 * 24 * 4, '730d': 730 * 24, '10y': 2600 };

function td(u) {
  const q = u.searchParams, sym = q.get('symbol') || '';
  if (u.pathname === '/price') return { price: String(S.price(sym, Date.now() / 1000)) };
  if (u.pathname === '/time_series') {
    const iv = q.get('interval'), n = Math.min(+q.get('outputsize') || 30, TD_COUNT[iv] || 600);
    const from = q.get('start_date') ? Date.parse(q.get('start_date').replace(' ', 'T') + 'Z') / 1000 : 0;
    const day = iv === '1day' || iv === '1week';
    const values = S.candles(sym, iv, n, from).map((k) => ({ datetime: new Date(k.t * 1000).toISOString().slice(0, day ? 10 : 19).replace('T', ' '),
      open: k.o.toFixed(6), high: k.h.toFixed(6), low: k.l.toFixed(6), close: k.c.toFixed(6) }));
    return { meta: { symbol: sym, interval: iv }, values, status: 'ok' };
  }
  return { status: 'error', code: 404, message: 'mock: unknown endpoint' };
}
function yahoo(u) {
  if (process.env.Y_FAIL) return null;
  const sym = decodeURIComponent(u.pathname.split('/').pop()), iv = u.searchParams.get('interval'), range = u.searchParams.get('range');
  const k = S.candles(sym, iv, Math.min(Y_COUNT[range] || 500, 6000));
  return { chart: { result: [{ meta: { gmtoffset: 0, symbol: sym }, timestamp: k.map((x) => x.t),
    indicators: { quote: [{ open: k.map((x) => x.o), high: k.map((x) => x.h), low: k.map((x) => x.l), close: k.map((x) => x.c) }] } }] } };
}
// Forex Factory-shaped high-impact events on every weekday of the last 6 weeks and this week (CPI, jobs, speeches...)
function ffMock() {
  const out = [], kinds = [['CPI m/m', '0.3%', '0.2%'], ['Non-Farm Employment Change', '180K', '150K'], ['Unemployment Rate', '4.1%', '4.2%'], ['Gov Speaks', '', ''], ['Retail Sales m/m', '0.4%', '-0.1%']];
  const ccys = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'NZD', 'CHF'];
  for (let d = -42; d <= 6; d++) {
    const t = new Date(Date.now() + d * 86400000), wd = t.getUTCDay(); if (wd === 0 || wd === 6) continue;
    const day = t.toISOString().slice(0, 10), k = kinds[(d + 42) % kinds.length];
    ccys.forEach((c, i) => { if ((d + i) % 3) return; out.push({ title: k[0], country: c, date: day + 'T13:30:00+00:00', impact: 'High', forecast: k[1], previous: k[2] }); });
  }
  return out;
}
function reply(cb, status, body) {
  const req = new EventEmitter();
  req.destroy = (e) => { if (e) setImmediate(() => req.emit('error', e)); };
  req.end = () => {}; req.write = () => {}; req.setTimeout = () => req;
  setImmediate(() => {
    const res = Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
    res.statusCode = status; res.headers = { 'content-type': 'application/json' };
    if (cb) cb(res);
  });
  return req;
}
https.get = function (url, opts, cb) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  const u = new URL(String(url));
  if (u.hostname === 'api.twelvedata.com') return reply(cb, 200, td(u));
  if (/finance\.yahoo\.com$/.test(u.hostname)) { const y = yahoo(u); return reply(cb, y ? 200 : 503, y || '{}'); }
  if (u.hostname === 'nfs.faireconomy.media') return reply(cb, 200, ffMock());
  if (process.env.MOCK_JWKS && u.hostname === 'www.googleapis.com' && u.pathname === '/oauth2/v3/certs') return reply(cb, 200, require('fs').readFileSync(process.env.MOCK_JWKS, 'utf8'));
  return realGet.apply(this, arguments);
};
if (!process.env.TWELVEDATA_API_KEY) process.env.TWELVEDATA_API_KEY = 'mock-key';
console.log('[mock] Twelve Data, Yahoo and Forex Factory are mocked');
