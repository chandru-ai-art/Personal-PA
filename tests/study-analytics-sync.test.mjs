import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { COLLECTIONS, SHEET_COLUMNS, SYNCABLE_COLLECTIONS } from '../js/utils/constants.js';
import { validateImportPayload } from '../js/utils/validation.js';
import { recordToRow, rowToRecord } from '../js/services/sheets-service.js';
import { verifyRecordsIntegrity } from '../js/database/integrity.js';
import { computeStudyAnalyticsSnapshot } from '../js/services/study-analytics-service.js';
import { buildStudyExportTables } from '../js/services/excel-service.js';

test('Study Analytics computes all 11 metrics accurately from real records', () => {
  const today = '2026-12-14';
  const subjects = [
    { id: 'sub_1', title: 'Algorithms', color: '#6366F1' },
    { id: 'sub_2', title: 'Systems', color: '#0F766E' },
  ];
  const topics = [
    { id: 'top_1', subjectId: 'sub_1', title: 'Dynamic Programming', completedMinutes: 60 },
  ];
  const sessions = [
    { id: 'ses_1', title: 'DP Practice', subjectId: 'sub_1', topicId: 'top_1', mode: 'pomodoro', date: '2026-12-14', durationSeconds: 3600, plannedSeconds: 3600, breaksTaken: 2 },
    { id: 'ses_2', title: 'Virtual Memory', subjectId: 'sub_2', topicId: '', mode: 'countdown', date: '2026-12-13', durationSeconds: 5400, plannedSeconds: 5400, breaksTaken: 1 },
    { id: 'ses_3', title: 'Graphs', subjectId: 'sub_1', topicId: '', mode: 'stopwatch', date: '2026-11-20', durationSeconds: 1800, plannedSeconds: 0, breaksTaken: 0 },
  ];
  const activityLogs = [
    { id: 'act_1', source: 'youtube', domain: 'youtube.com', channelOrCategory: 'MIT OCW', date: '2026-12-14', durationSeconds: 1800 },
    { id: 'act_2', source: 'web', domain: 'geeksforgeeks.org', channelOrCategory: 'GeeksforGeeks', date: '2026-12-14', durationSeconds: 1200 },
  ];
  const schedules = [
    { id: 'sch_1', title: 'Daily Study Block', category: 'Study', date: '2026-12-14', startTime: '09:00', endTime: '11:00', recurrence: 'none' },
  ];
  const settings = { dailyTargetMinutes: 60, shortBreakMinutes: 5 };

  const snap = computeStudyAnalyticsSnapshot({
    subjects,
    topics,
    sessions,
    goals: [{ id: 'g1', title: 'Daily 1h' }],
    activityLogs,
    schedules,
    settings,
    today,
    daysWindow: 30,
  });

  assert.equal(snap.dailySeries.length, 14);
  assert.equal(snap.weeklySeries.length, 8);
  assert.equal(snap.monthlySeries.length, 6);
  assert.equal(snap.totalStudyHours, 3); // 3600+5400+1800 = 10800s = 3h
  assert.equal(snap.focusSessionsCount, 3);
  assert.equal(snap.totalBreaksTaken, 3);
  assert.equal(snap.breakDurationSeconds, 900); // 3 * 5m = 15m = 900s
  assert.equal(snap.currentStreak, 2); // Dec 14 & Dec 13
  assert.equal(snap.daysTargetMet, 2); // 60m & 90m >= 60m
  assert.equal(snap.todayProgress.met, true);
  assert.equal(snap.bySubject[0].title, 'Algorithms');
  assert.equal(snap.bySubject[1].title, 'Systems');
  assert.equal(snap.byTopic[0].title, 'Dynamic Programming');
  assert.equal(snap.byWebsite.length, 2);
  assert.equal(snap.plannedHours, 2); // 2h scheduled on Dec 14
  assert.equal(snap.actualHours, 3);
});

test('Local database integrity check preserves valid records and blocks duplicate or invalid records', () => {
  const validMap = {
    [COLLECTIONS.TODOS]: [{ id: 't1', title: 'Read chapter 1', status: 'pending' }],
    [COLLECTIONS.STUDY_SUBJECTS]: [{ id: 's1', title: 'Math', color: '#6366F1', targetHoursPerWeek: 4 }],
    [COLLECTIONS.STUDY_TOPICS]: [{ id: 'top1', subjectId: 's1', title: 'Linear Algebra', estimatedMinutes: 60 }],
    [COLLECTIONS.STUDY_SESSIONS]: [{ id: 'ses1', title: 'Review', date: '2026-12-14', durationSeconds: 1200 }],
  };
  const okRes = verifyRecordsIntegrity(validMap);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.errorCount, 0);

  const dupMap = {
    [COLLECTIONS.STUDY_SESSIONS]: [
      { id: 'ses1', title: 'Review', date: '2026-12-14', durationSeconds: 1200 },
      { id: 'ses1', title: 'Review Dup', date: '2026-12-14', durationSeconds: 1200 },
    ],
  };
  const badRes = verifyRecordsIntegrity(dupMap);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errorCount >= 1);
});

test('Excel export builder formats all 5 Study Companion sheets cleanly', () => {
  const tables = buildStudyExportTables({
    subjects: [{ id: 's1', title: 'DSA', color: '#6366F1', targetHoursPerWeek: 6, priority: 'high', status: 'Active' }],
    topics: [{ id: 't1', subjectId: 's1', title: 'Graphs', estimatedMinutes: 90, completedMinutes: 45, masteryLevel: 'Learning', status: 'active' }],
    sessions: [{ id: 'ses1', title: 'BFS/DFS', subjectId: 's1', topicId: 't1', mode: 'pomodoro', date: '2026-12-14', durationSeconds: 1800, plannedSeconds: 1800, breaksTaken: 1 }],
    goals: [{ id: 'g1', title: 'Daily 1h', subjectId: 's1', period: 'daily', targetMinutes: 60, currentMinutes: 30, status: 'Active' }],
    activityLogs: [{ id: 'a1', source: 'web', domain: 'github.com', channelOrCategory: 'GitHub', title: 'Repo', date: '2026-12-14', durationSeconds: 600, productive: true }],
  });

  assert.deepEqual(Object.keys(tables), ['Study_Sessions', 'Study_Subjects', 'Study_Topics', 'Study_Goals', 'Website_Activity']);
  assert.equal(tables.Study_Sessions[1][2], 'DSA');
  assert.equal(tables.Study_Sessions[1][3], 'Graphs');
  assert.equal(tables.Study_Sessions[1][8], 30);
});

test('Existing v3 + v4 collections survive JSON backup validation and Google Sheets row round-trip', () => {
  const backupPayload = {
    collections: {
      schedules: [{ id: 'sch1', title: 'Lecture', date: '2026-12-14', startTime: '10:00', endTime: '11:00', category: 'Study' }],
      todos: [{ id: 'tod1', title: 'Assignment', status: 'pending' }],
      study_subjects: [{ id: 'sub1', title: 'Networks', color: '#38BDF8', targetHoursPerWeek: 5 }],
      study_activity_logs: [{ id: 'act1', source: 'youtube', domain: 'youtube.com', urlOrVideoId: 'abc1234', title: 'TCP/IP', channelOrCategory: 'NPTEL', date: '2026-12-14', durationSeconds: 1500 }],
    },
  };
  const validated = validateImportPayload(backupPayload);
  assert.equal(validated.valid, true, validated.errors.join('; '));

  for (const col of SYNCABLE_COLLECTIONS) {
    assert.ok(Array.isArray(SHEET_COLUMNS[col]), `Missing SHEET_COLUMNS for ${col}`);
  }
  const actRow = recordToRow(COLLECTIONS.STUDY_ACTIVITY_LOGS, backupPayload.collections.study_activity_logs[0]);
  const actBack = rowToRecord(COLLECTIONS.STUDY_ACTIVITY_LOGS, actRow);
  assert.equal(actBack.source, 'youtube');
  assert.equal(actBack.durationSeconds, 1500);
});

test('Service Worker RELATIVE_ASSETS exists on disk and includes all Study Companion modules', () => {
  const swText = fs.readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
  const matches = [...swText.matchAll(/'(\.\/[^']+)'/g)].map((m) => m[1]);
  const rootDir = path.resolve(path.dirname(new URL('../service-worker.js', import.meta.url).pathname));

  for (const rel of matches) {
    if (rel === './') continue;
    const full = path.join(rootDir, rel);
    assert.ok(fs.existsSync(full), `Service worker asset missing on disk: ${rel}`);
  }

  for (const required of [
    './css/study.css',
    './js/database/integrity.js',
    './js/services/study-service.js',
    './js/services/study-analytics-service.js',
    './js/services/study-timer-engine.js',
    './js/services/study-timer-math.js',
    './js/services/extension-bridge.js',
    './js/modules/study.js',
    './js/modules/study/study-analytics.js',
    './js/modules/study/study-dashboard.js',
    './js/modules/study/study-timer.js',
  ]) {
    assert.ok(matches.includes(required), `Missing ${required} in service-worker.js RELATIVE_ASSETS`);
  }
});
