/**
 * Personal PA Study Companion — Chrome MV3 Background Service Worker
 * - Recovers cleanly after MV3 service worker suspension using chrome.storage.local, IndexedDB, and chrome.alarms
 * - Tracks permitted study websites only (no passwords, forms, or unrelated history)
 * - Queues activity & session events offline and syncs idempotently via content-bridge
 */
import { classifyUrl, isAllowlistedAppOrigin } from './shared/classifier.js';
import {
  clearExtData,
  enqueueEvent,
  getPendingEvents,
  getQueueCounts,
  getRecentExtSessions,
  getSubjectsCache,
  markEventsAcked,
  markEventsAttempted,
  saveExtSession,
  saveSubjectsCache,
} from './shared/ext-db.js';
import {
  createExtTimer,
  getExtPhaseTargetMs,
  getExtTimerMetrics,
  hhmmLocal,
  pauseExtTimer,
  resumeExtTimer,
  todayLocalDate,
} from './shared/ext-timer.js';
import {
  DEFAULT_YT_SETTINGS,
  applyYouTubeEvent,
  createYouTubeStudyState,
  getYouTubeStudyMetrics,
  reconcileYouTubeStudy,
  shouldCountPlayback,
  skipOrResumeFromBreak,
  startBreakNow,
} from './shared/yt-study-engine.js';

const ALARM_TIMER_END = 'ppa_study_timer_phase_end';
const ALARM_HEARTBEAT = 'ppa_study_heartbeat';
const ALARM_YT_BENCHMARK = 'ppa_yt_benchmark';
const ALARM_YT_BREAK_END = 'ppa_yt_break_end';

const DEFAULT_SETTINGS = {
  trackingEnabled: true,
  idleThresholdSeconds: 60,
  selectedSubjectId: '',
  customSites: [],
  customAppOrigins: [],
  notificationsEnabled: true,
  lastSyncedAt: null,
  ...DEFAULT_YT_SETTINGS,
};

async function getSettings() {
  const res = await chrome.storage.local.get('extSettings');
  return { ...DEFAULT_SETTINGS, ...(res.extSettings || {}) };
}

async function saveSettings(patch) {
  const cur = await getSettings();
  const next = { ...cur, ...patch };
  await chrome.storage.local.set({ extSettings: next });
  return next;
}

async function getStoredTimer() {
  const res = await chrome.storage.local.get('extActiveTimer');
  return res.extActiveTimer || null;
}

async function setStoredTimer(timer) {
  if (!timer) {
    await chrome.storage.local.remove('extActiveTimer');
    await chrome.alarms.clear(ALARM_TIMER_END);
  } else {
    await chrome.storage.local.set({ extActiveTimer: timer });
    await scheduleTimerAlarm(timer);
  }
}

async function scheduleTimerAlarm(timer) {
  await chrome.alarms.clear(ALARM_TIMER_END);
  if (!timer || timer.status !== 'running') return;
  const targetMs = getExtPhaseTargetMs(timer);
  if (targetMs === null) return;
  const remainingMs = Math.max(1000, targetMs - Number(timer.accumulatedPhaseMs || 0));
  const when = Number(timer.segmentStartedAtMs || Date.now()) + remainingMs;
  chrome.alarms.create(ALARM_TIMER_END, { when });
}

async function persistStudySession({ id, title, subjectId, mode, date, startTime, endTime, durationSeconds, plannedSeconds }) {
  const sessionRecord = {
    id,
    title: String(title || 'Study Session').slice(0, 200),
    subjectId: String(subjectId || ''),
    topicId: '',
    mode: mode || 'pomodoro',
    date: date || todayLocalDate(),
    startTime: startTime || '',
    endTime: endTime || '',
    durationSeconds: Math.max(1, Math.round(durationSeconds)),
    plannedSeconds: Math.max(0, Math.round(plannedSeconds || 0)),
    breaksTaken: 0,
    notes: 'Tracked by Personal PA Chrome Extension',
    status: 'completed',
    createdAt: new Date().toISOString(),
  };
  await saveExtSession(sessionRecord);
  await enqueueEvent({
    eventId: `evt_ses_${id}`,
    kind: 'study_session',
    payload: sessionRecord,
  });
  return sessionRecord;
}

async function reconcileActiveTimer() {
  let timer = await getStoredTimer();
  if (!timer || timer.status !== 'running') return timer;

  const nowMs = Date.now();
  const targetMs = getExtPhaseTargetMs(timer);
  if (targetMs === null) return timer;

  const delta = Math.max(0, nowMs - Number(timer.segmentStartedAtMs || nowMs));
  const rawElapsed = Number(timer.accumulatedPhaseMs || 0) + delta;
  if (rawElapsed < targetMs) return timer;

  const settings = await getSettings();

  if (timer.mode === 'countdown') {
    if (!timer.savedBlockIds.includes(timer.sessionId)) {
      await persistStudySession({
        id: timer.sessionId,
        title: timer.title,
        subjectId: timer.subjectId,
        mode: 'countdown',
        date: timer.date,
        startTime: timer.initialStartTime,
        endTime: hhmmLocal(nowMs),
        durationSeconds: timer.targetSeconds,
        plannedSeconds: timer.targetSeconds,
      });
    }
    if (settings.notificationsEnabled) {
      chrome.notifications.create(`cd_${timer.sessionId}`, {
        type: 'basic',
        iconUrl: 'icons/icon-128.png',
        title: 'Study Countdown Complete',
        message: `${timer.title} finished and is queued for Personal PA.`,
      });
    }
    await setStoredTimer(null);
    return null;
  }

  // Pomodoro phase completion
  if (timer.phase === 'focus') {
    const blockId = `${timer.sessionId}_b${timer.focusBlockIndex || 1}`;
    if (!timer.savedBlockIds.includes(blockId)) {
      await persistStudySession({
        id: blockId,
        title: `${timer.title} (Focus #${timer.focusBlockIndex || 1})`,
        subjectId: timer.subjectId,
        mode: 'pomodoro',
        date: timer.date,
        startTime: timer.initialStartTime,
        endTime: hhmmLocal(nowMs),
        durationSeconds: timer.focusSeconds,
        plannedSeconds: timer.focusSeconds,
      });
      timer.savedBlockIds.push(blockId);
    }

    const phaseEndMs = Number(timer.segmentStartedAtMs || nowMs) + Math.max(0, targetMs - Number(timer.accumulatedPhaseMs || 0));
    const sleptPastBreak = nowMs - phaseEndMs > timer.shortBreakSeconds * 1000 + 5000;
    if (sleptPastBreak) {
      timer = {
        ...timer,
        phase: 'focus',
        focusBlockIndex: (timer.focusBlockIndex || 1) + 1,
        status: 'paused',
        accumulatedPhaseMs: 0,
        segmentStartedAtMs: null,
        pausedAtMs: nowMs,
      };
    } else {
      timer = {
        ...timer,
        phase: 'short_break',
        status: 'running',
        accumulatedPhaseMs: 0,
        segmentStartedAtMs: phaseEndMs,
      };
    }

    if (settings.notificationsEnabled) {
      chrome.notifications.create(`pomo_${blockId}`, {
        type: 'basic',
        iconUrl: 'icons/icon-128.png',
        title: 'Focus Block Saved — Take a Break',
        message: `${timer.title} block completed. Break time is tracked separately.`,
      });
    }
    await setStoredTimer(timer);
    return timer;
  }

  // Short break finished
  const nextTimer = {
    ...timer,
    phase: 'focus',
    focusBlockIndex: (timer.focusBlockIndex || 1) + 1,
    status: 'paused',
    accumulatedPhaseMs: 0,
    segmentStartedAtMs: null,
    pausedAtMs: nowMs,
  };
  if (settings.notificationsEnabled) {
    chrome.notifications.create(`brk_${timer.sessionId}_${timer.focusBlockIndex}`, {
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: 'Break Complete',
      message: 'Ready to resume your next study focus block.',
    });
  }
  await setStoredTimer(nextTimer);
  return nextTimer;
}

// --- Active Permitted Website Segment Tracking ---
async function flushActiveSiteSegment({ keepRunning = false } = {}) {
  const res = await chrome.storage.local.get('activeSiteSegment');
  const seg = res.activeSiteSegment;
  if (!seg || !seg.startedAtMs) return;

  const nowMs = Date.now();
  const durationSeconds = Math.floor((nowMs - Number(seg.startedAtMs)) / 1000);

  if (durationSeconds >= 5) {
    const eventId = `evt_act_${seg.startedAtMs}_${seg.domain.replace(/[^a-z0-9]/g, '')}`;
    await enqueueEvent({
      eventId,
      kind: 'activity_log',
      payload: {
        id: eventId,
        source: seg.source,
        domain: seg.domain,
        urlOrVideoId: seg.urlOrVideoId,
        title: String(seg.title || seg.domain).slice(0, 200),
        channelOrCategory: seg.category,
        subjectId: seg.subjectId || '',
        date: seg.date || todayLocalDate(seg.startedAtMs),
        startTime: seg.startTime || hhmmLocal(seg.startedAtMs),
        durationSeconds,
        productive: true,
        status: 'logged',
      },
    });
  }

  if (keepRunning) {
    await chrome.storage.local.set({
      activeSiteSegment: {
        ...seg,
        startedAtMs: nowMs,
        date: todayLocalDate(nowMs),
        startTime: hhmmLocal(nowMs),
      },
    });
  } else {
    await chrome.storage.local.remove('activeSiteSegment');
  }
}

async function evaluateActiveTab() {
  const settings = await getSettings();
  if (!settings.trackingEnabled) {
    await flushActiveSiteSegment({ keepRunning: false });
    return null;
  }

  const idleState = await new Promise((resolve) => {
    chrome.idle.queryState(Number(settings.idleThresholdSeconds || 60), resolve);
  });
  if (idleState !== 'active') {
    await flushActiveSiteSegment({ keepRunning: false });
    return null;
  }

  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs[0];
  if (!tab || !tab.url) {
    await flushActiveSiteSegment({ keepRunning: false });
    return null;
  }

  const win = await chrome.windows.get(tab.windowId).catch(() => null);
  if (!win || !win.focused) {
    await flushActiveSiteSegment({ keepRunning: false });
    return null;
  }

  const classified = classifyUrl(tab.url, settings.customSites);
  if (!classified.permitted) {
    await flushActiveSiteSegment({ keepRunning: false });
    return { permitted: false, domain: '' };
  }

  const curRes = await chrome.storage.local.get('activeSiteSegment');
  const cur = curRes.activeSiteSegment;
  if (cur && cur.domain === classified.domain && cur.urlOrVideoId === classified.urlOrVideoId) {
    return { ...classified, active: true };
  }

  await flushActiveSiteSegment({ keepRunning: false });
  const nowMs = Date.now();
  const activeTimer = await getStoredTimer();
  const subjectId = activeTimer?.subjectId || settings.selectedSubjectId || '';

  await chrome.storage.local.set({
    activeSiteSegment: {
      ...classified,
      title: String(tab.title || classified.domain).slice(0, 200),
      subjectId,
      startedAtMs: nowMs,
      date: todayLocalDate(nowMs),
      startTime: hhmmLocal(nowMs),
    },
  });
  return { ...classified, active: true };
}

async function pushSyncToOpenAppTabs() {
  const pending = await getPendingEvents(50);
  if (pending.length === 0) return;

  const settings = await getSettings();
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.url) continue;
    let origin;
    try {
      origin = new URL(tab.url).origin;
    } catch {
      continue;
    }
    if (!isAllowlistedAppOrigin(origin, settings.customAppOrigins)) continue;
    chrome.tabs.sendMessage(tab.id, {
      type: 'PPA_PUSH_BATCH_TO_PAGE',
      events: pending,
    }).catch(() => {});
  }
}

async function getStoredYtState() {
  const res = await chrome.storage.local.get('ytStudyState');
  return res.ytStudyState || null;
}

async function scheduleYouTubeAlarms(state, settings) {
  await chrome.alarms.clear(ALARM_YT_BENCHMARK);
  await chrome.alarms.clear(ALARM_YT_BREAK_END);
  if (!state) return;
  const m = getYouTubeStudyMetrics(state, settings, Date.now());
  if (state.phase === 'studying' && shouldCountPlayback(state, settings) && m.remainingToBenchmarkMs > 0) {
    chrome.alarms.create(ALARM_YT_BENCHMARK, { when: Date.now() + Math.max(1000, m.remainingToBenchmarkMs) });
  } else if ((state.phase === 'short_break' || state.phase === 'long_break') && m.breakRemainingMs > 0) {
    chrome.alarms.create(ALARM_YT_BREAK_END, { when: Date.now() + Math.max(1000, m.breakRemainingMs) });
  }
}

async function setStoredYtState(state, settings) {
  if (!state) {
    await chrome.storage.local.remove('ytStudyState');
    await chrome.alarms.clear(ALARM_YT_BENCHMARK);
    await chrome.alarms.clear(ALARM_YT_BREAK_END);
    return;
  }
  await chrome.storage.local.set({ ytStudyState: state });
  await scheduleYouTubeAlarms(state, settings);
}

async function reconcileAndPersistYtState() {
  const state = await getStoredYtState();
  if (!state) return null;
  const settings = await getSettings();
  const { nextState, sessionsToSave, notifications } = reconcileYouTubeStudy(state, settings, Date.now());

  for (const sess of sessionsToSave) {
    await persistStudySession({
      id: sess.id,
      title: sess.title,
      subjectId: sess.subjectId,
      mode: sess.mode,
      date: todayLocalDate(),
      startTime: hhmmLocal(Date.now() - sess.durationSeconds * 1000),
      endTime: hhmmLocal(Date.now()),
      durationSeconds: sess.durationSeconds,
      plannedSeconds: sess.plannedSeconds,
    });
    const actId = `evt_yt_${sess.id}`;
    await enqueueEvent({
      eventId: actId,
      kind: 'activity_log',
      payload: {
        id: actId,
        source: 'youtube',
        domain: 'youtube.com',
        urlOrVideoId: sess.videoId || '',
        title: sess.title,
        channelOrCategory: sess.channelName || 'YouTube',
        subjectId: sess.subjectId || '',
        date: todayLocalDate(),
        startTime: hhmmLocal(Date.now() - sess.durationSeconds * 1000),
        durationSeconds: sess.durationSeconds,
        productive: true,
        status: 'logged',
      },
    });
  }

  for (const n of notifications) {
    if (settings.notificationsEnabled !== false) {
      chrome.notifications.create(n.key, {
        type: 'basic',
        iconUrl: 'icons/icon-128.png',
        title: n.title,
        message: n.message,
        silent: settings.soundEnabled === false,
      });
    }
    if (settings.soundEnabled !== false) {
      chrome.runtime.sendMessage({ type: 'YT_PLAY_CHIME' }).catch(() => {});
    }
  }

  await setStoredYtState(nextState, settings);
  if (sessionsToSave.length > 0) {
    await pushSyncToOpenAppTabs();
  }
  return nextState;
}

async function ensureHeartbeatAlarm() {
  const existing = await chrome.alarms.get(ALARM_HEARTBEAT);
  if (!existing) {
    chrome.alarms.create(ALARM_HEARTBEAT, { periodInMinutes: 1 });
  }
  const settings = await getSettings();
  chrome.idle.setDetectionInterval(Math.max(15, Number(settings.idleThresholdSeconds || 60)));
}

// --- Chrome Lifecycle & Event Listeners ---
chrome.runtime.onInstalled.addListener(() => {
  ensureHeartbeatAlarm().catch(() => {});
  evaluateActiveTab().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  ensureHeartbeatAlarm().catch(() => {});
  reconcileActiveTimer().catch(() => {});
  reconcileAndPersistYtState().catch(() => {});
  evaluateActiveTab().catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_TIMER_END) {
    reconcileActiveTimer().then(() => pushSyncToOpenAppTabs()).catch(() => {});
  } else if (alarm.name === ALARM_YT_BENCHMARK || alarm.name === ALARM_YT_BREAK_END) {
    reconcileAndPersistYtState().catch(() => {});
  } else if (alarm.name === ALARM_HEARTBEAT) {
    reconcileActiveTimer()
      .then(() => reconcileAndPersistYtState())
      .then(() => flushActiveSiteSegment({ keepRunning: true }))
      .then(() => pushSyncToOpenAppTabs())
      .catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(() => {
  evaluateActiveTab().catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
    evaluateActiveTab().catch(() => {});
  }
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  evaluateActiveTab().catch(() => {});
  (async () => {
    const state = await getStoredYtState();
    if (!state) return;
    const settings = await getSettings();
    const updated = applyYouTubeEvent(state, { isWindowFocused: windowId !== chrome.windows.WINDOW_ID_NONE }, settings, Date.now());
    await setStoredYtState(updated, settings);
    await reconcileAndPersistYtState();
  })().catch(() => {});
});

chrome.idle.onStateChanged.addListener((idleState) => {
  evaluateActiveTab().catch(() => {});
  (async () => {
    const state = await getStoredYtState();
    if (!state) return;
    const settings = await getSettings();
    const updated = applyYouTubeEvent(state, { isBrowserActive: idleState === 'active' }, settings, Date.now());
    await setStoredYtState(updated, settings);
    await reconcileAndPersistYtState();
  })().catch(() => {});
});

// --- Message API for Popup, Side Panel, Options & Content Bridge ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await ensureHeartbeatAlarm();
    await reconcileActiveTimer();
    await reconcileAndPersistYtState();

    if (msg?.type === 'GET_STATE') {
      const [settings, timer, queueCounts, subjects, sessions, currentTab, ytState] = await Promise.all([
        getSettings(),
        getStoredTimer(),
        getQueueCounts(),
        getSubjectsCache(),
        getRecentExtSessions(10),
        evaluateActiveTab(),
        getStoredYtState(),
      ]);
      const siteRes = await chrome.storage.local.get('activeSiteSegment');
      sendResponse({
        ok: true,
        settings,
        timer,
        metrics: getExtTimerMetrics(timer, Date.now()),
        ytState,
        ytMetrics: getYouTubeStudyMetrics(ytState, settings, Date.now()),
        queueCounts,
        subjects,
        recentSessions: sessions,
        activeSite: siteRes.activeSiteSegment || currentTab || null,
      });
      return;
    }

    if (msg?.type === 'YT_PLAYBACK_EVENT') {
      const settings = await getSettings();
      const ev = msg.event || {};
      let state = await getStoredYtState();
      if (!state || (ev.videoId && state.videoId && ev.videoId !== state.videoId && state.phase === 'studying')) {
        // Save any >=15s partial study time from previous video before switching
        if (state && state.phase === 'studying') {
          const m = getYouTubeStudyMetrics(state, settings, Date.now());
          const sec = Math.floor(m.blockPlaybackMs / 1000);
          if (sec >= 15) {
            const partialId = `${state.sessionId}_yt_partial_${Date.now()}`;
            await persistStudySession({
              id: partialId,
              title: `${state.videoTitle} (YouTube)`,
              subjectId: state.subjectId,
              mode: 'stopwatch',
              date: todayLocalDate(),
              startTime: hhmmLocal(Date.now() - sec * 1000),
              endTime: hhmmLocal(Date.now()),
              durationSeconds: sec,
              plannedSeconds: 0,
            });
          }
        }
        state = createYouTubeStudyState({
          videoId: ev.videoId,
          videoTitle: ev.videoTitle,
          channelName: ev.channelName,
          subjectId: settings.selectedSubjectId || '',
          settings,
        }, Date.now());
      }
      const winFocused = sender?.tab?.windowId
        ? Boolean((await chrome.windows.get(sender.tab.windowId).catch(() => null))?.focused)
        : true;
      const updated = applyYouTubeEvent(state, { ...ev, isWindowFocused: winFocused }, settings, Date.now());
      await setStoredYtState(updated, settings);
      const reconciled = await reconcileAndPersistYtState();
      sendResponse({ ok: true, ytState: reconciled });
      return;
    }

    if (msg?.type === 'YT_LEFT_VIDEO') {
      const settings = await getSettings();
      const state = await getStoredYtState();
      if (state) {
        const updated = applyYouTubeEvent(state, { isPlaying: false, isTabVisible: false }, settings, Date.now());
        await setStoredYtState(updated, settings);
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'YT_START_BREAK') {
      const settings = await getSettings();
      const state = await getStoredYtState();
      if (state) {
        const next = startBreakNow(state, Date.now());
        await setStoredYtState(next, settings);
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'YT_SKIP_BREAK' || msg?.type === 'YT_RESUME_STUDY') {
      const settings = await getSettings();
      const state = await getStoredYtState();
      if (state) {
        const next = skipOrResumeFromBreak(state, settings, Date.now());
        await setStoredYtState(next, settings);
      }
      if (msg.type === 'YT_RESUME_STUDY') {
        const ytTabs = await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://m.youtube.com/*'] });
        for (const t of ytTabs) {
          chrome.tabs.sendMessage(t.id, { type: 'YT_RESUME_PLAYBACK' }).catch(() => {});
        }
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'YT_RESET_SESSION') {
      await setStoredYtState(null, await getSettings());
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'START_TIMER') {
      const existing = await getStoredTimer();
      if (existing) {
        sendResponse({ ok: false, error: 'A timer is already running.' });
        return;
      }
      const next = createExtTimer(msg.config || {}, Date.now());
      await setStoredTimer(next);
      sendResponse({ ok: true, timer: next });
      return;
    }

    if (msg?.type === 'PAUSE_TIMER') {
      const cur = await getStoredTimer();
      const next = pauseExtTimer(cur, Date.now());
      await setStoredTimer(next);
      sendResponse({ ok: true, timer: next });
      return;
    }

    if (msg?.type === 'RESUME_TIMER') {
      const cur = await getStoredTimer();
      const next = resumeExtTimer(cur, Date.now());
      await setStoredTimer(next);
      sendResponse({ ok: true, timer: next });
      return;
    }

    if (msg?.type === 'STOP_TIMER') {
      const cur = await getStoredTimer();
      if (!cur) {
        sendResponse({ ok: true, saved: null });
        return;
      }
      const nowMs = Date.now();
      const m = getExtTimerMetrics(cur, nowMs);
      let saved = null;
      if (cur.phase === 'focus' && m.productiveSeconds >= 1) {
        const blockId = cur.mode === 'pomodoro' ? `${cur.sessionId}_b${cur.focusBlockIndex || 1}` : cur.sessionId;
        saved = await persistStudySession({
          id: blockId,
          title: cur.title,
          subjectId: cur.subjectId,
          mode: cur.mode,
          date: cur.date,
          startTime: cur.initialStartTime,
          endTime: hhmmLocal(nowMs),
          durationSeconds: m.productiveSeconds,
          plannedSeconds: cur.mode === 'stopwatch' ? 0 : cur.focusSeconds,
        });
      }
      await setStoredTimer(null);
      await pushSyncToOpenAppTabs();
      sendResponse({ ok: true, saved });
      return;
    }

    if (msg?.type === 'UPDATE_SETTINGS') {
      const next = await saveSettings(msg.patch || {});
      await evaluateActiveTab();
      sendResponse({ ok: true, settings: next });
      return;
    }

    if (msg?.type === 'ADD_CUSTOM_SITE') {
      const settings = await getSettings();
      const domain = String(msg.domain || '').trim().toLowerCase();
      if (!domain) {
        sendResponse({ ok: false, error: 'Invalid domain' });
        return;
      }
      const exists = (settings.customSites || []).some((s) => (typeof s === 'string' ? s : s.domain) === domain);
      if (!exists) {
        const customSites = [...(settings.customSites || []), { domain, category: msg.category || 'Custom Learning' }];
        await saveSettings({ customSites });
        await evaluateActiveTab();
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'FORCE_SYNC') {
      await flushActiveSiteSegment({ keepRunning: true });
      await pushSyncToOpenAppTabs();
      sendResponse({ ok: true, queueCounts: await getQueueCounts() });
      return;
    }

    if (msg?.type === 'CLEAR_EXT_DATA') {
      await clearExtData();
      sendResponse({ ok: true });
      return;
    }

    // --- Content Bridge Sync Messages (Only from allowlisted app origins) ---
    if (msg?.type === 'BRIDGE_PULL_EVENTS') {
      const settings = await getSettings();
      const origin = sender?.url ? new URL(sender.url).origin : '';
      if (!isAllowlistedAppOrigin(origin, settings.customAppOrigins)) {
        sendResponse({ ok: false, error: 'Origin not allowlisted' });
        return;
      }
      await flushActiveSiteSegment({ keepRunning: true });
      const pending = await getPendingEvents(100);
      if (pending.length > 0) {
        await markEventsAttempted(pending.map((e) => e.eventId));
      }
      sendResponse({ ok: true, events: pending });
      return;
    }

    if (msg?.type === 'BRIDGE_ACK_EVENTS') {
      const settings = await getSettings();
      const origin = sender?.url ? new URL(sender.url).origin : '';
      if (!isAllowlistedAppOrigin(origin, settings.customAppOrigins)) {
        sendResponse({ ok: false, error: 'Origin not allowlisted' });
        return;
      }
      const acked = await markEventsAcked(msg.ackedEventIds || []);
      if (Array.isArray(msg.subjects)) {
        await saveSubjectsCache(msg.subjects);
      }
      await saveSettings({ lastSyncedAt: new Date().toISOString() });
      sendResponse({ ok: true, acked });
      return;
    }

    sendResponse({ ok: false, error: 'Unknown message type' });
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || 'Extension error' });
  });
  return true;
});
