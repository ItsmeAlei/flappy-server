// Runs on trading.aleiapps.com only: tells the extension to fetch the latest page-reading rules (1.0.4). Reads nothing on the page.
try { chrome.runtime.sendMessage({ type: 'refresh' }); } catch (e) {}
