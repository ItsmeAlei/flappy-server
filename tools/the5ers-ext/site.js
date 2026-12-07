// Runs on trading.aleiapps.com only (1.0.5). Reads nothing from the page. It:
//  - asks the extension to fetch the latest page-reading rules,
//  - shows the site what the extension knows (version, key saved or not, what it saw in the terminal, last send result),
//  - takes the extension key from the site's own "Make my extension key" button, so there is nothing to paste.
(function () {
  'use strict';
  function report() {
    try {
      chrome.storage.local.get(['key', 'status', 'statusAt', 'seen', 'seenAt', 'cfgAt'], function (o) {
        var d = { ver: chrome.runtime.getManifest().version, hasKey: !!o.key, keyEnd: o.key ? o.key.slice(-4) : '', status: o.status || '', statusAt: o.statusAt || 0, seen: o.seen || '', seenAt: o.seenAt || 0, cfgAt: o.cfgAt || 0, now: Date.now() };
        if (!document.documentElement.hasAttribute('data-aleiapps-ext')) attach();
        document.documentElement.setAttribute('data-aleiapps-ext', d.ver);
        window.postMessage({ source: 'aleiapps-ext', type: 'status', d: d }, location.origin);
      });
    } catch (e) {}
  }
  function onMsg(e) {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.source !== 'aleiapps-page') return;
    if (e.data.type === 'key' && /^[a-f0-9]{40}$/.test(String(e.data.key || ''))) {
      chrome.storage.local.set({ key: e.data.key, status: 'Key received from the site. Open or reload your The5ers terminal tab.', statusAt: Date.now() }, report);
    } else if (e.data.type === 'ping') report();
  }
  // The site's unlock screen rewrites the page (document.open/write), which drops listeners; re-attach when that happens.
  function attach() { window.removeEventListener('message', onMsg); window.addEventListener('message', onMsg); }
  attach();
  try { chrome.runtime.sendMessage({ type: 'refresh' }); } catch (e) {}
  report(); setInterval(function () { if (!document.documentElement.hasAttribute('data-aleiapps-ext')) attach(); report(); }, 5000);
})();
