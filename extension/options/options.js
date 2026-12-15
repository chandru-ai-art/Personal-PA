import { normalizeDomain } from '../shared/classifier.js';

function sendMsg(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (res) => resolve(res || { ok: false }));
  });
}

async function loadOptions() {
  const res = await sendMsg({ type: 'GET_STATE' });
  if (!res?.ok) return;
  const s = res.settings || {};

  document.getElementById('opt-tracking').checked = s.trackingEnabled !== false;
  document.getElementById('opt-notifs').checked = s.notificationsEnabled !== false;
  document.getElementById('opt-idle').value = String(s.idleThresholdSeconds || 60);

  document.getElementById('opt-yt-bg').checked = s.allowBackgroundPlayback !== false;
  document.getElementById('opt-yt-inactive').checked = Boolean(s.trackInactiveTab);
  document.getElementById('opt-yt-autobreak').checked = s.autoStartBreak !== false;
  document.getElementById('opt-yt-sound').checked = s.soundEnabled !== false;
  document.getElementById('opt-yt-bench').value = String(s.ytBenchmarkMinutes || 25);
  document.getElementById('opt-yt-short').value = String(s.ytShortBreakMinutes || 5);
  document.getElementById('opt-yt-long').value = String(s.ytLongBreakMinutes || 15);

  const sitesList = document.getElementById('custom-sites-list');
  const sites = s.customSites || [];
  sitesList.replaceChildren(
    ...(sites.length
      ? sites.map((site, idx) => {
          const domain = typeof site === 'string' ? site : site.domain;
          const cat = typeof site === 'object' ? (site.category || 'Custom Learning') : 'Custom Learning';
          const row = document.createElement('div');
          row.className = 'ext-list-item';
          const label = document.createElement('span');
          label.textContent = `${domain} (${cat})`;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'ext-btn ext-btn-sm';
          rm.textContent = 'Remove';
          rm.addEventListener('click', async () => {
            const next = sites.filter((_, i) => i !== idx);
            await sendMsg({ type: 'UPDATE_SETTINGS', patch: { customSites: next } });
            loadOptions();
          });
          row.append(label, rm);
          return row;
        })
      : [Object.assign(document.createElement('span'), { className: 'ext-muted', textContent: 'No custom websites configured.' })])
  );

  const originsList = document.getElementById('custom-origins-list');
  const origins = s.customAppOrigins || [];
  originsList.replaceChildren(
    ...(origins.length
      ? origins.map((orig, idx) => {
          const row = document.createElement('div');
          row.className = 'ext-list-item';
          const label = document.createElement('span');
          label.textContent = orig;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'ext-btn ext-btn-sm';
          rm.textContent = 'Remove';
          rm.addEventListener('click', async () => {
            const next = origins.filter((_, i) => i !== idx);
            await sendMsg({ type: 'UPDATE_SETTINGS', patch: { customAppOrigins: next } });
            loadOptions();
          });
          row.append(label, rm);
          return row;
        })
      : [Object.assign(document.createElement('span'), { className: 'ext-muted', textContent: 'Using default origins only.' })])
  );
}

function setStatus(text) {
  document.getElementById('opt-status-msg').textContent = text;
}

document.getElementById('btn-save-general').addEventListener('click', async () => {
  await sendMsg({
    type: 'UPDATE_SETTINGS',
    patch: {
      trackingEnabled: document.getElementById('opt-tracking').checked,
      notificationsEnabled: document.getElementById('opt-notifs').checked,
      idleThresholdSeconds: Math.max(15, Number(document.getElementById('opt-idle').value || 60)),
    },
  });
  setStatus('General settings saved.');
});

document.getElementById('btn-save-yt').addEventListener('click', async () => {
  await sendMsg({
    type: 'UPDATE_SETTINGS',
    patch: {
      allowBackgroundPlayback: document.getElementById('opt-yt-bg').checked,
      trackInactiveTab: document.getElementById('opt-yt-inactive').checked,
      autoStartBreak: document.getElementById('opt-yt-autobreak').checked,
      soundEnabled: document.getElementById('opt-yt-sound').checked,
      ytBenchmarkMinutes: Math.max(1, Number(document.getElementById('opt-yt-bench').value || 25)),
      ytShortBreakMinutes: Math.max(1, Number(document.getElementById('opt-yt-short').value || 5)),
      ytLongBreakMinutes: Math.max(5, Number(document.getElementById('opt-yt-long').value || 15)),
    },
  });
  setStatus('YouTube Study settings saved.');
});

document.getElementById('btn-add-site').addEventListener('click', async () => {
  const domain = normalizeDomain(document.getElementById('opt-custom-domain').value);
  const category = document.getElementById('opt-custom-cat').value.trim() || 'Custom Learning';
  if (!domain) {
    setStatus('Enter a valid domain name.');
    return;
  }
  await sendMsg({ type: 'ADD_CUSTOM_SITE', domain, category });
  document.getElementById('opt-custom-domain').value = '';
  setStatus(`Added ${domain}`);
  loadOptions();
});

document.getElementById('btn-add-origin').addEventListener('click', async () => {
  const raw = document.getElementById('opt-app-origin').value.trim();
  let origin;
  try {
    origin = new URL(raw).origin;
  } catch {
    setStatus('Enter a valid origin URL (e.g., https://app.example.com).');
    return;
  }
  if (chrome.permissions?.request) {
    await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
  }
  const res = await sendMsg({ type: 'GET_STATE' });
  const existing = res?.settings?.customAppOrigins || [];
  if (!existing.includes(origin)) {
    await sendMsg({ type: 'UPDATE_SETTINGS', patch: { customAppOrigins: [...existing, origin] } });
  }
  document.getElementById('opt-app-origin').value = '';
  setStatus(`Allowlisted ${origin}`);
  loadOptions();
});

document.getElementById('btn-clear-ext').addEventListener('click', async () => {
  await sendMsg({ type: 'CLEAR_EXT_DATA' });
  setStatus('Cleared local extension queue and sessions.');
});

loadOptions();
