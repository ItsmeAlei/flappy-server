// Sends the snapshot from content.js to trading.aleiapps.com with your extension key. Talks to no other site.
const SITE = 'https://trading.aleiapps.com';
let foundAt = 0;
// 1.0.3: download the page-reading rules (data only: labels and patterns) on start and every 6 hours; the page reader uses them,
// or its built-in copy if this never works. Also notes when a newer extension version exists.
async function refreshCfg() {
  try {
    const r = await fetch(SITE + '/ext/the5ers-config.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const c = await r.json();
    if (c && typeof c === 'object' && !Array.isArray(c)) chrome.storage.local.set({ cfg: c, cfgAt: Date.now(), latestExt: typeof c.latestExt === 'string' ? c.latestExt.slice(0, 12) : '' });
  } catch (e) {}
}
chrome.runtime.onInstalled.addListener(() => { refreshCfg(); chrome.alarms.create('cfg', { periodInMinutes: 360 }); });
chrome.runtime.onStartup.addListener(() => { refreshCfg(); chrome.alarms.create('cfg', { periodInMinutes: 360 }); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'cfg') refreshCfg(); });
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'diag') {
    // what the page reader saw, so the pop-up can say why nothing is sent (1.0.1)
    const d = msg.diag || {};
    if (d.found) { foundAt = Date.now(); chrome.storage.local.set({ seen: 'Terminal found' + (d.balance ? ', balance' : ', NO balance') + (d.table ? ', positions table' : ', NO positions table') + ' (' + d.frame + ')', seenAt: Date.now() }); }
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
