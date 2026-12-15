import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

if (typeof globalThis.window === 'undefined') {
  globalThis.window = {
    location: { origin: 'http://localhost', hash: '#/study' },
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
  };
}
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    documentElement: { setAttribute: () => {} },
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
    body: { style: {}, classList: { toggle: () => {} } },
  };
}

const { validateSubjectFormInput, validateTopicFormInput } = await import('../js/modules/study/study-subjects.js');
const { validateStudyGoalInput, validateDailyTargetMinutes } = await import('../js/modules/study/study-goals.js');
const { validateStudySessionFormInput } = await import('../js/modules/study/study-history.js');
const { validateStudyActivityInput } = await import('../js/modules/study/study-activity.js');
const { validateTimerSetupConfig } = await import('../js/modules/study/study-timer.js');
const { validateStudySettingsInput } = await import('../js/modules/study/study-settings.js');
const { resolveStudyTab } = await import('../js/modules/study.js');

const STUDY_FILES = [
  '../js/modules/study.js',
  '../js/modules/study/study-dashboard.js',
  '../js/modules/study/study-subjects.js',
  '../js/modules/study/study-goals.js',
  '../js/modules/study/study-history.js',
  '../js/modules/study/study-activity.js',
  '../js/modules/study/study-timer.js',
  '../js/modules/study/study-analytics.js',
  '../js/modules/study/study-settings.js',
];

test('Batch A static checks: no footer:, no storage.delete(), no emptyState iconName/message mismatches', () => {
  for (const rel of STUDY_FILES) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.ok(!/\bfooter\s*:/.test(src), `Found legacy "footer:" option in ${rel} (must be footerButtons:)`);
    assert.ok(!/\bstorage\.delete\s*\(/.test(src), `Found broken storage.delete() in ${rel} (must be storage.remove())`);
    assert.ok(!/emptyState\s*\(\s*\{[^}]*\biconName\s*:/.test(src), `Found emptyState iconName: in ${rel} (must be icon:)`);
    assert.ok(!/emptyState\s*\(\s*\{[^}]*\bmessage\s*:/.test(src), `Found emptyState message: in ${rel} (must be description:)`);
  }
});

test('Subject & Topic validation rejects empty, duplicate, and out-of-range inputs', () => {
  const existingSubjects = [
    { id: 'sub_1', title: 'Algorithms' },
    { id: 'sub_2', title: 'Operating Systems' },
  ];

  assert.equal(validateSubjectFormInput({ title: '   ', targetHoursPerWeek: 5 }, existingSubjects).valid, false);
  assert.equal(validateSubjectFormInput({ title: ' algorithms ', targetHoursPerWeek: 5 }, existingSubjects).valid, false);
  assert.equal(validateSubjectFormInput({ title: 'Algorithms', targetHoursPerWeek: 5 }, existingSubjects, 'sub_1').valid, true);
  assert.equal(validateSubjectFormInput({ title: 'Databases', targetHoursPerWeek: -1 }, existingSubjects).valid, false);
  assert.equal(validateSubjectFormInput({ title: 'Databases', targetHoursPerWeek: 200 }, existingSubjects).valid, false);
  assert.equal(validateSubjectFormInput({ title: 'Databases', targetHoursPerWeek: 6 }, existingSubjects).valid, true);

  const existingTopics = [
    { id: 'top_1', subjectId: 'sub_1', title: 'Dynamic Programming' },
  ];
  assert.equal(validateTopicFormInput({ title: '', subjectId: 'sub_1', estimatedMinutes: 60, completedMinutes: 0 }, existingTopics).valid, false);
  assert.equal(validateTopicFormInput({ title: 'Graphs', subjectId: '', estimatedMinutes: 60, completedMinutes: 0 }, existingTopics).valid, false);
  assert.equal(validateTopicFormInput({ title: ' dynamic programming ', subjectId: 'sub_1', estimatedMinutes: 60, completedMinutes: 0 }, existingTopics).valid, false);
  // Same topic title under a different subject is allowed
  assert.equal(validateTopicFormInput({ title: 'Dynamic Programming', subjectId: 'sub_2', estimatedMinutes: 60, completedMinutes: 0 }, existingTopics).valid, true);
  // Self-edit allowed
  assert.equal(validateTopicFormInput({ title: 'Dynamic Programming', subjectId: 'sub_1', estimatedMinutes: 90, completedMinutes: 30 }, existingTopics, 'top_1').valid, true);
  assert.equal(validateTopicFormInput({ title: 'Graphs', subjectId: 'sub_1', estimatedMinutes: 0, completedMinutes: 0 }, existingTopics).valid, false);
  assert.equal(validateTopicFormInput({ title: 'Graphs', subjectId: 'sub_1', estimatedMinutes: 60, completedMinutes: -5 }, existingTopics).valid, false);
});

test('Study Goals, Daily Target, Sessions, Activity, Timer, and Study Settings validators enforce bounds', () => {
  assert.equal(validateStudyGoalInput({ title: '', targetMinutes: 60 }).valid, false);
  assert.equal(validateStudyGoalInput({ title: 'Goal', targetMinutes: 5 }).valid, false);
  assert.equal(validateStudyGoalInput({ title: 'Goal', targetMinutes: 10081 }).valid, false);
  assert.equal(validateStudyGoalInput({ title: 'Goal', targetMinutes: 120 }).valid, true);

  assert.equal(validateDailyTargetMinutes('').valid, false);
  assert.equal(validateDailyTargetMinutes(5).valid, false);
  assert.equal(validateDailyTargetMinutes(1441).valid, false);
  assert.deepEqual(validateDailyTargetMinutes('90'), { valid: true, minutes: 90, error: '' });

  assert.equal(validateStudySessionFormInput({ title: '', date: '2026-12-14', durationMinutes: 30 }).valid, false);
  assert.equal(validateStudySessionFormInput({ title: 'DSA', date: 'bad', durationMinutes: 30 }).valid, false);
  assert.equal(validateStudySessionFormInput({ title: 'DSA', date: '2026-12-14', durationMinutes: 0 }).valid, false);
  assert.equal(validateStudySessionFormInput({ title: 'DSA', date: '2026-12-14', durationMinutes: 45 }).valid, true);

  assert.equal(validateStudyActivityInput({ title: '', date: '2026-12-14', durationMinutes: 30, source: 'manual' }).valid, false);
  assert.equal(validateStudyActivityInput({ title: 'MDN', date: '2026-12-14', startTime: '99:99', durationMinutes: 30, source: 'web' }).valid, false);
  assert.equal(validateStudyActivityInput({ title: 'MDN', date: '2026-12-14', startTime: '10:30', durationMinutes: 0, source: 'web' }).valid, false);
  assert.equal(validateStudyActivityInput({ title: 'MDN', date: '2026-12-14', startTime: '10:30', durationMinutes: 25, source: 'web' }).valid, true);

  assert.equal(validateTimerSetupConfig({ mode: 'countdown', countdownMinutes: 0 }).valid, false);
  assert.equal(validateTimerSetupConfig({ mode: 'countdown', countdownMinutes: 25 }).valid, true);
  assert.equal(validateTimerSetupConfig({ mode: 'pomodoro', focusMinutes: 2, shortBreakMinutes: 5, longBreakMinutes: 15, cycles: 4 }).valid, false);
  assert.equal(validateTimerSetupConfig({ mode: 'pomodoro', focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, cycles: 4 }).valid, true);
  assert.equal(validateTimerSetupConfig({ mode: 'stopwatch' }).valid, true);

  assert.equal(validateStudySettingsInput({
    dailyTargetMinutes: 5, weeklyTargetMinutes: 840, focusDurationMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, sessionsBeforeLongBreak: 4,
  }).valid, false);
  assert.equal(validateStudySettingsInput({
    dailyTargetMinutes: 120, weeklyTargetMinutes: 840, focusDurationMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, sessionsBeforeLongBreak: 4,
  }).valid, true);
});

test('Study tab resolution supports all tabs + aliases and syncs URL hash via router.navigate', () => {
  assert.equal(resolveStudyTab('focus'), 'dashboard');
  assert.equal(resolveStudyTab('learning'), 'subjects');
  assert.equal(resolveStudyTab('insights'), 'analytics');
  assert.equal(resolveStudyTab('activity'), 'activity');
  assert.equal(resolveStudyTab('history'), 'history');
  assert.equal(resolveStudyTab('goals'), 'goals');
  assert.equal(resolveStudyTab('settings'), 'settings');
  assert.equal(resolveStudyTab('unknown'), null);

  const studySrc = fs.readFileSync(new URL('../js/modules/study.js', import.meta.url), 'utf8');
  assert.ok(studySrc.includes("router.navigate('study', { tab: targetTab })"));
});
