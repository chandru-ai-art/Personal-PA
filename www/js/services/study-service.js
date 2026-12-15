/**
 * Study Companion Core Service:
 * - Manages Study Settings (persisted in IndexedDB sync_meta/study_settings)
 * - Computes daily/weekly target attainment, streaks & subject progress
 * - Logs study sessions & updates linked topic minutes
 */
import { COLLECTIONS, DEFAULT_STUDY_SETTINGS } from '../utils/constants.js';
import { idb } from '../database/indexeddb.js';
import { storage } from '../database/storage-service.js';
import { addDays, dateInRange, nowIso, todayDateStr } from '../utils/dates.js';

const STUDY_SETTINGS_META_ID = 'study_settings';

export function computeDailyTargetProgress(sessions = [], dailyTargetMinutes = 120, dateStr = todayDateStr()) {
  const targetMin = Math.max(1, Number(dailyTargetMinutes) || 120);
  const daySeconds = sessions
    .filter((s) => s.date === dateStr)
    .reduce((sum, s) => sum + Number(s.durationSeconds || 0), 0);
  const completedMinutes = Math.round(daySeconds / 60);
  const percent = Math.min(100, Math.round((completedMinutes / targetMin) * 100));
  const remainingMinutes = Math.max(0, targetMin - completedMinutes);
  return {
    date: dateStr,
    targetMinutes: targetMin,
    completedMinutes,
    completedSeconds: daySeconds,
    remainingMinutes,
    percent,
    met: completedMinutes >= targetMin,
  };
}

export function computeStudyStreak(sessions = [], dailyTargetMinutes = 1, today = todayDateStr()) {
  const byDate = new Map();
  for (const s of sessions) {
    if (!s.date) continue;
    byDate.set(s.date, (byDate.get(s.date) || 0) + Number(s.durationSeconds || 0));
  }
  const minSeconds = Math.max(60, Number(dailyTargetMinutes || 1) * 60);
  let streak = 0;
  let cursor = (byDate.get(today) || 0) >= minSeconds ? today : addDays(today, -1);
  while ((byDate.get(cursor) || 0) >= minSeconds) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function computeStudyGoalMinutes(goal, sessions = [], today = todayDateStr()) {
  const startDate = goal.period === 'weekly' ? addDays(today, -6) : today;
  const matching = sessions.filter((s) => {
    if (!s.date || !dateInRange(s.date, startDate, today)) return false;
    if (goal.subjectId && s.subjectId !== goal.subjectId) return false;
    return true;
  });
  const totalSec = matching.reduce((sum, s) => sum + Number(s.durationSeconds || 0), 0);
  return Math.round(totalSec / 60);
}

class StudyService {
  async getStudySettings() {
    const saved = await idb.get('sync_meta', STUDY_SETTINGS_META_ID);
    return { ...DEFAULT_STUDY_SETTINGS, ...(saved || {}), id: STUDY_SETTINGS_META_ID };
  }

  async updateStudySettings(patch) {
    const current = await this.getStudySettings();
    const clampNum = (val, min, max, fallback) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
    };
    const next = {
      ...current,
      ...patch,
      id: STUDY_SETTINGS_META_ID,
      dailyTargetMinutes: clampNum(patch.dailyTargetMinutes ?? current.dailyTargetMinutes, 10, 1440, 120),
      weeklyTargetMinutes: clampNum(patch.weeklyTargetMinutes ?? current.weeklyTargetMinutes, 30, 10080, 840),
      focusDurationMinutes: clampNum(patch.focusDurationMinutes ?? current.focusDurationMinutes, 5, 180, 25),
      shortBreakMinutes: clampNum(patch.shortBreakMinutes ?? current.shortBreakMinutes, 1, 60, 5),
      longBreakMinutes: clampNum(patch.longBreakMinutes ?? current.longBreakMinutes, 5, 90, 15),
      sessionsBeforeLongBreak: clampNum(patch.sessionsBeforeLongBreak ?? current.sessionsBeforeLongBreak, 1, 10, 4),
      breakRemindersEnabled: (patch.breakRemindersEnabled ?? current.breakRemindersEnabled) !== false,
      autoLogToTimeTracker: Boolean(patch.autoLogToTimeTracker ?? current.autoLogToTimeTracker),
      soundEnabled: (patch.soundEnabled ?? current.soundEnabled) !== false,
      updatedAt: nowIso(),
    };
    await idb.put('sync_meta', next);
    window.dispatchEvent(new CustomEvent('data:changed', { detail: { collection: 'study_settings', action: 'update', record: next } }));
    return next;
  }

  async resetStudySettings() {
    const reset = { ...DEFAULT_STUDY_SETTINGS, updatedAt: nowIso() };
    await idb.put('sync_meta', reset);
    window.dispatchEvent(new CustomEvent('data:changed', { detail: { collection: 'study_settings', action: 'update', record: reset } }));
    return reset;
  }

  async logStudySession(input) {
    const settings = await this.getStudySettings();
    const session = await storage.create(COLLECTIONS.STUDY_SESSIONS, {
      title: input.title || 'Study Session',
      subjectId: input.subjectId || '',
      topicId: input.topicId || '',
      mode: input.mode || 'manual',
      date: input.date || todayDateStr(),
      startTime: input.startTime || '',
      endTime: input.endTime || '',
      durationSeconds: Number(input.durationSeconds || 0),
      plannedSeconds: Number(input.plannedSeconds || 0),
      breaksTaken: Number(input.breaksTaken || 0),
      notes: input.notes || '',
      status: 'completed',
    });

    if (session.topicId) {
      const topic = await storage.getById(COLLECTIONS.STUDY_TOPICS, session.topicId);
      if (topic) {
        const addedMins = Math.max(1, Math.round(session.durationSeconds / 60));
        await storage.update(COLLECTIONS.STUDY_TOPICS, topic.id, {
          completedMinutes: Number(topic.completedMinutes || 0) + addedMins,
        }, { skipActivity: true });
      }
    }

    if (settings.autoLogToTimeTracker) {
      await storage.create(COLLECTIONS.TIME_LOGS, {
        title: session.title,
        category: 'Study',
        date: session.date,
        startTime: session.startTime,
        endTime: session.endTime,
        durationSeconds: session.durationSeconds,
        notes: session.notes,
        status: 'completed',
      }, { skipActivity: true }).catch(() => {});
    }

    return session;
  }

  async getDashboardData() {
    const today = todayDateStr();
    const weekStart = addDays(today, -6);
    const [subjects, topics, sessions, goals, settings] = await Promise.all([
      storage.getAll(COLLECTIONS.STUDY_SUBJECTS),
      storage.getAll(COLLECTIONS.STUDY_TOPICS),
      storage.getAll(COLLECTIONS.STUDY_SESSIONS),
      storage.getAll(COLLECTIONS.STUDY_GOALS),
      this.getStudySettings(),
    ]);

    const dailyProgress = computeDailyTargetProgress(sessions, settings.dailyTargetMinutes, today);
    const weeklySeconds = sessions
      .filter((s) => s.date && dateInRange(s.date, weekStart, today))
      .reduce((sum, s) => sum + Number(s.durationSeconds || 0), 0);
    const weeklyMinutes = Math.round(weeklySeconds / 60);
    const weeklyPercent = Math.min(100, Math.round((weeklyMinutes / Math.max(1, settings.weeklyTargetMinutes)) * 100));
    const streak = computeStudyStreak(sessions, Math.min(15, settings.dailyTargetMinutes), today);

    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      last7Days.push(computeDailyTargetProgress(sessions, settings.dailyTargetMinutes, d));
    }

    const enrichedGoals = goals.map((g) => {
      const currentMinutes = computeStudyGoalMinutes(g, sessions, today);
      const pct = Math.min(100, Math.round((currentMinutes / Math.max(1, g.targetMinutes)) * 100));
      return { ...g, computedMinutes: currentMinutes, progressPercent: pct };
    });

    const recentSessions = [...sessions]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 10);

    return {
      today,
      subjects,
      topics,
      sessions,
      goals: enrichedGoals,
      settings,
      dailyProgress,
      weeklyMinutes,
      weeklyPercent,
      streak,
      last7Days,
      recentSessions,
      masteredTopicsCount: topics.filter((t) => t.masteryLevel === 'Mastered').length,
    };
  }
}

export const studyService = new StudyService();
