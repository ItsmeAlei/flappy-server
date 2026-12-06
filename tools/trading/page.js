#!/usr/bin/env node
// Edit helper for the password-locked trading page (site/trading/data.json).
//
//   node tools/trading/page.js unpack   decrypt into .trading-src/ (git-ignored), split into small files
//   node tools/trading/page.js pack     join the files, check them, encrypt back into data.json
//   node tools/trading/page.js bump     add 1 to "Beta Version 1.0.N" in .trading-src/ (run before pack)
//   node tools/trading/page.js status   show which source files changed since unpack
//
// The password comes from env PW, or from the git-ignored file .trading-pw in the repo root.
// The browser still gets one encrypted page, exactly as before: the split is only for editing.
const fs = require('fs'), path = require('path'), c = require('crypto'), cp = require('child_process'), os = require('os');

const ROOT = path.resolve(__dirname, '..', '..');
const LOCK = path.join(ROOT, 'site', 'trading', 'index.html');
const DATA = path.join(ROOT, 'site', 'trading', 'data.json');
const SRC = path.join(ROOT, '.trading-src');
const ORDER = path.join(SRC, 'order.txt'), BASE = path.join(SRC, '.base.json');

function pw() {
  if (process.env.PW) return process.env.PW;
  try { return fs.readFileSync(path.join(ROOT, '.trading-pw'), 'utf8').replace(/\r?\n$/, ''); } catch (e) {}
  die('No password. Put it in .trading-pw (git-ignored) or set PW=...');
}
function die(m) { console.error(m); process.exit(1); }
function sha(b) { return c.createHash('sha256').update(b).digest('hex'); }
let keyCache = null;
function keys() {
  if (keyCache) return keyCache;
  const h = fs.readFileSync(LOCK, 'utf8');
  const S = Buffer.from(h.match(/S="([^"]+)"/)[1], 'base64'), N = +h.match(/N=(\d+)/)[1];
  const bits = c.pbkdf2Sync(pw(), S, N, 64, 'sha256');
  const dj = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  if (sha(bits.subarray(32)) !== dj.vh) die('Wrong password (does not match data.json).');
  return (keyCache = { key: bits.subarray(0, 32), vh: dj.vh });
}
function decrypt() {
  const dj = JSON.parse(fs.readFileSync(DATA, 'utf8')), C = Buffer.from(dj.ct, 'base64');
  const d = c.createDecipheriv('aes-256-gcm', keys().key, Buffer.from(dj.iv, 'base64'));
  d.setAuthTag(C.subarray(-16));
  return Buffer.concat([d.update(C.subarray(0, -16)), d.final()]).toString('utf8');
}
function encrypt(text) {
  const k = keys(), iv = c.randomBytes(12), e = c.createCipheriv('aes-256-gcm', k.key, iv);
  const C = Buffer.concat([e.update(Buffer.from(text, 'utf8')), e.final(), e.getAuthTag()]);
  return JSON.stringify({ iv: iv.toString('base64'), ct: C.toString('base64'), vh: k.vh });
}
function slug(s) { return s.toLowerCase().replace(/["'()]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-+$/, '') || 'part'; }

// Split points: the <style> block, the page body, and the script cut at its "// ---- Section ----" headings.
function split(html) {
  const parts = [];
  const s0 = html.indexOf('<style>') + '<style>'.length, s1 = html.indexOf('</style>');
  const j0 = html.indexOf('<script>', s1) + '<script>'.length, j1 = html.lastIndexOf('</script>');
  if (s0 < 7 || s1 < 0 || j0 < 8 || j1 < j0) die('Page layout not recognised (style/script blocks).');
  parts.push(['head.html', html.slice(0, s0)], ['style.css', html.slice(s0, s1)], ['body.html', html.slice(s1, j0)]);
  const js = html.slice(j0, j1), lines = js.split(/(?<=\n)/);
  let cur = [], name = 'setup finder and sizing', n = 0;
  const flush = () => { if (cur.length) parts.push(['js/' + String(n++).padStart(2, '0') + '-' + slug(name) + '.js', cur.join('')]); cur = []; };
  lines.forEach((l) => { const m = l.match(/^\s*\/\/ ---- (.+?)(?: ----|:|\.|$)/); if (m && cur.length) { flush(); name = m[1]; } cur.push(l); });
  flush();
  parts.push(['tail.html', html.slice(j1)]);
  return parts;
}
function readParts() {
  if (!fs.existsSync(ORDER)) die('Run "unpack" first.');
  return fs.readFileSync(ORDER, 'utf8').split('\n').filter(Boolean).map((f) => [f, fs.readFileSync(path.join(SRC, f), 'utf8')]);
}
function scriptOf(html) { return html.slice(html.indexOf('<script>', html.indexOf('</style>')) + 8, html.lastIndexOf('</script>')); }

const cmd = process.argv[2];
if (cmd === 'unpack') {
  const html = decrypt(), parts = split(html);
  if (parts.map((p) => p[1]).join('') !== html) die('Split did not round-trip; nothing written.');
  if (fs.existsSync(SRC) && process.argv[3] !== '--force') {
    const b = fs.existsSync(BASE) && JSON.parse(fs.readFileSync(BASE, 'utf8'));
    if (b && changed(b).length) die('.trading-src has unpacked edits (' + changed(b).join(', ') + '). Pack them, or re-run with --force to discard.');
  }
  fs.rmSync(SRC, { recursive: true, force: true });
  fs.mkdirSync(path.join(SRC, 'js'), { recursive: true });
  const files = {};
  parts.forEach(([f, t]) => { fs.writeFileSync(path.join(SRC, f), t); files[f] = sha(t); });
  fs.writeFileSync(ORDER, parts.map((p) => p[0]).join('\n') + '\n');
  fs.writeFileSync(BASE, JSON.stringify({ data: sha(fs.readFileSync(DATA)), files }, null, 1));
  console.log('Unpacked ' + parts.length + ' files into .trading-src/ (' + html.length + ' bytes):');
  parts.forEach(([f, t]) => console.log('  ' + f.padEnd(34) + String(t.split('\n').length).padStart(5) + ' lines'));
} else if (cmd === 'pack') {
  const parts = readParts(), html = parts.map((p) => p[1]).join('');
  const b = JSON.parse(fs.readFileSync(BASE, 'utf8'));
  if (sha(fs.readFileSync(DATA)) !== b.data && process.argv[3] !== '--force')
    die('data.json changed since unpack (someone else edited the page). Unpack the new one and redo your edit, or use --force to overwrite.');
  // 1) the page script must parse
  const tmp = path.join(os.tmpdir(), 'trading-check-' + process.pid + '.js');
  fs.writeFileSync(tmp, scriptOf(html));
  try { cp.execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }); }
  catch (e) { die('Script syntax error:\n' + String(e.stderr).replace(new RegExp(tmp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), 'page script')); }
  finally { fs.rmSync(tmp, { force: true }); }
  // 2) the password must not be in any tracked file
  try { const hit = cp.execFileSync('git', ['grep', '-l', '-F', '-e', pw()], { cwd: ROOT, encoding: 'utf8' }).trim(); if (hit) die('Password found in tracked files: ' + hit); } catch (e) { if (e.status !== 1) throw e; }
  // 3) encrypt, then decrypt again to be sure it opens
  fs.writeFileSync(DATA, encrypt(html));
  if (decrypt() !== html) die('Re-decrypt check failed!');
  const files = {}; parts.forEach(([f, t]) => { files[f] = sha(t); });
  fs.writeFileSync(BASE, JSON.stringify({ data: sha(fs.readFileSync(DATA)), files }, null, 1));
  const v = html.match(/Beta Version [\d.]+/);
  console.log('Packed ' + html.length + ' bytes into site/trading/data.json' + (v ? ' (' + v[0] + ')' : '') + '. Script OK, password not in repo.');
} else if (cmd === 'bump') {
  const f = path.join(SRC, 'body.html'), t = fs.readFileSync(f, 'utf8'), m = t.match(/Beta Version (\d+)\.(\d+)\.(\d+)/);
  if (!m) die('Version label not found in body.html');
  const nv = m[1] + '.' + m[2] + '.' + (+m[3] + 1);
  fs.writeFileSync(f, t.replace(m[0], 'Beta Version ' + nv));
  console.log(m[0] + ' -> Beta Version ' + nv);
} else if (cmd === 'status') {
  const b = JSON.parse(fs.readFileSync(BASE, 'utf8')), ch = changed(b);
  console.log(ch.length ? 'Changed since unpack/pack: ' + ch.join(', ') : 'No changes since unpack/pack.');
  if (sha(fs.readFileSync(DATA)) !== b.data) console.log('Warning: data.json changed since unpack.');
} else {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 10).join('\n').replace(/^\/\/ ?/gm, ''));
}
function changed(b) { return readParts().filter(([f, t]) => b.files[f] !== sha(t)).map((p) => p[0]); }
