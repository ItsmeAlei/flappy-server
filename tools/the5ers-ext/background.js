// Sends the snapshot from content.js to trading.aleiapps.com with your extension key. Talks to no other site.
const SITE = 'https://trading.aleiapps.com';
let foundAt = 0;
// 1.0.4 (Al): download the page-reading rules (data only: labels and patterns) when you open trading.aleiapps.com or your
// The5ers terminal, at most once a minute. No timer. The page reader uses them, or its built-in copy if this never works.
let cfgTried = 0;
async function refreshCfg() {
  if (Date.now() - cfgTried < 60000) return; cfgTried = Date.now();
  try {
    const r = await fetch(SITE + '/ext/the5ers-config.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const c = await r.json();
    if (c && typeof c === 'object' && !Array.isArray(c)) chrome.storage.local.set({ cfg: c, cfgAt: Date.now(), latestExt: typeof c.latestExt === 'string' ? c.latestExt.slice(0, 12) : '' });
  } catch (e) {}
}
chrome.runtime.onInstalled.addListener(() => { refreshCfg(); });
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'refresh') { refreshCfg(); return; }
  if (msg && msg.type === 'diag') {
    // what the page reader saw, so the pop-up can say why nothing is sent (1.0.1)
    const d = msg.diag || {};
    if (d.found) { foundAt = Date.now(); chrome.storage.local.set({ seen: d.balance && d.table ? 'Terminal found' : 'Terminal found, but ' + (d.balance ? '' : 'no balance') + (!d.balance && !d.table ? ' and ' : '') + (d.table ? '' : 'no positions table') + ' yet', seenAt: Date.now() }); }
    else if (Date.now() - foundAt > 20000) chrome.storage.local.set({ seen: 'The5ers page open, but the Account Manager (Balance / Positions) was not found. Open the terminal and show the Account Manager panel at the bottom.', seenAt: Date.now() });
    return;
  }
  if (msg && msg.type === 'seen') {
    // which The5ers account is open (account #, program title, platform), so the site can add it for you (1.0.2)
    chrome.storage.local.get(['key'], async (o) => {
      if (!o.key) return;
      try { await fetch(SITE + '/api/live/seen', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + o.key }, body: JSON.stringify(msg.info) }); } catch (e) {}
    });
    return;
  }
  if (msg && msg.type === 'closed') {
    chrome.storage.local.get(['key'], (o) => { if (o.key) fetch(SITE + '/api/live/closed', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + o.key }, body: '{}', keepalive: true }).catch(() => {}); });
    return;
  }
  if (!msg || msg.type !== 'snapshot') return;
  chrome.storage.local.get(['key'], async (o) => {
    const key = o.key || '';
    if (!key) { chrome.storage.local.set({ status: 'Paste your key from the site first.', statusAt: Date.now() }); return; }
    try {
      const r = await fetch(SITE + '/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(msg.snap) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) return; // two frames at once; the next scan sends
      chrome.storage.local.set({ status: r.ok ? 'Sent ' + (msg.snap.positions || []).length + ' position(s), balance ' + (msg.snap.balance || '?') : (j.error || ('Error ' + r.status)), statusAt: Date.now() });
    } catch (e) { chrome.storage.local.set({ status: 'Could not reach the site.', statusAt: Date.now() }); }
  });
});
