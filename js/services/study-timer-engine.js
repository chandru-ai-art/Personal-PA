/**
 * Study Timer & Focus Engine
 * - Coordinates IndexedDB timer persistence, restart recovery, idempotent saving & notifications
 */
import { COLLECTIONS } from '../utils/constants.js';
import { idb } from '../database/indexeddb.js';
import { studyService } from './study-service.js';
import {
  ACTIVE_STUDY_TIMER_META_ID,
  buildSessionPayload,
  checkpointTimerState,
  createTimerState,
  getActiveBlockSessionId,
  getPhaseTargetMs,
  getTimerMetrics,
  pauseTimerState,
  reconcileTimerAtTimestamp,
  resumeTimerState,
} from './study-timer-math.js';

export {
  ACTIVE_STUDY_TIMER_META_ID,
  buildSessionPayload,
  checkpointTimerState,
  createTimerState,
  getActiveBlockSessionId,
  getPhaseTargetMs,
  getTimerMetrics,
  pauseTimerState,
  reconcileTimerAtTimestamp,
  resumeTimerState,
};

function playCompletionChime() {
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
    // ignore audio restrictions
  }
}

class StudyTimerEngine {
  constructor() {
    this.timer = null;
    this.tickHandle = null;
    this.savingIds = new Set();
    this.reconciling = false;
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return this.timer;
    this.initialized = true;
    this.timer = await idb.get('sync_meta', ACTIVE_STUDY_TIMER_META_ID);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.checkpoint().catch(() => {});
        } else {
          this.reconcile().catch(() => {});
        }
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => {
        if (this.timer && this.timer.status === 'running') {
          const snapped = checkpointTimerState(this.timer, Date.now());
          idb.put('sync_meta', snapped).catch(() => {});
        }
      });
    }

    await this.reconcile();
    this.syncTicker();
    return this.timer;
  }

  emitChange(extra = {}) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('study-timer:changed', { detail: { timer: this.timer, ...extra } }));
    }
  }

  syncTicker() {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    if (this.timer && this.timer.status === 'running') {
      this.tickHandle = setInterval(() => {
        this.reconcile().catch(() => {});
        this.emitChange({ tick: true });
      }, 1000);
    }
  }

  async getActiveTimer() {
    if (!this.initialized) {
      await this.init();
    }
    return this.timer;
  }

  async saveSessionIdempotent(payload) {
    if (!payload?.id) return null;
    if (this.savingIds.has(payload.id)) return null;
    this.savingIds.add(payload.id);
    try {
      const existing = await idb.get(COLLECTIONS.STUDY_SESSIONS, payload.id);
      if (existing && !existing.deleted && !existing.deletedAt) {
        return existing;
      }
      return await studyService.logStudySession(payload);
    } finally {
      this.savingIds.delete(payload.id);
    }
  }

  async notifyPhaseEvent(ev, timerRef) {
    const settings = await studyService.getStudySettings();
    if (settings.soundEnabled !== false && typeof window !== 'undefined') {
      playCompletionChime();
    }
    if (settings.breakRemindersEnabled === false && ev.type !== 'countdown_completed') {
      return;
    }
    const { notificationService } = await import('../modules/notifications.js');

    if (ev.type === 'countdown_completed') {
      await notificationService.pushNotification({
        title: 'Study Countdown Complete',
        message: `${timerRef?.title || 'Study session'} finished and was saved automatically.`,
        type: 'study',
        route: 'study',
        dedupeKey: `study_cd_${ev.sessionId}`,
      });
    } else if (ev.type === 'focus_completed') {
      const label = ev.breakPhase === 'long_break' ? 'Long Break' : 'Short Break';
      await notificationService.pushNotification({
        title: `Focus Block Saved — Time for a ${label}`,
        message: `${timerRef?.title || 'Study'} block completed. Break duration is tracked separately.`,
        type: 'study',
        route: 'study',
        dedupeKey: `study_pomo_${ev.blockId}`,
      });
    } else if (ev.type === 'break_completed') {
      await notificationService.pushNotification({
        title: ev.pausedAfterRecovery ? 'Study Timer Recovered' : 'Break Complete — Ready to Focus',
        message: ev.pausedAfterRecovery
          ? 'Your previous focus block was saved while away. Resume when ready.'
          : 'Break ended. Next focus block has started.',
        type: 'study',
        route: 'study',
        dedupeKey: `study_brk_${timerRef?.sessionId}_${timerRef?.focusBlockIndex}`,
      });
    }
  }

  async reconcile() {
    if (this.reconciling || !this.timer) return this.timer;
    this.reconciling = true;
    try {
      const snapshotBefore = this.timer;
      const { nextTimer, sessionsToSave, events, finished } = reconcileTimerAtTimestamp(this.timer, Date.now());
      for (const payload of sessionsToSave) {
        await this.saveSessionIdempotent(payload);
      }

      if (finished || !nextTimer) {
        if (events.length > 0 || sessionsToSave.length > 0) {
          this.timer = null;
          await idb.delete('sync_meta', ACTIVE_STUDY_TIMER_META_ID);
          this.syncTicker();
          for (const ev of events) {
            await this.notifyPhaseEvent(ev, snapshotBefore);
          }
          this.emitChange({ completed: true });
        }
        return this.timer;
      }

      const changed = sessionsToSave.length > 0 || events.length > 0 || nextTimer.phase !== snapshotBefore.phase;
      if (changed) {
        this.timer = nextTimer;
        await idb.put('sync_meta', this.timer);
        this.syncTicker();
        for (const ev of events) {
          await this.notifyPhaseEvent(ev, this.timer);
        }
        this.emitChange({ phaseChanged: true });
      }
      return this.timer;
    } finally {
      this.reconciling = false;
    }
  }

  async start(config = {}) {
    if (this.timer) {
      throw new Error('A study timer is already active. Stop or discard it before starting a new one.');
    }
    const settings = await studyService.getStudySettings();
    const next = createTimerState({
      focusSeconds: Number(settings.focusDurationMinutes || 25) * 60,
      shortBreakSeconds: Number(settings.shortBreakMinutes || 5) * 60,
      longBreakSeconds: Number(settings.longBreakMinutes || 15) * 60,
      sessionsBeforeLongBreak: Number(settings.sessionsBeforeLongBreak || 4),
      ...config,
    }, Date.now());
    this.timer = next;
    await idb.put('sync_meta', this.timer);
    this.syncTicker();
    this.emitChange();
    return this.timer;
  }

  async pause() {
    if (!this.timer || this.timer.status === 'paused') return this.timer;
    await this.reconcile();
    if (!this.timer) return null;
    this.timer = pauseTimerState(this.timer, Date.now());
    await idb.put('sync_meta', this.timer);
    this.syncTicker();
    this.emitChange();
    return this.timer;
  }

  async resume() {
    if (!this.timer || this.timer.status === 'running') return this.timer;
    this.timer = resumeTimerState(this.timer, Date.now());
    await idb.put('sync_meta', this.timer);
    this.syncTicker();
    this.emitChange();
    return this.timer;
  }

  async checkpoint() {
    if (!this.timer || this.timer.status !== 'running') return this.timer;
    this.timer = checkpointTimerState(this.timer, Date.now());
    await idb.put('sync_meta', this.timer);
    return this.timer;
  }

  async skipBreak() {
    if (!this.timer || this.timer.phase === 'focus') return this.timer;
    const nowMs = Date.now();
    const metrics = getTimerMetrics(this.timer, nowMs);
    this.timer = {
      ...this.timer,
      phase: 'focus',
      focusBlockIndex: Number(this.timer.focusBlockIndex || 1) + 1,
      totalBreakMs: Number(this.timer.totalBreakMs || 0) + metrics.phaseElapsedMs,
      phaseStartedAtMs: nowMs,
      segmentStartedAtMs: this.timer.status === 'running' ? nowMs : null,
      accumulatedPhaseMs: 0,
      pausedAtMs: this.timer.status === 'paused' ? nowMs : null,
      lastCheckpointMs: nowMs,
    };
    await idb.put('sync_meta', this.timer);
    this.syncTicker();
    this.emitChange();
    return this.timer;
  }

  async updateContext(patch = {}) {
    if (!this.timer) return null;
    this.timer = {
      ...this.timer,
      title: patch.title !== undefined ? (String(patch.title).trim() || this.timer.title) : this.timer.title,
      subjectId: patch.subjectId !== undefined ? patch.subjectId : this.timer.subjectId,
      topicId: patch.topicId !== undefined ? patch.topicId : this.timer.topicId,
      notes: patch.notes !== undefined ? patch.notes : this.timer.notes,
    };
    await idb.put('sync_meta', this.timer);
    this.emitChange();
    return this.timer;
  }

  async stopAndSave(override = {}) {
    if (!this.timer) return null;
    await this.reconcile();
    if (!this.timer) return null;

    const timerSnapshot = this.timer;
    const nowMs = Date.now();
    const metrics = getTimerMetrics(timerSnapshot, nowMs);
    const activeBlockId = getActiveBlockSessionId(timerSnapshot);

    let saved = null;
    const manualSec = override.durationSeconds !== undefined ? Number(override.durationSeconds) : null;
    const productiveSec = manualSec !== null ? manualSec : metrics.currentBlockProductiveSeconds;

    if ((timerSnapshot.phase === 'focus' && productiveSec >= 1) || (manualSec !== null && manualSec >= 1)) {
      const payload = buildSessionPayload(timerSnapshot, {
        durationSeconds: productiveSec,
        plannedSeconds: timerSnapshot.mode === 'stopwatch' ? 0 : (getPhaseTargetMs(timerSnapshot) / 1000),
        nowMs,
        override: { ...override, id: activeBlockId },
      });
      saved = await this.saveSessionIdempotent(payload);
    }

    this.timer = null;
    await idb.delete('sync_meta', ACTIVE_STUDY_TIMER_META_ID);
    this.syncTicker();
    this.emitChange({ stopped: true });
    return saved;
  }

  async discard() {
    this.timer = null;
    await idb.delete('sync_meta', ACTIVE_STUDY_TIMER_META_ID);
    this.syncTicker();
    this.emitChange({ discarded: true });
  }
}

export const studyTimerEngine = new StudyTimerEngine();
