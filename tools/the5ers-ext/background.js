// Sends the snapshot from content.js to trading.aleiapps.com with your extension key. Talks to no other site.
const SITE = 'https://trading.aleiapps.com';
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== 'snapshot') return;
  chrome.storage.local.get(['key'], async (o) => {
    const key = o.key || '';
    if (!key) { chrome.storage.local.set({ status: 'Paste your key from the site first.', statusAt: Date.now() }); return; }
    try {
      const r = await fetch(SITE + '/api/live/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(msg.snap) });
      const j = await r.json().catch(() => ({}));
      chrome.storage.local.set({ status: r.ok ? 'Sent ' + (msg.snap.positions || []).length + ' position(s), balance ' + (msg.snap.balance || '?') : (j.error || ('Error ' + r.status)), statusAt: Date.now() });
    } catch (e) { chrome.storage.local.set({ status: 'Could not reach the site.', statusAt: Date.now() }); }
  });
});
