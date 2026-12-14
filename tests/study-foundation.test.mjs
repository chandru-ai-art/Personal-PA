import test from 'node:test';
import assert from 'node:assert/strict';

import { APP_CONFIG } from '../js/config.js';
import { STORE_NAMES } from '../js/database/indexeddb.js';
import { COLLECTIONS, SHEET_COLUMNS, SHEET_TABS, SYNCABLE_COLLECTIONS } from '../js/utils/constants.js';
import { validateImportPayload, validateRecord } from '../js/utils/validation.js';
import { recordToRow, rowToRecord } from '../js/services/sheets-service.js';
import {
  computeDailyTargetProgress,
  computeStudyGoalMinutes,
  computeStudyStreak,
} from '../js/services/study-service.js';

test('Database schema v4 preserves all 16 v3 stores and adds 5 study stores', () => {
  assert.equal(APP_CONFIG.DB_VERSION, 4);
  assert.equal(APP_CONFIG.SCHEMA_VERSION, 4);

  const legacyStores = [
    'schedules', 'todos', 'events', 'projects', 'notes', 'habits', 'habit_logs',
    'goals', 'time_logs', 'settings', 'activity_log', 'sync_metadata',
    'notifications', 'sync_queue', 'sync_meta', 'backups',
  ];
  for (const name of legacyStores) {
    assert.ok(STORE_NAMES.includes(name), `Missing preserved store: ${name}`);
  }

  const studyStores = [
    'study_subjects', 'study_topics', 'study_sessions', 'study_goals', 'study_activity_logs',
  ];
  for (const name of studyStores) {
    assert.ok(STORE_NAMES.includes(name), `Missing study store: ${name}`);
    assert.ok(SYNCABLE_COLLECTIONS.includes(name), `Missing syncable collection: ${name}`);
    assert.ok(SHEET_TABS[name], `Missing SHEET_TABS for: ${name}`);
    assert.ok(Array.isArray(SHEET_COLUMNS[name]), `Missing SHEET_COLUMNS for: ${name}`);
  }
});

test('Validation rules enforce Study collection invariants', () => {
  const badTopic = validateRecord(COLLECTIONS.STUDY_TOPICS, { title: 'Graphs' });
  assert.equal(badTopic.valid, false);

  const goodTopic = validateRecord(COLLECTIONS.STUDY_TOPICS, {
    title: 'Graphs',
    subjectId: 'sub_1',
    estimatedMinutes: 90,
    completedMinutes: 30,
    masteryLevel: 'Learning',
  });
  assert.equal(goodTopic.valid, true);
  assert.equal(goodTopic.sanitized.masteryLevel, 'Learning');

  const badSession = validateRecord(COLLECTIONS.STUDY_SESSIONS, {
    title: 'DSA',
    date: '2026-12-14',
    durationSeconds: 0,
  });
  assert.equal(badSession.valid, false);

  const goodSession = validateRecord(COLLECTIONS.STUDY_SESSIONS, {
    title: 'DSA Practice',
    subjectId: 'sub_1',
    date: '2026-12-14',
    durationSeconds: 1800,
    mode: 'pomodoro',
  });
  assert.equal(goodSession.valid, true);
  assert.equal(goodSession.sanitized.mode, 'pomodoro');
});

test('validateImportPayload accepts both legacy and v4 Study collections', () => {
  const payload = {
    collections: {
      todos: [{ id: 'tod_1', title: 'Existing task', status: 'pending' }],
      study_subjects: [{ id: 'stu_1', title: 'Algorithms', color: '#6366F1', targetHoursPerWeek: 8 }],
      study_topics: [{ id: 'top_1', subjectId: 'stu_1', title: 'Trees', estimatedMinutes: 60 }],
      study_sessions: [{ id: 'ses_1', title: 'Trees Review', date: '2026-12-14', durationSeconds: 1500 }],
      study_goals: [{ id: 'gol_1', title: 'Daily 2h', period: 'daily', targetMinutes: 120 }],
    },
  };
  const res = validateImportPayload(payload);
  assert.equal(res.valid, true, res.errors.join('; '));
  assert.equal(res.collections.todos.length, 1);
  assert.equal(res.collections.study_subjects.length, 1);
});

test('Sheets recordToRow and rowToRecord round-trip Study collections', () => {
  const subj = {
    id: 'stu_1',
    title: 'Operating Systems',
    color: '#0F766E',
    targetHoursPerWeek: 6,
    priority: 'high',
    status: 'Active',
    description: 'Concurrency & memory',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
    deletedAt: null,
  };
  const subjRow = recordToRow(COLLECTIONS.STUDY_SUBJECTS, subj);
  assert.equal(subjRow.length, SHEET_COLUMNS[COLLECTIONS.STUDY_SUBJECTS].length);
  const subjBack = rowToRecord(COLLECTIONS.STUDY_SUBJECTS, subjRow);
  assert.equal(subjBack.title, 'Operating Systems');
  assert.equal(subjBack.targetHoursPerWeek, 6);

  const sess = {
    id: 'ses_1',
    title: 'Paging & TLB',
    subjectId: 'stu_1',
    topicId: 'top_1',
    mode: 'countdown',
    date: '2026-12-14',
    startTime: '09:00',
    endTime: '09:45',
    durationSeconds: 2700,
    plannedSeconds: 2700,
    breaksTaken: 1,
    notes: 'Solid session',
    status: 'completed',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
    deletedAt: null,
  };
  const sessRow = recordToRow(COLLECTIONS.STUDY_SESSIONS, sess);
  assert.equal(sessRow.length, SHEET_COLUMNS[COLLECTIONS.STUDY_SESSIONS].length);
  const sessBack = rowToRecord(COLLECTIONS.STUDY_SESSIONS, sessRow);
  assert.equal(sessBack.durationSeconds, 2700);
  assert.equal(sessBack.mode, 'countdown');
});

test('Study daily target, streak, and goal math compute accurately', () => {
  const sessions = [
    { date: '2026-12-14', subjectId: 'stu_1', durationSeconds: 3600 },
    { date: '2026-12-14', subjectId: 'stu_2', durationSeconds: 1800 },
    { date: '2026-12-13', subjectId: 'stu_1', durationSeconds: 3600 },
    { date: '2026-12-12', subjectId: 'stu_1', durationSeconds: 1800 },
  ];

  const progress = computeDailyTargetProgress(sessions, 120, '2026-12-14');
  assert.equal(progress.completedMinutes, 90);
  assert.equal(progress.remainingMinutes, 30);
  assert.equal(progress.percent, 75);
  assert.equal(progress.met, false);

  const streak = computeStudyStreak(sessions, 15, '2026-12-14');
  assert.equal(streak, 3);

  const goalMin = computeStudyGoalMinutes({ period: 'weekly', subjectId: 'stu_1' }, sessions, '2026-12-14');
  assert.equal(goalMin, 150);
});
