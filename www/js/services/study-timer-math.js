/**
 * Pure Timestamp-Based Study Timer State Machine
 * - Zero DOM or IndexedDB side effects
 * - Handles Stopwatch, Countdown, and Pomodoro/Focus modes
 * - Accurate pause accounting, clock-jump protection, and separate break tracking
 */
import { todayDateStr } from '../utils/dates.js';
import { generateId } from '../utils/helpers.js';

export const ACTIVE_STUDY_TIMER_META_ID = 'active_study_timer';

function toHhmm(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function clampPositiveInt(val, min, max, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

export function createTimerState(config = {}, nowMs = Date.now()) {
  const mode = ['stopwatch', 'countdown', 'pomodoro'].includes(config.mode) ? config.mode : 'pomodoro';
  const focusSeconds = clampPositiveInt(config.focusSeconds, 60, 43200, 25 * 60);
  const shortBreakSeconds = clampPositiveInt(config.shortBreakSeconds, 30, 3600, 5 * 60);
  const longBreakSeconds = clampPositiveInt(config.longBreakSeconds, 60, 7200, 15 * 60);
  const sessionsBeforeLongBreak = clampPositiveInt(config.sessionsBeforeLongBreak, 1, 12, 4);
  const targetSeconds = mode === 'countdown'
    ? clampPositiveInt(config.targetSeconds ?? focusSeconds, 10, 43200, 25 * 60)
    : focusSeconds;

  return {
    id: ACTIVE_STUDY_TIMER_META_ID,
    sessionId: config.sessionId || generateId('ses'),
    title: String(config.title || 'Focus Study Session').trim() || 'Focus Study Session',
    subjectId: config.subjectId || '',
    topicId: config.topicId || '',
    notes: String(config.notes || ''),
    mode,
    phase: 'focus', // focus | short_break | long_break
    status: 'running', // running | paused
    date: config.date || todayDateStr(),
    initialStartTime: config.startTime || toHhmm(nowMs),
    createdAtMs: nowMs,
    phaseStartedAtMs: nowMs,
    segmentStartedAtMs: nowMs,
    accumulatedPhaseMs: 0,
    pausedAtMs: null,
    totalPausedMs: 0,
    totalProductiveMs: 0,
    totalBreakMs: 0,
    breaksTaken: 0,
    focusBlockIndex: 1,
    focusSeconds,
    shortBreakSeconds,
    longBreakSeconds,
    sessionsBeforeLongBreak,
    targetSeconds,
    lastCheckpointMs: nowMs,
    savedSessionIds: Array.isArray(config.savedSessionIds) ? [...config.savedSessionIds] : [],
  };
}

export function getPhaseTargetMs(timer) {
  if (!timer || timer.mode === 'stopwatch') return null;
  if (timer.mode === 'countdown') return Number(timer.targetSeconds || 1500) * 1000;
  if (timer.phase === 'short_break') return Number(timer.shortBreakSeconds || 300) * 1000;
  if (timer.phase === 'long_break') return Number(timer.longBreakSeconds || 900) * 1000;
  return Number(timer.focusSeconds || 1500) * 1000;
}

export function getTimerMetrics(timer, nowMs = Date.now()) {
  if (!timer) {
    return {
      phaseElapsedMs: 0,
      phaseRemainingMs: 0,
      phaseTargetMs: null,
      currentBlockProductiveSeconds: 0,
      totalProductiveSeconds: 0,
      totalBreakSeconds: 0,
      totalPausedSeconds: 0,
      isPhaseComplete: false,
    };
  }

  const baseMs = Math.max(0, Number(timer.accumulatedPhaseMs || 0));
  const runningDeltaMs = timer.status === 'running' && timer.segmentStartedAtMs != null
    ? Math.max(0, nowMs - Number(timer.segmentStartedAtMs))
    : 0;
  const rawPhaseElapsedMs = baseMs + runningDeltaMs;
  const phaseTargetMs = getPhaseTargetMs(timer);
  const phaseElapsedMs = phaseTargetMs !== null ? Math.min(phaseTargetMs, rawPhaseElapsedMs) : rawPhaseElapsedMs;
  const phaseRemainingMs = phaseTargetMs !== null ? Math.max(0, phaseTargetMs - phaseElapsedMs) : 0;

  const isFocus = timer.phase === 'focus';
  const currentBlockProductiveMs = isFocus ? phaseElapsedMs : 0;
  const currentBreakMs = !isFocus ? phaseElapsedMs : 0;

  const currentPauseMs = timer.status === 'paused' && timer.pausedAtMs != null
    ? Math.max(0, nowMs - Number(timer.pausedAtMs))
    : 0;

  return {
    phaseElapsedMs,
    phaseRemainingMs,
    phaseTargetMs,
    currentBlockProductiveSeconds: Math.floor(currentBlockProductiveMs / 1000),
    totalProductiveSeconds: Math.floor((Number(timer.totalProductiveMs || 0) + currentBlockProductiveMs) / 1000),
    totalBreakSeconds: Math.floor((Number(timer.totalBreakMs || 0) + currentBreakMs) / 1000),
    totalPausedSeconds: Math.floor((Number(timer.totalPausedMs || 0) + currentPauseMs) / 1000),
    isPhaseComplete: phaseTargetMs !== null && rawPhaseElapsedMs >= phaseTargetMs,
  };
}

export function pauseTimerState(timer, nowMs = Date.now()) {
  if (!timer || timer.status === 'paused') return timer;
  const metrics = getTimerMetrics(timer, nowMs);
  return {
    ...timer,
    status: 'paused',
    accumulatedPhaseMs: metrics.phaseElapsedMs,
    segmentStartedAtMs: null,
    pausedAtMs: nowMs,
    lastCheckpointMs: nowMs,
  };
}

export function resumeTimerState(timer, nowMs = Date.now()) {
  if (!timer || timer.status === 'running') return timer;
  const pauseDelta = timer.pausedAtMs != null ? Math.max(0, nowMs - Number(timer.pausedAtMs)) : 0;
  return {
    ...timer,
    status: 'running',
    segmentStartedAtMs: nowMs,
    pausedAtMs: null,
    totalPausedMs: Number(timer.totalPausedMs || 0) + pauseDelta,
    lastCheckpointMs: nowMs,
  };
}

/**
 * Flushes running elapsed delta into accumulatedPhaseMs so backward system clock jumps
 * cannot erase previously elapsed time.
 */
export function checkpointTimerState(timer, nowMs = Date.now()) {
  if (!timer || timer.status !== 'running' || timer.segmentStartedAtMs == null) return timer;
  const metrics = getTimerMetrics(timer, nowMs);
  return {
    ...timer,
    accumulatedPhaseMs: metrics.phaseElapsedMs,
    segmentStartedAtMs: nowMs,
    lastCheckpointMs: nowMs,
  };
}

export function getActiveBlockSessionId(timer) {
  if (!timer) return '';
  if (timer.mode === 'pomodoro') {
    return `${timer.sessionId}_b${timer.focusBlockIndex || 1}`;
  }
  return timer.sessionId;
}

export function buildSessionPayload(timer, { durationSeconds, plannedSeconds = 0, nowMs = Date.now(), override = {} } = {}) {
  const id = override.id || getActiveBlockSessionId(timer);
  const titleBase = override.title !== undefined ? override.title : timer.title;
  const title = timer.mode === 'pomodoro' && !override.title
    ? `${titleBase} (Focus #${timer.focusBlockIndex || 1})`
    : titleBase;

  const finalDur = override.durationSeconds !== undefined ? override.durationSeconds : durationSeconds;
  return {
    id,
    title: String(title || 'Study Session').trim() || 'Study Session',
    subjectId: override.subjectId !== undefined ? override.subjectId : (timer.subjectId || ''),
    topicId: override.topicId !== undefined ? override.topicId : (timer.topicId || ''),
    mode: timer.mode,
    date: override.date || timer.date || todayDateStr(),
    startTime: override.startTime || timer.initialStartTime || toHhmm(timer.phaseStartedAtMs || nowMs),
    endTime: override.endTime || toHhmm(nowMs),
    durationSeconds: Math.max(1, Math.round(Number(finalDur) || 0)),
    plannedSeconds: Math.max(0, Math.round(Number(plannedSeconds) || 0)),
    breaksTaken: Number(timer.breaksTaken || 0),
    notes: override.notes !== undefined ? override.notes : (timer.notes || ''),
    status: 'completed',
  };
}

/**
 * Pure reconciliation of running countdown / pomodoro timers against current wall-clock time.
 * Safe across browser sleep/restart: caps focus duration at target and prevents phantom multi-hour loops.
 */
export function reconcileTimerAtTimestamp(timer, nowMs = Date.now()) {
  if (!timer || timer.status !== 'running') {
    return { nextTimer: timer, sessionsToSave: [], events: [], finished: false };
  }

  let current = { ...timer, savedSessionIds: [...(timer.savedSessionIds || [])] };
  const sessionsToSave = [];
  const events = [];

  if (current.mode === 'stopwatch') {
    return { nextTimer: current, sessionsToSave, events, finished: false };
  }

  if (current.mode === 'countdown') {
    const targetMs = getPhaseTargetMs(current);
    const delta = Math.max(0, nowMs - Number(current.segmentStartedAtMs || nowMs));
    const rawElapsed = Number(current.accumulatedPhaseMs || 0) + delta;
    if (rawElapsed >= targetMs) {
      const endMs = Math.min(nowMs, Number(current.segmentStartedAtMs || nowMs) + Math.max(0, targetMs - Number(current.accumulatedPhaseMs || 0)));
      const sessionId = getActiveBlockSessionId(current);
      if (!current.savedSessionIds.includes(sessionId)) {
        sessionsToSave.push(buildSessionPayload(current, {
          durationSeconds: current.targetSeconds,
          plannedSeconds: current.targetSeconds,
          nowMs: endMs,
        }));
      }
      events.push({ type: 'countdown_completed', sessionId });
      return { nextTimer: null, sessionsToSave, events, finished: true };
    }
    return { nextTimer: current, sessionsToSave, events, finished: false };
  }

  // Pomodoro state machine (at most 1 offline cycle transition to prevent phantom sessions after long sleep)
  let iterations = 0;
  while (current && current.status === 'running' && iterations < 3) {
    iterations += 1;
    const targetMs = getPhaseTargetMs(current);
    const delta = Math.max(0, nowMs - Number(current.segmentStartedAtMs || nowMs));
    const rawElapsed = Number(current.accumulatedPhaseMs || 0) + delta;
    if (rawElapsed < targetMs) break;

    const remainingToTarget = Math.max(0, targetMs - Number(current.accumulatedPhaseMs || 0));
    const phaseEndMs = Math.min(nowMs, Number(current.segmentStartedAtMs || nowMs) + remainingToTarget);

    if (current.phase === 'focus') {
      const blockId = getActiveBlockSessionId(current);
      if (!current.savedSessionIds.includes(blockId)) {
        sessionsToSave.push(buildSessionPayload(current, {
          durationSeconds: current.focusSeconds,
          plannedSeconds: current.focusSeconds,
          nowMs: phaseEndMs,
        }));
        current.savedSessionIds.push(blockId);
      }

      const isLong = (current.focusBlockIndex % current.sessionsBeforeLongBreak) === 0;
      const nextPhase = isLong ? 'long_break' : 'short_break';
      current = {
        ...current,
        phase: nextPhase,
        totalProductiveMs: Number(current.totalProductiveMs || 0) + targetMs,
        breaksTaken: Number(current.breaksTaken || 0) + 1,
        phaseStartedAtMs: phaseEndMs,
        segmentStartedAtMs: phaseEndMs,
        accumulatedPhaseMs: 0,
        lastCheckpointMs: phaseEndMs,
      };
      events.push({ type: 'focus_completed', breakPhase: nextPhase, blockId });
    } else {
      const completedBreakType = current.phase;
      const nextBlockIndex = Number(current.focusBlockIndex || 1) + 1;
      const elapsedAfterBreak = nowMs - phaseEndMs;
      const sleptThroughBreak = elapsedAfterBreak > 5000;

      current = {
        ...current,
        phase: 'focus',
        focusBlockIndex: nextBlockIndex,
        totalBreakMs: Number(current.totalBreakMs || 0) + targetMs,
        phaseStartedAtMs: phaseEndMs,
        accumulatedPhaseMs: 0,
        status: sleptThroughBreak ? 'paused' : 'running',
        segmentStartedAtMs: sleptThroughBreak ? null : phaseEndMs,
        pausedAtMs: sleptThroughBreak ? phaseEndMs : null,
        lastCheckpointMs: nowMs,
      };
      events.push({ type: 'break_completed', breakPhase: completedBreakType, pausedAfterRecovery: sleptThroughBreak });
      if (sleptThroughBreak) break;
    }
  }

  return { nextTimer: current, sessionsToSave, events, finished: false };
}
