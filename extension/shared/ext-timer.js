/**
 * Extension Study Timer Pure State Machine
 * - Timestamp-based calculations resilient to MV3 service worker suspension
 */

export function todayLocalDate(ms = Date.now()) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function hhmmLocal(ms = Date.now()) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function createExtTimer({
  mode = 'pomodoro',
  title = 'Study Focus',
  subjectId = '',
  focusMinutes = 25,
  shortBreakMinutes = 5,
  countdownMinutes = 25,
} = {}, nowMs = Date.now()) {
  const safeMode = ['stopwatch', 'countdown', 'pomodoro'].includes(mode) ? mode : 'pomodoro';
  const focusSeconds = Math.max(60, Math.round(Number(focusMinutes || 25) * 60));
  const shortBreakSeconds = Math.max(30, Math.round(Number(shortBreakMinutes || 5) * 60));
  const targetSeconds = safeMode === 'countdown'
    ? Math.max(60, Math.round(Number(countdownMinutes || 25) * 60))
    : focusSeconds;

  return {
    sessionId: `ses_ext_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    title: String(title || 'Study Focus').trim() || 'Study Focus',
    subjectId: String(subjectId || ''),
    mode: safeMode,
    phase: 'focus', // focus | short_break
    status: 'running', // running | paused
    date: todayLocalDate(nowMs),
    initialStartTime: hhmmLocal(nowMs),
    segmentStartedAtMs: nowMs,
    accumulatedPhaseMs: 0,
    pausedAtMs: null,
    totalPausedMs: 0,
    focusBlockIndex: 1,
    focusSeconds,
    shortBreakSeconds,
    targetSeconds,
    savedBlockIds: [],
  };
}

export function getExtPhaseTargetMs(timer) {
  if (!timer || timer.mode === 'stopwatch') return null;
  if (timer.mode === 'countdown') return timer.targetSeconds * 1000;
  return (timer.phase === 'short_break' ? timer.shortBreakSeconds : timer.focusSeconds) * 1000;
}

export function getExtTimerMetrics(timer, nowMs = Date.now()) {
  if (!timer) {
    return { elapsedMs: 0, remainingMs: 0, targetMs: null, productiveSeconds: 0 };
  }
  const delta = timer.status === 'running' && timer.segmentStartedAtMs != null
    ? Math.max(0, nowMs - Number(timer.segmentStartedAtMs))
    : 0;
  const raw = Math.max(0, Number(timer.accumulatedPhaseMs || 0)) + delta;
  const targetMs = getExtPhaseTargetMs(timer);
  const elapsedMs = targetMs !== null ? Math.min(targetMs, raw) : raw;
  const remainingMs = targetMs !== null ? Math.max(0, targetMs - elapsedMs) : 0;
  const productiveSeconds = timer.phase === 'focus' ? Math.floor(elapsedMs / 1000) : 0;
  return { elapsedMs, remainingMs, targetMs, productiveSeconds };
}

export function pauseExtTimer(timer, nowMs = Date.now()) {
  if (!timer || timer.status === 'paused') return timer;
  const m = getExtTimerMetrics(timer, nowMs);
  return {
    ...timer,
    status: 'paused',
    accumulatedPhaseMs: m.elapsedMs,
    segmentStartedAtMs: null,
    pausedAtMs: nowMs,
  };
}

export function resumeExtTimer(timer, nowMs = Date.now()) {
  if (!timer || timer.status === 'running') return timer;
  const pauseDelta = timer.pausedAtMs != null ? Math.max(0, nowMs - Number(timer.pausedAtMs)) : 0;
  return {
    ...timer,
    status: 'running',
    segmentStartedAtMs: nowMs,
    pausedAtMs: null,
    totalPausedMs: Number(timer.totalPausedMs || 0) + pauseDelta,
  };
}

export function formatHms(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
