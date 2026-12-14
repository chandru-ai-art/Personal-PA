/**
 * Personal PA Origin Bridge Content Script
 * - Runs only on allowlisted Personal PA web app origins
 * - Enforces strict window/origin checks before relaying to background service worker
 */
(() => {
  const WEB_CHANNEL = 'ppa-web-to-ext';
  const EXT_CHANNEL = 'ppa-ext-to-web';
  const pageOrigin = window.location.origin;

  // Announce extension presence to Personal PA web app
  window.postMessage({
    channel: EXT_CHANNEL,
    type: 'EXT_READY',
    version: '3.0.0',
  }, pageOrigin);

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== pageOrigin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object' || msg.channel !== WEB_CHANNEL) return;

    if (msg.type === 'PULL_EVENTS') {
      chrome.runtime.sendMessage({ type: 'BRIDGE_PULL_EVENTS' }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) return;
        window.postMessage({
          channel: EXT_CHANNEL,
          type: 'EVENTS_BATCH',
          requestId: msg.requestId || '',
          events: res.events || [],
        }, pageOrigin);
      });
    } else if (msg.type === 'ACK_EVENTS') {
      chrome.runtime.sendMessage({
        type: 'BRIDGE_ACK_EVENTS',
        ackedEventIds: Array.isArray(msg.ackedEventIds) ? msg.ackedEventIds : [],
        subjects: Array.isArray(msg.subjects) ? msg.subjects : null,
      }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) return;
        window.postMessage({
          channel: EXT_CHANNEL,
          type: 'ACK_CONFIRMED',
          requestId: msg.requestId || '',
          acked: res.acked || 0,
        }, pageOrigin);
      });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'PPA_PUSH_BATCH_TO_PAGE' && Array.isArray(msg.events)) {
      window.postMessage({
        channel: EXT_CHANNEL,
        type: 'EVENTS_BATCH',
        events: msg.events,
      }, pageOrigin);
    }
  });
})();
