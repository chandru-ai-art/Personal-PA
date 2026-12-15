import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeTaskSummary,
  selectUpcomingEvents,
  selectUpcomingTasks,
  shouldShowStudyReminder,
} from '../js/services/home-summary.js';

test('computeTaskSummary calculates completed, total, todayOpen, and percent accurately', () => {
  const todos = [
    { id: '1', title: 'A', status: 'completed', dueDate: '2026-12-14' },
    { id: '2', title: 'B', status: 'pending', dueDate: '2026-12-14' },
    { id: '3', title: 'C', status: 'pending', myDay: true },
    { id: '4', title: 'D', status: 'pending', dueDate: '2026-12-20' },
  ];
  const res = computeTaskSummary(todos, '2026-12-14');
  assert.deepEqual(res, { total: 4, completed: 1, pending: 3, todayOpen: 2, percent: 25 });
  assert.deepEqual(computeTaskSummary([], '2026-12-14'), { total: 0, completed: 0, pending: 0, todayOpen: 0, percent: 0 });
});

test('selectUpcomingTasks prioritizes today/myDay tasks, sorts by dueDate & priority, and caps at 5', () => {
  const todos = [
    { id: 'done', title: 'Done', status: 'completed', dueDate: '2026-12-14', priority: 'urgent' },
    { id: 'later', title: 'Later', status: 'pending', dueDate: '2026-12-20', priority: 'urgent' },
    { id: 'today_low', title: 'Today Low', status: 'pending', dueDate: '2026-12-14', priority: 'low' },
    { id: 'today_high', title: 'Today High', status: 'pending', dueDate: '2026-12-14', priority: 'high' },
    { id: 'tom_med', title: 'Tomorrow', status: 'pending', dueDate: '2026-12-15', priority: 'medium' },
    { id: 'nodate1', title: 'No Date 1', status: 'pending', priority: 'low' },
    { id: 'nodate2', title: 'No Date 2', status: 'pending', priority: 'low' },
  ];
  const picked = selectUpcomingTasks(todos, '2026-12-14', 5);
  assert.equal(picked.length, 5);
  assert.equal(picked[0].id, 'today_high');
  assert.equal(picked[1].id, 'today_low');
  assert.equal(picked[2].id, 'tom_med');
  assert.ok(!picked.some((t) => t.id === 'done'));
});

test('selectUpcomingEvents filters out past/cancelled events and caps at 3 sorted chronologically', () => {
  const events = [
    { id: 'past', title: 'Past', startDate: '2026-12-10', endDate: '2026-12-10' },
    { id: 'canc', title: 'Cancelled', startDate: '2026-12-15', status: 'cancelled' },
    { id: 'e3', title: 'Event 3', startDate: '2026-12-18', startTime: '09:00' },
    { id: 'e1', title: 'Event 1', startDate: '2026-12-14', startTime: '14:00' },
    { id: 'e2', title: 'Event 2', startDate: '2026-12-15', startTime: '10:00' },
    { id: 'e4', title: 'Event 4', startDate: '2026-12-22' },
  ];
  const picked = selectUpcomingEvents(events, '2026-12-14', 3);
  assert.deepEqual(picked.map((e) => e.id), ['e1', 'e2', 'e3']);
});

test('shouldShowStudyReminder hides when active timer exists or daily target is met', () => {
  assert.equal(shouldShowStudyReminder({ activeTimer: null, dailyProgress: { met: false, remainingMinutes: 45 } }), true);
  assert.equal(shouldShowStudyReminder({ activeTimer: { status: 'running' }, dailyProgress: { met: false, remainingMinutes: 45 } }), false);
  assert.equal(shouldShowStudyReminder({ activeTimer: null, dailyProgress: { met: true, remainingMinutes: 0 } }), false);
});
