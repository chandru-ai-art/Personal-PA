/**
 * Shared UI Controller for Extension Popup & Side Panel
 */
import { formatHms, getExtTimerMetrics } from './ext-timer.js';
import { getYouTubeStudyMetrics } from './yt-study-engine.js';

function playExtChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0.08, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.36);
    });
  } catch {
    // ignore
  }
}

function sendMsg(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false });
    });
  });
}

export function initStudyExtensionView(rootEl, { isSidePanel = false } = {}) {
  let selectedMode = 'pomodoro';
  let timerTitle = '';
  let tickInterval = null;
  let lastState = null;

  async function refresh() {
    const state = await sendMsg({ type: 'GET_STATE' });
    if (!state?.ok) return;
    lastState = state;
    render(state);
  }

  function renderClockOnly() {
    if (lastState?.timer) {
      const clock = rootEl.querySelector('#ext-clock-display');
      if (clock) {
        const m = getExtTimerMetrics(lastState.timer, Date.now());
        const sec = lastState.timer.mode === 'stopwatch'
          ? Math.floor(m.elapsedMs / 1000)
          : Math.ceil(m.remainingMs / 1000);
        clock.textContent = formatHms(sec);
        if (m.targetMs && m.elapsedMs >= m.targetMs) {
          refresh();
          return;
        }
      }
    }

    if (lastState?.ytState) {
      const ym = getYouTubeStudyMetrics(lastState.ytState, lastState.settings, Date.now());
      const ytPlayEl = rootEl.querySelector('#ext-yt-playback');
      const ytTabEl = rootEl.querySelector('#ext-yt-tabopen');
      const ytBrkEl = rootEl.querySelector('#ext-yt-break-clock');
      if (ytPlayEl) ytPlayEl.textContent = formatHms(Math.floor(ym.blockPlaybackMs / 1000));
      if (ytTabEl) ytTabEl.textContent = formatHms(Math.floor(ym.tabOpenMs / 1000));
      if (ytBrkEl) ytBrkEl.textContent = formatHms(Math.ceil(ym.breakRemainingMs / 1000));
      if (
        (lastState.ytState.phase === 'studying' && ym.remainingToBenchmarkMs === 0 && ym.isCountingPlayback) ||
        ((lastState.ytState.phase === 'short_break' || lastState.ytState.phase === 'long_break') && ym.breakRemainingMs === 0)
      ) {
        refresh();
      }
    }
  }

  function render(state) {
    const { settings, timer, ytState, queueCounts, subjects, recentSessions, activeSite } = state;

    const headerActions = [
      !isSidePanel
        ? `<button class="ext-btn ext-btn-sm" id="btn-open-sidepanel" type="button">Side Panel</button>`
        : '',
      `<button class="ext-btn ext-btn-sm" id="btn-open-options" type="button">Settings</button>`,
    ].join('');

    const siteBadge = !settings.trackingEnabled
      ? '<span class="ext-badge ext-badge-warn">Tracking Paused</span>'
      : activeSite?.permitted
        ? `<span class="ext-badge ext-badge-ok">${escapeHtml(activeSite.category)} · ${escapeHtml(activeSite.domain)}</span>`
        : '<span class="ext-badge ext-badge-muted">Not a study site</span>';

    const subjectOptions = [
      '<option value="">General Study</option>',
      ...(subjects || []).map((s) =>
        `<option value="${escapeHtml(s.id)}" ${settings.selectedSubjectId === s.id ? 'selected' : ''}>${escapeHtml(s.title)}</option>`
      ),
    ].join('');

    let timerCardHtml = '';
    if (!timer) {
      timerCardHtml = `
        <div class="ext-card">
          <div class="ext-modes" role="radiogroup" aria-label="Timer mode">
            <button type="button" class="ext-mode-btn ${selectedMode === 'pomodoro' ? 'active' : ''}" data-mode="pomodoro">Pomodoro</button>
            <button type="button" class="ext-mode-btn ${selectedMode === 'countdown' ? 'active' : ''}" data-mode="countdown">Countdown</button>
            <button type="button" class="ext-mode-btn ${selectedMode === 'stopwatch' ? 'active' : ''}" data-mode="stopwatch">Stopwatch</button>
          </div>
          <div class="ext-field">
            <label for="ext-subject-select">Subject</label>
            <select id="ext-subject-select" class="ext-select">${subjectOptions}</select>
          </div>
          <div class="ext-field">
            <label for="ext-timer-title">Session Title</label>
            <input id="ext-timer-title" class="ext-input" type="text" placeholder="Study focus session..." value="${escapeHtml(timerTitle)}" />
          </div>
          <div class="ext-btn-row">
            <button id="btn-start-timer" class="ext-btn ext-btn-primary" type="button">Start Timer</button>
          </div>
        </div>
      `;
    } else {
      const m = getExtTimerMetrics(timer, Date.now());
      const sec = timer.mode === 'stopwatch' ? Math.floor(m.elapsedMs / 1000) : Math.ceil(m.remainingMs / 1000);
      const phaseText = timer.phase === 'short_break' ? 'Short Break' : (timer.mode === 'pomodoro' ? `Focus #${timer.focusBlockIndex}` : timer.mode);
      timerCardHtml = `
        <div class="ext-card">
          <div class="ext-row">
            <strong>${escapeHtml(timer.title)}</strong>
            <span class="ext-badge ${timer.status === 'running' ? 'ext-badge-ok' : 'ext-badge-warn'}">${escapeHtml(phaseText)} · ${timer.status}</span>
          </div>
          <div id="ext-clock-display" class="ext-clock">${formatHms(sec)}</div>
          <div class="ext-btn-row">
            <button id="btn-pause-resume" class="ext-btn" type="button">${timer.status === 'running' ? 'Pause' : 'Resume'}</button>
            <button id="btn-stop-timer" class="ext-btn ext-btn-primary" type="button">Stop &amp; Save</button>
          </div>
        </div>
      `;
    }

    const recentHtml = isSidePanel ? `
      <div class="ext-card">
        <div class="ext-row" style="margin-bottom:8px;">
          <strong>Recent Extension Sessions</strong>
          <span class="ext-muted">${(recentSessions || []).length} saved</span>
        </div>
        <div class="ext-list">
          ${(recentSessions || []).length === 0
            ? '<span class="ext-muted">No sessions recorded by extension yet.</span>'
            : recentSessions.map((s) => `
              <div class="ext-list-item">
                <span>${escapeHtml(s.title)}</span>
                <span class="ext-muted">${Math.max(1, Math.round((s.durationSeconds || 0) / 60))}m</span>
              </div>
            `).join('')}
        </div>
      </div>
    ` : '';

    const ytHtml = renderYouTubeCard(ytState, settings);

    rootEl.innerHTML = `
      <header class="ext-header">
        <div class="ext-brand">
          <img src="../icons/icon-48.png" alt="Personal PA" />
          <div>
            <h1>Personal PA Study</h1>
            <p>${settings.lastSyncedAt ? 'Synced' : 'Offline-ready'}</p>
          </div>
        </div>
        <div class="ext-btn-row">${headerActions}</div>
      </header>

      ${ytHtml}

      ${timerCardHtml}

      <div class="ext-card">
        <div class="ext-row" style="margin-bottom:8px;">
          <span class="ext-muted">Current Site</span>
          ${siteBadge}
        </div>
        <div class="ext-btn-row">
          <button id="btn-toggle-tracking" class="ext-btn ext-btn-sm" type="button">
            ${settings.trackingEnabled ? 'Pause Tracking' : 'Resume Tracking'}
          </button>
          <button id="btn-sync-now" class="ext-btn ext-btn-sm" type="button">
            Sync Queue (${queueCounts?.pending || 0})
          </button>
        </div>
      </div>

      ${recentHtml}
    `;

    rootEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedMode = btn.getAttribute('data-mode');
        render(state);
      });
    });

    const titleEl = rootEl.querySelector('#ext-timer-title');
    titleEl?.addEventListener('input', () => { timerTitle = titleEl.value; });

    const subjEl = rootEl.querySelector('#ext-subject-select');
    subjEl?.addEventListener('change', async () => {
      await sendMsg({ type: 'UPDATE_SETTINGS', patch: { selectedSubjectId: subjEl.value } });
    });

    rootEl.querySelector('#btn-start-timer')?.addEventListener('click', async () => {
      const subjTitle = subjEl?.selectedOptions?.[0]?.textContent || '';
      const finalTitle = (titleEl?.value || '').trim() || (subjEl?.value ? subjTitle : 'Study Focus');
      await sendMsg({
        type: 'START_TIMER',
        config: {
          mode: selectedMode,
          title: finalTitle,
          subjectId: subjEl?.value || '',
        },
      });
      await refresh();
    });

    rootEl.querySelector('#btn-pause-resume')?.addEventListener('click', async () => {
      await sendMsg({ type: timer.status === 'running' ? 'PAUSE_TIMER' : 'RESUME_TIMER' });
      await refresh();
    });

    rootEl.querySelector('#btn-stop-timer')?.addEventListener('click', async () => {
      await sendMsg({ type: 'STOP_TIMER' });
      await refresh();
    });

    rootEl.querySelector('#btn-toggle-tracking')?.addEventListener('click', async () => {
      await sendMsg({ type: 'UPDATE_SETTINGS', patch: { trackingEnabled: !settings.trackingEnabled } });
      await refresh();
    });

    rootEl.querySelector('#btn-sync-now')?.addEventListener('click', async () => {
      await sendMsg({ type: 'FORCE_SYNC' });
      await refresh();
    });

    rootEl.querySelector('#btn-open-options')?.addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });

    rootEl.querySelector('#btn-open-sidepanel')?.addEventListener('click', async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.windowId && chrome.sidePanel?.open) {
        await chrome.sidePanel.open({ windowId: tab.windowId });
        window.close();
      }
    });

    rootEl.querySelector('#btn-yt-start-break')?.addEventListener('click', async () => {
      await sendMsg({ type: 'YT_START_BREAK' });
      await refresh();
    });
    rootEl.querySelector('#btn-yt-skip-break')?.addEventListener('click', async () => {
      await sendMsg({ type: 'YT_SKIP_BREAK' });
      await refresh();
    });
    rootEl.querySelector('#btn-yt-resume-study')?.addEventListener('click', async () => {
      await sendMsg({ type: 'YT_RESUME_STUDY' });
      await refresh();
    });
    rootEl.querySelector('#btn-yt-reset')?.addEventListener('click', async () => {
      await sendMsg({ type: 'YT_RESET_SESSION' });
      await refresh();
    });
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'YT_PLAY_CHIME') playExtChime();
  });

  refresh();
  tickInterval = setInterval(renderClockOnly, 1000);
  window.addEventListener('unload', () => clearInterval(tickInterval));
}

function renderYouTubeCard(ytState, settings) {
  if (!ytState) return '';
  const ym = getYouTubeStudyMetrics(ytState, settings, Date.now());
  const statusText = ytState.phase === 'short_break'
    ? 'Short Break'
    : ytState.phase === 'long_break'
      ? 'Long Break'
      : ytState.phase === 'break_ready'
        ? 'Benchmark Reached'
        : ytState.phase === 'break_finished'
          ? 'Break Finished'
          : ytState.isBuffering
            ? 'Buffering (Paused)'
            : ym.isCountingPlayback
              ? 'Counting Playback'
              : 'Playback Paused';

  const isBreakPhase = ['short_break', 'long_break', 'break_ready', 'break_finished'].includes(ytState.phase);
  const badgeClass = isBreakPhase
    ? 'ext-badge-ok'
    : ym.isCountingPlayback
      ? 'ext-badge-ok'
      : 'ext-badge-warn';

  let breakControls = '';
  if (ytState.phase === 'break_ready') {
    breakControls = `
      <div class="ext-btn-row" style="margin-top:8px;">
        <button id="btn-yt-start-break" class="ext-btn ext-btn-primary" type="button">Start Break</button>
        <button id="btn-yt-skip-break" class="ext-btn" type="button">Skip Break</button>
      </div>
    `;
  } else if (ytState.phase === 'short_break' || ytState.phase === 'long_break') {
    breakControls = `
      <div id="ext-yt-break-clock" class="ext-clock">${formatHms(Math.ceil(ym.breakRemainingMs / 1000))}</div>
      <div class="ext-btn-row">
        <button id="btn-yt-skip-break" class="ext-btn" type="button">Skip Break</button>
      </div>
    `;
  } else if (ytState.phase === 'break_finished') {
    breakControls = `
      <div class="ext-btn-row" style="margin-top:8px;">
        <button id="btn-yt-resume-study" class="ext-btn ext-btn-primary" type="button">Resume Studying</button>
        <button id="btn-yt-reset" class="ext-btn" type="button">Dismiss</button>
      </div>
    `;
  }

  return `
    <div class="ext-card">
      <div class="ext-row" style="margin-bottom:6px;">
        <strong>YouTube Study Mode</strong>
        <span class="ext-badge ${badgeClass}">${escapeHtml(statusText)}</span>
      </div>
      <div class="ext-muted" style="margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        ${escapeHtml(ytState.videoTitle)} · ${escapeHtml(ytState.channelName)}
      </div>
      <div class="ext-row" style="font-size:12px;">
        <span>Playback: <strong id="ext-yt-playback">${formatHms(Math.floor(ym.blockPlaybackMs / 1000))}</strong> / ${Math.round(ym.benchmarkMs / 60000)}m</span>
        <span class="ext-muted">Tab open: <span id="ext-yt-tabopen">${formatHms(Math.floor(ym.tabOpenMs / 1000))}</span></span>
      </div>
      ${breakControls}
    </div>
  `;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
