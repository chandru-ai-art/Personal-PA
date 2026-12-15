/**
 * Study Analytics Aggregation Service (100% Local & Real IndexedDB Data)
 * Computes:
 * - Daily, weekly, and monthly study hours
 * - Subject-wise, topic-wise, and website-wise time
 * - Focus sessions & break duration (strictly separated)
 * - Study streaks & daily target completion
 * - Planned vs actual study time
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { addDays, dateInRange, todayDateStr } from '../utils/dates.js';
import { expandScheduleOccurrences, getScheduleDurationMinutes } from '../utils/recurrence.js';
import { computeDailyTargetProgress, computeStudyStreak, studyService } from './study-service.js';

function toHours(seconds) {
  return Math.round((Number(seconds || 0) / 3600) * 100) / 100;
}

export function computeStudyAnalyticsSnapshot({
  subjects = [],
  topics = [],
  sessions = [],
  goals = [],
  activityLogs = [],
  schedules = [],
  settings = {},
  today = todayDateStr(),
  daysWindow = 30,
} = {}) {
  const safeDays = Math.max(7, Math.min(180, Number(daysWindow || 30)));
  const startDate = addDays(today, -(safeDays - 1));
  const dailyTargetMinutes = Math.max(10, Number(settings.dailyTargetMinutes || 120));
  const shortBreakMinutes = Math.max(1, Number(settings.shortBreakMinutes || 5));

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const topicMap = new Map(topics.map((t) => [t.id, t]));

  const rangeSessions = sessions.filter((s) => s.date && dateInRange(s.date, startDate, today));
  const rangeActivity = activityLogs.filter((a) => a.date && dateInRange(a.date, startDate, today));

  // 1. Daily study hours (last 14 days for clean chart)
  const dailySeries = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDays(today, -i);
    const sec = sessions
      .filter((s) => s.date === d)
      .reduce((sum, s) => sum + Number(s.durationSeconds || 0), 0);
    dailySeries.push({ date: d, label: d.slice(5), seconds: sec, hours: toHours(sec), minutes: Math.round(sec / 60) });
  }

  // 2. Weekly study hours (last 8 weeks)
  const weeklySeries = [];
  for (let w = 7; w >= 0; w--) {
    const wEnd = addDays(today, -w * 7);
    const wStart = addDays(wEnd, -6);
    const sec = sessions
      .filter((s) => s.date && dateInRange(s.date, wStart, wEnd))
      .reduce((sum, s) => sum + Number(s.durationSeconds || 0), 0);
    weeklySeries.push({ startDate: wStart, endDate: wEnd, label: wStart.slice(5), seconds: sec, hours: toHours(sec) });
  }

  // 3. Monthly study hours (last 6 calendar months)
  const monthlySeries = [];
  const [ty, tm] = today.split('-').map(Number);
  for (let m = 5; m >= 0; m--) {
    const dt = new Date(ty, tm - 1 - m, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const sec = sessions
      .filter((s) => s.date && s.date.startsWith(ym))
      .reduce((sum, s) => sum + Number(s.durationSeconds || 0), 0);
    monthlySeries.push({ month: ym, label: ym, seconds: sec, hours: toHours(sec) });
  }

  // 4. Subject-wise time
  const subjectSecMap = new Map();
  for (const s of rangeSessions) {
    const key = s.subjectId || '__unassigned__';
    subjectSecMap.set(key, (subjectSecMap.get(key) || 0) + Number(s.durationSeconds || 0));
  }
  const bySubject = [...subjectSecMap.entries()]
    .map(([id, sec]) => {
      const subj = subjectMap.get(id);
      return {
        subjectId: id,
        title: subj?.title || 'General / Unassigned',
        color: subj?.color || '#94A3B8',
        seconds: sec,
        minutes: Math.round(sec / 60),
        hours: toHours(sec),
      };
    })
    .sort((a, b) => b.seconds - a.seconds);

  // 5. Topic-wise time (from sessions linked to topicId + topic completedMinutes fallback)
  const topicSecMap = new Map();
  for (const s of rangeSessions) {
    if (!s.topicId) continue;
    topicSecMap.set(s.topicId, (topicSecMap.get(s.topicId) || 0) + Number(s.durationSeconds || 0));
  }
  for (const t of topics) {
    if (!topicSecMap.has(t.id) && Number(t.completedMinutes || 0) > 0) {
      topicSecMap.set(t.id, Number(t.completedMinutes) * 60);
    }
  }
  const byTopic = [...topicSecMap.entries()]
    .map(([id, sec]) => {
      const topic = topicMap.get(id);
      const subj = topic ? subjectMap.get(topic.subjectId) : null;
      return {
        topicId: id,
        title: topic?.title || 'Topic',
        subjectTitle: subj?.title || '',
        color: subj?.color || '#6366F1',
        seconds: sec,
        minutes: Math.round(sec / 60),
        hours: toHours(sec),
      };
    })
    .sort((a, b) => b.seconds - a.seconds);

  // 6. Website-wise time (from study_activity_logs)
  const siteMap = new Map();
  for (const a of rangeActivity) {
    const key = a.domain || a.channelOrCategory || 'unknown';
    const prev = siteMap.get(key) || {
      domain: key,
      category: a.channelOrCategory || 'Web',
      source: a.source || 'web',
      seconds: 0,
      visits: 0,
    };
    prev.seconds += Number(a.durationSeconds || 0);
    prev.visits += 1;
    siteMap.set(key, prev);
  }
  const byWebsite = [...siteMap.values()]
    .map((w) => ({ ...w, minutes: Math.round(w.seconds / 60), hours: toHours(w.seconds) }))
    .sort((a, b) => b.seconds - a.seconds);

  // 7. Focus sessions & Break duration
  const totalStudySeconds = rangeSessions.reduce((sum, s) => sum + Number(s.durationSeconds || 0), 0);
  const totalBreaksTaken = rangeSessions.reduce((sum, s) => sum + Number(s.breaksTaken || 0), 0);
  const estimatedBreakSeconds = totalBreaksTaken * shortBreakMinutes * 60;
  const focusSessionsCount = rangeSessions.length;
  const averageSessionMinutes = focusSessionsCount ? Math.round((totalStudySeconds / focusSessionsCount) / 60) : 0;
  const modeCounts = { pomodoro: 0, countdown: 0, stopwatch: 0, manual: 0 };
  for (const s of rangeSessions) {
    const m = modeCounts[s.mode] !== undefined ? s.mode : 'manual';
    modeCounts[m] += 1;
  }

  // 8. Streaks & Daily Target Completion
  const currentStreak = computeStudyStreak(sessions, Math.min(15, dailyTargetMinutes), today);
  let daysTargetMet = 0;
  for (let i = 0; i < safeDays; i++) {
    const d = addDays(today, -i);
    if (computeDailyTargetProgress(sessions, dailyTargetMinutes, d).met) {
      daysTargetMet += 1;
    }
  }
  const todayProgress = computeDailyTargetProgress(sessions, dailyTargetMinutes, today);
  const targetCompletionRatePct = Math.round((daysTargetMet / safeDays) * 100);

  // 9. Planned vs Actual Study Time (scheduled Study timetable blocks + plannedSeconds vs actual durationSeconds)
  const studySchedules = schedules.filter((s) => String(s.category || '').toLowerCase() === 'study');
  const plannedOccurrences = expandScheduleOccurrences(studySchedules, startDate, today);
  const scheduledPlannedSeconds = plannedOccurrences.reduce((sum, occ) => sum + getScheduleDurationMinutes(occ) * 60, 0);
  const sessionPlannedSeconds = rangeSessions.reduce((sum, s) => sum + Number(s.plannedSeconds || 0), 0);
  const plannedSeconds = scheduledPlannedSeconds > 0 ? scheduledPlannedSeconds : sessionPlannedSeconds;
  const plannedVsActualPct = plannedSeconds > 0 ? Math.round((totalStudySeconds / plannedSeconds) * 100) : (totalStudySeconds > 0 ? 100 : 0);

  return {
    startDate,
    endDate: today,
    daysWindow: safeDays,
    totalStudySeconds,
    totalStudyHours: toHours(totalStudySeconds),
    focusSessionsCount,
    averageSessionMinutes,
    totalBreaksTaken,
    breakDurationSeconds: estimatedBreakSeconds,
    breakDurationHours: toHours(estimatedBreakSeconds),
    modeCounts,
    currentStreak,
    todayProgress,
    daysTargetMet,
    targetCompletionRatePct,
    plannedSeconds,
    plannedHours: toHours(plannedSeconds),
    actualHours: toHours(totalStudySeconds),
    plannedVsActualPct,
    dailySeries,
    weeklySeries,
    monthlySeries,
    bySubject,
    byTopic,
    byWebsite,
    goalsCount: goals.length,
  };
}

export async function getStudyAnalyticsReport(daysWindow = 30) {
  const [subjects, topics, sessions, goals, activityLogs, schedules, settings] = await Promise.all([
    storage.getAll(COLLECTIONS.STUDY_SUBJECTS),
    storage.getAll(COLLECTIONS.STUDY_TOPICS),
    storage.getAll(COLLECTIONS.STUDY_SESSIONS),
    storage.getAll(COLLECTIONS.STUDY_GOALS),
    storage.getAll(COLLECTIONS.STUDY_ACTIVITY_LOGS),
    storage.getAll(COLLECTIONS.SCHEDULES),
    studyService.getStudySettings(),
  ]);
  return {
    subjects,
    topics,
    sessions,
    goals,
    activityLogs,
    schedules,
    settings,
    report: computeStudyAnalyticsSnapshot({
      subjects,
      topics,
      sessions,
      goals,
      activityLogs,
      schedules,
      settings,
      daysWindow,
    }),
  };
}
