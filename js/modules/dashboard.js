/**
 * Aurora Productivity Dashboard (Overview):
 * - Real-data metrics, today's schedule & recurring occurrences, upcoming activities,
 *   focus time, daily progress, goal progress, weekly productivity chart & sync status.
 */
import { COLLECTIONS, getCategoryColor } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { googleAuth } from '../auth/google-auth.js';
import { syncManager } from '../cloud/sync-manager.js';
import { el, priorityBadgeClass, priorityWeight } from '../utils/helpers.js';
import { addDays, formatDateDisplay, formatRelativeTime, formatTimeDisplay, getGreeting, todayDateStr } from '../utils/dates.js';
import { expandScheduleOccurrences, formatRecurrenceLabel } from '../utils/recurrence.js';
import { createIcon } from '../ui/icons.js';
import { emptyState } from '../ui/components.js';
import { renderBarChart } from '../ui/charts.js';
import { router } from '../router.js';
import { openScheduleModal } from './schedules.js';
import { openTodoModal, toggleTodoComplete } from './todos.js';
import { openEventModal } from './events.js';
import { openGoalModal } from './habits.js';
import { formatDurationShort, startActivityTimer } from './time-tracker.js';

let clockInterval = null;

function computeDailyProductivityScore({ todayOccs, todayTasks, habits, today }) {
  let possible = 0;
  let achieved = 0;

  if (todayOccs.length > 0) {
    possible += 35;
    const doneSch = todayOccs.filter((s) => s.completedOnDate || s.effectiveStatus === 'Completed').length;
    achieved += (doneSch / todayOccs.length) * 35;
  }
  if (todayTasks.length > 0) {
    possible += 40;
    const doneTasks = todayTasks.filter((t) => t.status === 'completed').length;
    achieved += (doneTasks / todayTasks.length) * 40;
  }
  if (habits.length > 0) {
    possible += 25;
    const doneHabits = habits.filter((h) => (h.completions || []).includes(today)).length;
    achieved += (doneHabits / habits.length) * 25;
  }

  if (possible === 0) return 0;
  return Math.round((achieved / possible) * 100);
}

export async function renderDashboardModule(container) {
  if (clockInterval) {
    clearInterval(clockInterval);
    clockInterval = null;
  }

  const [schedules, todos, events, projects, habits, goals, timeLogs, activities, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getAll(COLLECTIONS.PROJECTS),
    storage.getAll(COLLECTIONS.HABITS),
    storage.getAll(COLLECTIONS.GOALS),
    storage.getAll(COLLECTIONS.TIME_LOGS),
    storage.getAll(COLLECTIONS.ACTIVITY_LOG),
    storage.getPreferences(),
  ]);

  const today = todayDateStr();
  const rerender = () => renderDashboardModule(container);

  const todayOccs = expandScheduleOccurrences(schedules, today, today);
  const upcomingOccs = expandScheduleOccurrences(schedules, today, addDays(today, 14))
    .filter((o) => !o.completedOnDate && o.effectiveStatus !== 'Cancelled')
    .slice(0, 6);

  const pendingTasks = todos.filter((t) => t.status !== 'completed');
  const completedTasks = todos.filter((t) => t.status === 'completed');
  const overdueTasks = pendingTasks.filter((t) => t.dueDate && t.dueDate < today);
  const todayTasks = todos.filter((t) => t.dueDate === today || t.myDay);

  const upcomingEvents = events
    .filter((e) => (e.endDate || e.startDate) >= today)
    .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))
    .slice(0, 5);

  const todayFocusSec = timeLogs
    .filter((l) => l.date === today)
    .reduce((sum, l) => sum + Number(l.durationSeconds || 0), 0);
  const weekFocusSec = timeLogs
    .filter((l) => l.date >= addDays(today, -6) && l.date <= today)
    .reduce((sum, l) => sum + Number(l.durationSeconds || 0), 0);

  const goalAvgPct = goals.length
    ? Math.round(goals.reduce((sum, g) => sum + Number(g.progress || 0), 0) / goals.length)
    : 0;

  const activeGoals = goals.filter((g) => g.status !== 'Completed').slice(0, 4);

  const priorityTasks = [...pendingTasks]
    .sort((a, b) => priorityWeight(b.priority) - priorityWeight(a.priority))
    .slice(0, 5);

  const recentActivity = [...activities]
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 5);

  const score = computeDailyProductivityScore({ todayOccs, todayTasks, habits, today });

  const userName = googleAuth.user?.name ? `, ${googleAuth.user.name.split(' ')[0]}` : '';
  const isNewWorkspace = schedules.length === 0 && todos.length === 0 && events.length === 0 && goals.length === 0;
  const messageText = isNewWorkspace
    ? 'Welcome to Aurora Productivity! Add your first schedule, create a task, or import an Excel timetable to begin.'
    : overdueTasks.length > 0
    ? `You have ${overdueTasks.length} overdue task${overdueTasks.length > 1 ? 's' : ''} and ${todayOccs.length} scheduled block${todayOccs.length === 1 ? '' : 's'} today.`
    : `${todayOccs.length} scheduled block${todayOccs.length === 1 ? '' : 's'} today • ${pendingTasks.length} task${pendingTasks.length === 1 ? '' : 's'} remaining.`;

  const clockEl = el('span', { id: 'dash-live-clock', textContent: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  const updateClock = () => {
    const node = document.getElementById('dash-live-clock');
    if (node) node.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };
  updateClock();
  clockInterval = setInterval(updateClock, 1000);

  // Weekly productivity bar chart (tasks completed + schedules completed over last 7 days)
  const weekLabels = [];
  const weekValues = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i);
    const [yy, mm, dd] = d.split('-').map(Number);
    weekLabels.push(new Date(yy, mm - 1, dd).toLocaleDateString(undefined, { weekday: 'short' }));
    const taskCount = completedTasks.filter((t) => (t.completedAt || t.updatedAt || '').slice(0, 10) === d).length;
    const dayOccDone = expandScheduleOccurrences(schedules, d, d).filter((o) => o.completedOnDate).length;
    weekValues.push(taskCount + dayOccDone);
  }
  const weekChartContainer = el('div', { className: 'chart-canvas-wrap', style: 'height:190px;' });
  renderBarChart(weekChartContainer, { labels: weekLabels, values: weekValues, color: 'var(--aurora-indigo)', height: 190 });

  const syncLabelMap = {
    synced: 'Synced with Google Sheets',
    syncing: 'Synchronizing...',
    offline: 'Offline (Queued Locally)',
    pending: 'Pending Local Changes',
    error: 'Sync Error',
    reconnect_required: 'Reconnect Google Required',
    conflict: 'Conflict Needs Resolution',
    disconnected: 'Local IndexedDB Mode',
  };

  const kpiCards = [
    { label: 'Total Schedules', val: schedules.length, sub: `${todayOccs.length} today`, icon: 'clock', route: 'timetable', tone: 'rgba(99,102,241,0.14)', fg: '#6366F1' },
    { label: 'Completed Tasks', val: completedTasks.length, sub: `${todos.length ? Math.round((completedTasks.length / todos.length) * 100) : 0}% completion`, icon: 'check', route: 'tasks', tone: 'var(--status-success-bg)', fg: 'var(--status-success)' },
    { label: 'Remaining Tasks', val: pendingTasks.length, sub: overdueTasks.length ? `${overdueTasks.length} overdue` : 'On track', icon: 'checkSquare', route: 'tasks', tone: 'var(--status-info-bg)', fg: 'var(--status-info)' },
    { label: 'Focus Time', val: formatDurationShort(todayFocusSec), sub: `${formatDurationShort(weekFocusSec)} this week`, icon: 'timer', route: 'time-tracker', tone: 'rgba(167,139,250,0.18)', fg: '#A78BFA' },
    { label: 'Daily Progress', val: `${score}%`, sub: `${todayOccs.filter((o) => o.completedOnDate).length}/${todayOccs.length} blocks done`, icon: 'flame', route: 'my-day', tone: 'var(--status-warning-bg)', fg: 'var(--status-warning)' },
    { label: 'Goal Progress', val: `${goalAvgPct}%`, sub: `${goals.filter((g) => g.status === 'Completed').length}/${goals.length} goals complete`, icon: 'target', route: 'habits', tone: 'rgba(251,113,133,0.15)', fg: '#FB7185' },
  ];

  container.replaceChildren(
    // Welcome Hero
    el('section', { className: 'dashboard-hero' }, [
      el('div', {}, [
        el('h2', { className: 'hero-greeting', textContent: `${getGreeting()}${userName}` }),
        el('div', { className: 'hero-meta' }, [
          el('span', { textContent: new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) }),
          el('span', { textContent: '•' }),
          clockEl,
          googleAuth.user?.email
            ? el('span', { className: 'badge badge-accent', textContent: googleAuth.user.email })
            : el('span', { className: 'badge badge-neutral', textContent: 'Offline-First Mode' }),
        ]),
        el('p', { className: 'hero-message', textContent: messageText }),
      ]),
      el('div', { className: 'hero-right' }, [
        el('div', { className: 'score-ring-card', style: 'cursor:pointer;', onClick: () => syncManager.openSyncStatusModal() }, [
          el('div', { className: 'score-ring-meta' }, [
            el('span', { className: 'score-ring-value', textContent: `${score}%` }),
            el('span', { className: 'score-ring-label', textContent: 'Daily Progress' }),
            el('span', {
              style: 'font-size:10px;color:var(--accent-text);margin-top:2px;font-weight:600;',
              textContent: syncLabelMap[syncManager.state] || syncManager.state,
            }),
          ]),
        ]),
      ]),
    ]),

    // Quick Actions Bar
    el('div', { className: 'quick-actions-bar' }, [
      el('button', { className: 'btn btn-primary btn-sm', type: 'button', onClick: () => openScheduleModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('clock', 14), 'Quick Add Schedule']),
      el('button', { className: 'btn btn-primary btn-sm', type: 'button', onClick: () => openTodoModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('plus', 14), 'Quick Add Task']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openGoalModal(null, { onSaved: rerender }) }, [createIcon('target', 14), 'Add Goal']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openEventModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('calendarRange', 14), 'Add Event']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => router.navigate('time-tracker') }, [createIcon('timer', 14), 'Time Tracker']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => router.navigate('excel') }, [createIcon('fileSpreadsheet', 14), 'Import Excel']),
    ]),

    // 6 Overview KPI Cards
    el('section', { className: 'kpi-grid' },
      kpiCards.map((k) =>
        el('div', { className: 'kpi-card', onClick: () => router.navigate(k.route) }, [
          el('div', { className: 'kpi-top' }, [
            el('span', { textContent: k.label }),
            el('span', { className: 'kpi-icon', style: `background:${k.tone};color:${k.fg};` }, createIcon(k.icon, 15)),
          ]),
          el('div', { className: 'kpi-value', textContent: String(k.val) }),
          el('div', { className: 'kpi-sub', textContent: k.sub }),
        ])
      )
    ),

    // Dashboard Bento Grid
    el('div', { className: 'dashboard-grid' }, [
      // Today's Schedule
      el('div', { className: 'card col-span-7' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('clock', 16), "Today's Schedule"]),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Timetable →', onClick: () => router.navigate('timetable', { view: 'day' }) }),
        ]),
        el('div', { className: 'card-body' },
          todayOccs.length === 0
            ? emptyState({
                icon: 'clock',
                title: 'No schedules planned for today',
                description: 'Add a time block or import an Excel timetable to structure your day.',
                actionLabel: 'Add Schedule',
                onAction: () => openScheduleModal(null, { defaultDate: today, onSaved: rerender }),
              })
            : el('div', { className: 'timeline-list' },
                todayOccs.map((occ) => {
                  const master = schedules.find((s) => s.id === occ.id) || occ;
                  return el('div', { className: 'timeline-item' }, [
                    el('span', { className: 'timeline-time', textContent: formatTimeDisplay(occ.startTime, prefs.timeFormat) }),
                    el('span', { className: 'timeline-marker', style: `background:${getCategoryColor(occ.category)};` }),
                    el('div', { style: 'min-width:0;' }, [
                      el('div', { className: `timeline-title ${occ.completedOnDate ? 'completed' : ''}`, style: occ.completedOnDate ? 'text-decoration:line-through;color:var(--text-muted);' : '', textContent: occ.title }),
                      el('div', { className: 'timeline-meta', textContent: `${occ.category}${occ.location ? ` • ${occ.location}` : ''}${formatRecurrenceLabel(occ) ? ` • ↻ ${formatRecurrenceLabel(occ)}` : ''}` }),
                    ]),
                    el('div', { style: 'display:flex;align-items:center;gap:6px;' }, [
                      el('button', {
                        className: 'icon-btn',
                        type: 'button',
                        title: 'Start focus timer',
                        onClick: () => startActivityTimer({ title: occ.title, category: occ.category, scheduleId: occ.id }),
                      }, createIcon('play', 14)),
                      el('input', {
                        type: 'checkbox',
                        className: 'ppa-checkbox',
                        checked: Boolean(occ.completedOnDate),
                        title: 'Mark complete',
                        onChange: async () => {
                          await storage.toggleScheduleCompletion(master, today);
                          rerender();
                        },
                      }),
                    ]),
                  ]);
                })
              )
        ),
      ]),

      // Weekly Productivity Chart
      el('div', { className: 'card col-span-5' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Weekly Productivity']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Analytics →', onClick: () => router.navigate('analytics') }),
        ]),
        el('div', { className: 'card-body' }, weekChartContainer),
      ]),

      // Upcoming Activities (Schedules + Events)
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('calendarDays', 16), 'Upcoming Activities']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Weekly View →', onClick: () => router.navigate('timetable', { view: 'week' }) }),
        ]),
        el('div', { className: 'card-body' },
          upcomingOccs.length === 0 && upcomingEvents.length === 0
            ? emptyState({ icon: 'calendarDays', title: 'No upcoming activities', description: 'Schedules and events for the next 14 days appear here.' })
            : el('div', { className: 'compact-list' }, [
                ...upcomingOccs.slice(0, 4).map((o) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('span', { className: 'badge badge-accent', textContent: o.category }),
                      el('span', { className: 'compact-row-title', textContent: o.title }),
                    ]),
                    el('span', { style: 'font-size:11px;color:var(--text-muted);flex-shrink:0;', textContent: `${formatDateDisplay(o.occurrenceDate, prefs.dateFormat)} ${formatTimeDisplay(o.startTime, prefs.timeFormat)}` }),
                  ])
                ),
                ...upcomingEvents.slice(0, 2).map((ev) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('span', { className: 'badge badge-info', textContent: `Event • ${ev.category}` }),
                      el('span', { className: 'compact-row-title', textContent: ev.title }),
                    ]),
                    el('span', { style: 'font-size:11px;color:var(--text-muted);flex-shrink:0;', textContent: formatDateDisplay(ev.startDate, prefs.dateFormat) }),
                  ])
                ),
              ])
        ),
      ]),

      // Priority Tasks
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('checkSquare', 16), 'Priority Tasks']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'All Tasks →', onClick: () => router.navigate('tasks') }),
        ]),
        el('div', { className: 'card-body' },
          priorityTasks.length === 0
            ? emptyState({
                icon: 'checkSquare',
                title: 'No pending tasks',
                description: 'Create a task to track your priorities.',
                actionLabel: 'Add Task',
                onAction: () => openTodoModal(null, { defaultDate: today, onSaved: rerender }),
              })
            : el('div', { className: 'compact-list' },
                priorityTasks.map((t) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('input', {
                        type: 'checkbox',
                        className: 'ppa-checkbox',
                        checked: false,
                        onChange: async () => {
                          await toggleTodoComplete(t);
                          rerender();
                        },
                      }),
                      el('span', { className: 'compact-row-title', textContent: t.title }),
                    ]),
                    el('div', { style: 'display:flex;align-items:center;gap:6px;' }, [
                      t.dueDate ? el('span', { style: 'font-size:11px;color:var(--text-muted);', textContent: formatDateDisplay(t.dueDate, prefs.dateFormat) }) : null,
                      el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority }),
                    ]),
                  ])
                )
              )
        ),
      ]),

      // Goal Progress
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('target', 16), 'Goal Progress']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Goals & Habits →', onClick: () => router.navigate('habits') }),
        ]),
        el('div', { className: 'card-body' },
          activeGoals.length === 0
            ? emptyState({
                icon: 'target',
                title: 'No active goals yet',
                description: 'Define measurable targets and track your progress.',
                actionLabel: 'Create Goal',
                onAction: () => openGoalModal(null, { onSaved: rerender }),
              })
            : el('div', { className: 'compact-list' },
                activeGoals.map((g) =>
                  el('div', { className: 'compact-row', style: 'flex-direction:column;align-items:stretch;gap:6px;' }, [
                    el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
                      el('span', { style: 'font-weight:600;font-size:var(--text-sm);', textContent: g.title }),
                      el('span', { style: 'font-size:11px;color:var(--text-muted);', textContent: `${g.progress}% • ${g.currentValue}/${g.targetValue} ${g.unit || '%'}` }),
                    ]),
                    el('div', { className: 'progress-track' }, [
                      el('div', { className: 'progress-fill', style: `width:${g.progress}%;` }),
                    ]),
                  ])
                )
              )
        ),
      ]),

      // Sync Status & Recent Activity
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('cloud', 16), 'Sync & Recent Activity']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Sync Details →', onClick: () => syncManager.openSyncStatusModal() }),
        ]),
        el('div', { className: 'card-body', style: 'display:grid;gap:12px;' }, [
          el('div', { className: 'compact-row', style: 'cursor:pointer;', onClick: () => syncManager.openSyncStatusModal() }, [
            el('div', { style: 'display:flex;align-items:center;gap:8px;' }, [
              createIcon('database', 15),
              el('span', { style: 'font-size:var(--text-xs);font-weight:600;', textContent: syncLabelMap[syncManager.state] || syncManager.state }),
            ]),
            el('span', {
              style: 'font-size:11px;color:var(--text-muted);',
              textContent: syncManager.lastSyncedAt ? `Last synced ${formatRelativeTime(syncManager.lastSyncedAt)}` : 'Not synced yet',
            }),
          ]),
          recentActivity.length === 0
            ? emptyState({ icon: 'refresh', title: 'No recent activity', description: 'Actions across timetables, tasks, and goals appear here.' })
            : el('div', { className: 'compact-list' },
                recentActivity.map((act) =>
                  el('div', { className: 'compact-row' }, [
                    el('span', { className: 'compact-row-title', textContent: act.title }),
                    el('span', { style: 'font-size:11px;color:var(--text-muted);flex-shrink:0;', textContent: formatRelativeTime(act.createdAt) }),
                  ])
                )
              ),
        ]),
      ]),
    ])
  );
}
