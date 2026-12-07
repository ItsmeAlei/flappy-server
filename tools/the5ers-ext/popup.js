const $ = (id) => document.getElementById(id);
function show() { chrome.storage.local.get(['key', 'status', 'statusAt'], (o) => { $('key').value = o.key ? '••••••••' + o.key.slice(-4) : ''; $('st').textContent = o.status ? o.status + (o.statusAt ? ' (' + Math.round((Date.now() - o.statusAt) / 1000) + 's ago)' : '') : 'Not sent yet. Open your The5ers terminal.'; }); }
$('save').onclick = () => { const v = $('key').value.trim(); if (!/^[a-f0-9]{40}$/.test(v)) { $('st').textContent = 'That is not a key from the site (40 letters and digits).'; return; } chrome.storage.local.set({ key: v, status: 'Saved. Open or reload your The5ers terminal tab.', statusAt: Date.now() }, show); };
show();
