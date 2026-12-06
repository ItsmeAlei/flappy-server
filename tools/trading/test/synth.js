// Fake but stable market prices for tests (the sandbox can't reach Twelve Data, Yahoo or Frankfurter).
// Price is a smooth function of time, so every timeframe and every source agree with each other.
const USD = { USD: 1, EUR: 1.08, GBP: 1.27, JPY: 1 / 150, CHF: 1.12, AUD: 0.66, CAD: 0.73, NZD: 0.6 };
const FUT = { ES: 5000, NQ: 18000, CL: 75, GC: 2000, SPY: 500, QQQ: 437, USO: 86, GLD: 183 };
function h(s) { let x = 2166136261; for (const ch of s) x = Math.imul(x ^ ch.charCodeAt(0), 16777619); return (x >>> 0) / 4294967296; }
function wave(name, t) {
  const a = h(name) * 6.28, b = h(name + 'b') * 6.28, d = t / 86400;
  const noise = (h(name + Math.floor(t / 900)) - 0.5) * 0.0015;
  return 1 + 0.045 * Math.sin(d / 23 + a) + 0.02 * Math.sin(d / 5.3 + b) + 0.006 * Math.sin(d * 1.7 + a) + 0.002 * Math.sin(t / 7200 + b) + noise;
}
function ccy(c, t) { return c === 'USD' ? 1 : USD[c] * wave(c, t); }
// price of a pair like EURUSD, or a futures/ETF root like ES / SPY, at unix time t
function price(sym, t) {
  sym = sym.replace('/', '').replace('=F', '');
  if (FUT[sym]) return FUT[sym] * wave(sym, t);
  return ccy(sym.slice(0, 3), t) / ccy(sym.slice(3, 6), t);
}
const STEP = { '1min': 60, '5min': 300, '15min': 900, '1h': 3600, '4h': 14400, '1day': 86400, '1week': 604800,
  '1m': 60, '5m': 300, '15m': 900, '60m': 3600, '1d': 86400, '1wk': 604800 };
// candles ending now: [{t,o,h,l,c}], weekends skipped below a week
function candles(sym, iv, count, fromT) {
  const st = STEP[iv], now = Math.floor(Date.now() / 1000);
  let t = Math.floor(now / st) * st;
  if (iv === '1week' || iv === '1wk') { const d = new Date(t * 1000); t -= ((d.getUTCDay() + 6) % 7) * 86400; t = Math.floor(t / 86400) * 86400; }
  const out = [];
  while (out.length < count && (!fromT || t >= fromT)) {
    const wd = new Date(t * 1000).getUTCDay();
    if (st >= 604800 || (wd !== 0 && wd !== 6)) {
      const o = price(sym, t), c = price(sym, t + st), m = Math.abs(o - c) * 0.6 + o * 0.0004 * Math.sqrt(st / 900);
      out.push({ t, o, h: Math.max(o, c) + m * h(sym + t), l: Math.min(o, c) - m * h(sym + 'l' + t), c });
    }
    t -= st;
  }
  return out.reverse();
}
module.exports = { price, candles, ccy, USD, FUT };
