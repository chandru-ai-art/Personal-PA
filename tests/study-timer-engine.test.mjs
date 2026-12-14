import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSessionPayload,
  checkpointTimerState,
  createTimerState,
  getTimerMetrics,
  pauseTimerState,
  reconcileTimerAtTimestamp,
  resumeTimerState,
} from '../js/services/study-timer-engine.js';

test('Stopwatch calculates accurate elapsed time from timestamps across pause/resume', () => {
  const t0 = 1_700_000_000_000;
  let timer = createTimerState({ mode: 'stopwatch', title: 'Linear Algebra' }, t0);

  // Run 90 seconds
  let m = getTimerMetrics(timer, t0 + 90_000);
  assert.equal(m.totalProductiveSeconds, 90);
  assert.equal(m.totalPausedSeconds, 0);

  // Pause at +90s for 45s
  timer = pauseTimerState(timer, t0 + 90_000);
  m = getTimerMetrics(timer, t0 + 135_000);
  assert.equal(m.totalProductiveSeconds, 90);
  assert.equal(m.totalPausedSeconds, 45);

  // Resume at +135s and run another 30s (to +165s)
  timer = resumeTimerState(timer, t0 + 135_000);
  m = getTimerMetrics(timer, t0 + 165_000);
  assert.equal(m.totalProductiveSeconds, 120);
  assert.equal(m.totalPausedSeconds, 45);
  assert.equal(m.totalBreakSeconds, 0);
});

test('Backward system clock jump never reduces accumulated elapsed time', () => {
  const t0 = 1_700_000_000_000;
  let timer = createTimerState({ mode: 'stopwatch', title: 'Physics' }, t0);
  timer = checkpointTimerState(timer, t0 + 60_000);

  // Clock jumps backward by 10 minutes
  const m = getTimerMetrics(timer, t0 - 600_000);
  assert.equal(m.totalProductiveSeconds, 60);
});

test('Countdown caps duration at target across browser sleep/restart and emits 1 session', () => {
  const t0 = 1_700_000_000_000;
  const timer = createTimerState({
    sessionId: 'ses_cd_1',
    mode: 'countdown',
    targetSeconds: 1500, // 25 min
    title: 'OS Notes',
    subjectId: 'sub_os',
  }, t0);

  // Browser suspended and reopened 5 hours later
  const { nextTimer, sessionsToSave, events, finished } = reconcileTimerAtTimestamp(timer, t0 + 5 * 3600 * 1000);
  assert.equal(finished, true);
  assert.equal(nextTimer, null);
  assert.equal(sessionsToSave.length, 1);
  assert.equal(sessionsToSave[0].id, 'ses_cd_1');
  assert.equal(sessionsToSave[0].durationSeconds, 1500);
  assert.equal(sessionsToSave[0].mode, 'countdown');
  assert.equal(events[0].type, 'countdown_completed');
});

test('Pomodoro keeps breaks strictly separate from productive study duration', () => {
  const t0 = 1_700_000_000_000;
  let timer = createTimerState({
    sessionId: 'ses_pomo_1',
    mode: 'pomodoro',
    focusSeconds: 1500, // 25m
    shortBreakSeconds: 300, // 5m
    longBreakSeconds: 900, // 15m
    sessionsBeforeLongBreak: 4,
    title: 'Algorithms',
  }, t0);

  // Finish 25m focus block + 2m into short break
  const rec1 = reconcileTimerAtTimestamp(timer, t0 + 1620_000);
  assert.equal(rec1.sessionsToSave.length, 1);
  assert.equal(rec1.sessionsToSave[0].id, 'ses_pomo_1_b1');
  assert.equal(rec1.sessionsToSave[0].durationSeconds, 1500);
  assert.equal(rec1.nextTimer.phase, 'short_break');

  const mBreak = getTimerMetrics(rec1.nextTimer, t0 + 1620_000);
  assert.equal(mBreak.totalProductiveSeconds, 1500);
  assert.equal(mBreak.totalBreakSeconds, 120);

  // Break completes at 25m + 5m = 1800s; user returns 2s later
  const rec2 = reconcileTimerAtTimestamp(rec1.nextTimer, t0 + 1802_000);
  assert.equal(rec2.nextTimer.phase, 'focus');
  assert.equal(rec2.nextTimer.focusBlockIndex, 2);
  assert.equal(rec2.nextTimer.status, 'running');

  const mNextFocus = getTimerMetrics(rec2.nextTimer, t0 + 1802_000);
  assert.equal(mNextFocus.totalBreakSeconds, 300);
  assert.equal(mNextFocus.totalProductiveSeconds, 1502);
});

test('Pomodoro restart recovery after long absence saves 1 completed block and pauses safely', () => {
  const t0 = 1_700_000_000_000;
  const timer = createTimerState({
    sessionId: 'ses_pomo_sleep',
    mode: 'pomodoro',
    focusSeconds: 1500,
    shortBreakSeconds: 300,
    longBreakSeconds: 900,
    sessionsBeforeLongBreak: 4,
  }, t0);

  // Reopen browser 8 hours later
  const rec = reconcileTimerAtTimestamp(timer, t0 + 8 * 3600 * 1000);
  assert.equal(rec.sessionsToSave.length, 1);
  assert.equal(rec.sessionsToSave[0].durationSeconds, 1500);
  assert.equal(rec.nextTimer.phase, 'focus');
  assert.equal(rec.nextTimer.focusBlockIndex, 2);
  assert.equal(rec.nextTimer.status, 'paused');
});

test('Duplicate session prevention skips already-saved block IDs and supports manual time correction', () => {
  const t0 = 1_700_000_000_000;
  const timer = createTimerState({
    sessionId: 'ses_dup_1',
    mode: 'pomodoro',
    focusSeconds: 1500,
    shortBreakSeconds: 300,
    longBreakSeconds: 900,
    sessionsBeforeLongBreak: 4,
    savedSessionIds: ['ses_dup_1_b1'],
  }, t0);

  const rec = reconcileTimerAtTimestamp(timer, t0 + 1600_000);
  assert.equal(rec.sessionsToSave.length, 0);

  const corrected = buildSessionPayload(timer, {
    durationSeconds: 1200,
    plannedSeconds: 1500,
    nowMs: t0 + 1200_000,
    override: { durationSeconds: 1800, notes: 'Included 10m offline reading' },
  });
  assert.equal(corrected.id, 'ses_dup_1_b1');
  assert.equal(corrected.durationSeconds, 1800);
  assert.equal(corrected.notes, 'Included 10m offline reading');
});
