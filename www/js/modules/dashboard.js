/**
 * Futuristic 3D SaaS Dashboard (Overview):
 * - 4 Primary KPI Cards (Total Tasks, Completed Tasks, Remaining Tasks, Productivity Percentage)
 * - Today's Task List, Upcoming Schedule, Weekly Productivity Chart, Monthly Progress Chart,
 *   Task Category Distribution, Goal Progress Indicators, Deadline Notifications & Smart Insights.
 * Every metric, chart, and insight is computed from real IndexedDB records.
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
import { renderBarChart, renderDonutChart, renderLineChart, renderProgressRing } from '../ui/charts.js';
import { attachCard3DTilt } from '../ui/effects.js';
import { router } from '../router.js';
import { openScheduleModal } from './schedules.js';
import { openTodoModal, toggleTodoComplete } from './todos.js';
import { openEventModal } from './events.js';
import { openGoalModal } from './habits.js';
import { formatDurationShort, startActivityTimer } from './time-tracker.js';

let clockInterval = null;

function computeProductivityScore({ todayOccs, todayTasks, todos, habits, today }) {
  let possible = 0;
  let achieved = 0;

  if (todayOccs.length > 0) {
    possible += 35;
    const doneSch = todayOccs.filter((s) => s.completedOnDate || s.effectiveStatus === 'Completed').length;
    achieved += (doneSch / todayOccs.length) * 35;
  }
  const taskPool = todayTasks.length > 0 ? todayTasks : todos;
  if (taskPool.length > 0) {
    possible += 40;
    const doneTasks = taskPool.filter((t) => t.status === 'completed').length;
    achieved += (doneTasks / taskPool.length) * 40;
  }
  if (habits.length > 0) {
    possible += 25;
    const doneHabits = habits.filter((h) => (h.completions || []).includes(today)).length;
    achieved += (doneHabits / habits.length) * 25;
  }

  if (possible === 0) return 0;
  return Math.round((achieved / possible) * 100);
}

function buildSmartInsights({ todos, pendingTasks, overdueTasks, todayOccs, goals, habits, timeLogs, today }) {
  const insights = [];

  if (todos.length === 0 && todayOccs.length === 0 && goals.length === 0) {
    insights.push({
      tone: 'var(--status-info-bg)',
      fg: 'var(--status-info)',
      icon: 'target',
      title: 'Workspace Ready',
      detail: 'Add your first task, time-block a schedule in Daily Planner, or import an Excel timetable to generate live insights.',
    });
    return insights;
  }

  if (overdueTasks.length > 0) {
    insights.push({
      tone: 'var(--status-danger-bg)',
      fg: 'var(--status-danger)',
      icon: 'alertTriangle',
      title: `${overdueTasks.length} Overdue Task${overdueTasks.length > 1 ? 's' : ''}`,
      detail: `Oldest overdue: "${overdueTasks[0].title}" (due ${overdueTasks[0].dueDate}). Reschedule or tackle it in My Day.`,
    });
  }

  if (pendingTasks.length > 0) {
    const catMap = new Map();
    for (const t of pendingTasks) {
      const cat = t.category || 'Personal';
      catMap.set(cat, (catMap.get(cat) || 0) + 1);
    }
    const [topCat, topCount] = [...catMap.entries()].sort((a, b) => b[1] - a[1])[0];
    insights.push({
      tone: 'rgba(99, 102, 241, 0.14)',
      fg: 'var(--accent-primary)',
      icon: 'barChart3',
      title: `Top Pending Focus: ${topCat}`,
      detail: `${topCount} of ${pendingTasks.length} pending tasks belong to ${topCat}.`,
    });
  }

  const todayLogs = timeLogs.filter((l) => l.date === today);
  const todayFocusSec = todayLogs.reduce((s, l) => s + Number(l.durationSeconds || 0), 0);
  if (todayFocusSec > 0) {
    insights.push({
      tone: 'var(--status-success-bg)',
      fg: 'var(--status-success)',
      icon: 'timer',
      title: `Logged ${formatDurationShort(todayFocusSec)} Today`,
      detail: `Completed across ${todayLogs.length} focus session${todayLogs.length === 1 ? '' : 's'}.`,
    });
  } else if (todayOccs.length > 0) {
    const remainingBlocks = todayOccs.filter((o) => !o.completedOnDate).length;
    insights.push({
      tone: 'rgba(34, 211, 238, 0.14)',
      fg: 'var(--secondary-brand)',
      icon: 'clock',
      title: `${remainingBlocks} Schedule Block${remainingBlocks === 1 ? '' : 's'} Left Today`,
      detail: `Use the Play button on any scheduled block to track real focus time.`,
    });
  }

  if (habits.length > 0) {
    const doneToday = habits.filter((h) => (h.completions || []).includes(today)).length;
    insights.push({
      tone: 'var(--status-warning-bg)',
      fg: 'var(--status-warning)',
      icon: 'flame',
      title: `Habits: ${doneToday}/${habits.length} Checked Today`,
      detail: doneToday === habits.length ? 'All daily habits completed — streak protected!' : `${habits.length - doneToday} habit${habits.length - doneToday === 1 ? '' : 's'} still open for today.`,
    });
  }

  return insights.slice(0, 4);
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
  const overdueTasks = pendingTasks
    .filter((t) => t.dueDate && t.dueDate < today)
    .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  const todayTasks = todos
    .filter((t) => t.dueDate === today || t.myDay)
    .sort((a, b) => (a.status === 'completed' ? 1 : 0) - (b.status === 'completed' ? 1 : 0) || priorityWeight(b.priority) - priorityWeight(a.priority));

  const todayFocusSec = timeLogs
    .filter((l) => l.date === today)
    .reduce((sum, l) => sum + Number(l.durationSeconds || 0), 0);

  const score = computeProductivityScore({ todayOccs, todayTasks, todos, habits, today });
  const taskCompletionRate = todos.length ? Math.round((completedTasks.length / todos.length) * 100) : 0;

  const userName = googleAuth.user?.name ? `, ${googleAuth.user.name.split(' ')[0]}` : '';
  const isNewWorkspace = schedules.length === 0 && todos.length === 0 && events.length === 0 && goals.length === 0;
  const messageText = isNewWorkspace
    ? 'Welcome to your futuristic Personal PA command center. Create a task, schedule your day, or import an Excel timetable.'
    : overdueTasks.length > 0
    ? `${overdueTasks.length} overdue task${overdueTasks.length > 1 ? 's' : ''} need attention alongside ${todayOccs.length} scheduled block${todayOccs.length === 1 ? '' : 's'} today.`
    : `${pendingTasks.length} remaining task${pendingTasks.length === 1 ? '' : 's'} and ${todayOccs.length} scheduled block${todayOccs.length === 1 ? '' : 's'} planned today.`;

  const clockEl = el('span', { id: 'dash-live-clock', textContent: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  const updateClock = () => {
    const node = document.getElementById('dash-live-clock');
    if (node) node.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };
  updateClock();
  clockInterval = setInterval(updateClock, 1000);
  window.addEventListener('route:leaving', () => {
    if (clockInterval) {
      clearInterval(clockInterval);
      clockInterval = null;
    }
  }, { once: true });

  const heroRingWrap = el('div', { className: 'float-subtle' });
  renderProgressRing(heroRingWrap, { percent: score, size: 74, strokeWidth: 7, label: 'Productivity' });

  // 1. Weekly Productivity Chart (7 days)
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
  const weekChartContainer = el('div', { className: 'chart-canvas-wrap', style: 'height:200px;' });
  renderBarChart(weekChartContainer, { labels: weekLabels, values: weekValues, color: 'var(--accent-primary)', height: 200 });

  // 2. Monthly Progress Chart (Last 6 months completed tasks + completed schedules)
  const monthLabels = [];
  const monthValues = [];
  const nowDt = new Date();
  for (let m = 5; m >= 0; m--) {
    const dt = new Date(nowDt.getFullYear(), nowDt.getMonth() - m, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    monthLabels.push(dt.toLocaleDateString(undefined, { month: 'short' }));
    const tDone = completedTasks.filter((t) => (t.completedAt || t.updatedAt || '').slice(0, 7) === ym).length;
    const sDone = schedules.filter((s) => s.status === 'Completed' && (s.date || '').startsWith(ym)).length;
    monthValues.push(tDone + sDone);
  }
  const monthChartContainer = el('div', { className: 'chart-canvas-wrap', style: 'height:200px;' });
  renderLineChart(monthChartContainer, { labels: monthLabels, values: monthValues, color: 'var(--secondary-brand)', height: 200 });

  // 3. Task Category Distribution Donut
  const taskCatMap = new Map();
  for (const t of todos) {
    const cat = t.category || 'Personal';
    taskCatMap.set(cat, (taskCatMap.get(cat) || 0) + 1);
  }
  const taskCatSegments = [...taskCatMap.entries()].map(([label, value]) => ({
    label,
    value,
    color: getCategoryColor(label),
  }));
  const taskCatDonut = el('div', { style: 'padding:6px 0;' });
  renderDonutChart(taskCatDonut, taskCatSegments);

  // 4. Four Primary Statistic Cards (Section 6)
  const primaryStats = [
    {
      label: 'Total Tasks',
      val: todos.length,
      sub: `${todayTasks.length} scheduled for today`,
      icon: 'checkSquare',
      route: 'tasks',
      tone: 'rgba(99, 102, 241, 0.16)',
      fg: 'var(--accent-primary)',
    },
    {
      label: 'Completed Tasks',
      val: completedTasks.length,
      sub: `${taskCompletionRate}% task completion rate`,
      icon: 'check',
      route: 'tasks',
      tone: 'var(--status-success-bg)',
      fg: 'var(--status-success)',
    },
    {
      label: 'Remaining Tasks',
      val: pendingTasks.length,
      sub: overdueTasks.length ? `${overdueTasks.length} overdue attention` : 'All remaining on track',
      icon: 'clock',
      route: 'tasks',
      tone: overdueTasks.length ? 'var(--status-danger-bg)' : 'var(--status-info-bg)',
      fg: overdueTasks.length ? 'var(--status-danger)' : 'var(--status-info)',
    },
    {
      label: 'Productivity',
      val: `${score}%`,
      sub: `${todayOccs.filter((o) => o.completedOnDate).length}/${todayOccs.length} blocks • ${habits.filter((h) => (h.completions || []).includes(today)).length}/${habits.length} habits`,
      icon: 'barChart3',
      route: 'analytics',
      tone: 'rgba(167, 139, 250, 0.18)',
      fg: 'var(--accent-secondary)',
    },
  ];

  // Deadline Notifications (overdue + next 14 days across Tasks, Goals, Projects, Events)
  const horizonEnd = addDays(today, 14);
  const deadlines = [
    ...pendingTasks
      .filter((t) => t.dueDate && t.dueDate <= horizonEnd)
      .map((t) => ({ kind: 'Task', title: t.title, date: t.dueDate, route: 'tasks', priority: t.priority })),
    ...goals
      .filter((g) => g.status !== 'Completed' && g.targetDate && g.targetDate <= horizonEnd)
      .map((g) => ({ kind: 'Goal', title: g.title, date: g.targetDate, route: 'yearly-goals', priority: g.priority })),
    ...projects
      .filter((p) => p.status !== 'Completed' && p.status !== 'Archived' && p.deadline && p.deadline <= horizonEnd)
      .map((p) => ({ kind: 'Project', title: p.title, date: p.deadline, route: 'projects', priority: p.priority })),
    ...events
      .filter((ev) => ev.startDate && ev.startDate >= today && ev.startDate <= horizonEnd)
      .map((ev) => ({ kind: 'Event', title: ev.title, date: ev.startDate, route: 'events', priority: ev.priority })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 6);

  const insights = buildSmartInsights({ todos, pendingTasks, overdueTasks, todayOccs, goals, habits, timeLogs, today });

  const todayTaskDisplayList = todayTasks.length > 0 ? todayTasks.slice(0, 6) : pendingTasks.slice(0, 6);
  const todayTaskHeader = todayTasks.length > 0 ? `Today's Tasks (${todayTasks.filter((t) => t.status !== 'completed').length} open)` : 'Priority Tasks';

  const syncLabelMap = {
    synced: 'Synced with Sheets',
    syncing: 'Syncing...',
    offline: 'Offline Queue Active',
    pending: 'Pending Local Sync',
    error: 'Sync Error',
    reconnect_required: 'Reconnect Google',
    conflict: 'Conflict Needs Review',
    disconnected: 'Local IndexedDB Mode',
  };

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
          heroRingWrap,
          el('div', { className: 'score-ring-meta' }, [
            el('span', { className: 'score-ring-value', textContent: `${score}%` }),
            el('span', { className: 'score-ring-label', textContent: 'Daily Efficiency' }),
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
      el('button', { className: 'btn btn-primary btn-sm', type: 'button', onClick: () => openTodoModal(null, { defaultDate: today, defaultMyDay: true, onSaved: rerender }) }, [createIcon('plus', 14), 'Add Task']),
      el('button', { className: 'btn btn-primary btn-sm', type: 'button', onClick: () => openScheduleModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('clock', 14), 'Add Schedule']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openGoalModal(null, { onSaved: rerender }) }, [createIcon('target', 14), 'Add Goal']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openEventModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('calendarRange', 14), 'Add Event']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => router.navigate('daily-planner') }, [createIcon('sun', 14), 'Daily Planner']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => router.navigate('excel') }, [createIcon('fileSpreadsheet', 14), 'Excel Timetable']),
    ]),

    // Four Primary 3D Statistic Cards
    el('section', { className: 'kpi-grid-4 perspective-scene' },
      primaryStats.map((k) =>
        el('div', { className: 'kpi-card glass-3d-card', onClick: () => router.navigate(k.route) }, [
          el('div', { className: 'kpi-top' }, [
            el('span', { textContent: k.label }),
            el('span', { className: 'kpi-icon', style: `background:${k.tone};color:${k.fg};` }, createIcon(k.icon, 16)),
          ]),
          el('div', { className: 'kpi-value', textContent: String(k.val) }),
          el('div', { className: 'kpi-sub', textContent: k.sub }),
        ])
      )
    ),

    // Secondary Workspace Quick Pills
    el('div', { className: 'sub-metrics-strip' }, [
      el('button', { className: 'metric-chip', type: 'button', onClick: () => router.navigate('daily-planner') }, [
        createIcon('clock', 13),
        el('span', { textContent: `Today's Blocks: ${todayOccs.length}` }),
      ]),
      el('button', { className: 'metric-chip', type: 'button', onClick: () => router.navigate('time-tracker') }, [
        createIcon('timer', 13),
        el('span', { textContent: `Focus Today: ${formatDurationShort(todayFocusSec)}` }),
      ]),
      el('button', { className: 'metric-chip', type: 'button', onClick: () => router.navigate('yearly-goals') }, [
        createIcon('target', 13),
        el('span', { textContent: `Goals: ${goals.filter((g) => g.status === 'Completed').length}/${goals.length}` }),
      ]),
      el('button', { className: 'metric-chip', type: 'button', onClick: () => router.navigate('projects') }, [
        createIcon('folderKanban', 13),
        el('span', { textContent: `Projects: ${projects.filter((p) => p.status !== 'Archived').length}` }),
      ]),
    ]),

    // Dashboard Bento Workspace
    el('div', { className: 'dashboard-grid' }, [
      // Today's Task List
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('checkSquare', 16), todayTaskHeader]),
          el('button', { className: 'btn-link', type: 'button', textContent: 'My Tasks →', onClick: () => router.navigate('tasks') }),
        ]),
        el('div', { className: 'card-body' },
          todayTaskDisplayList.length === 0
            ? emptyState({
                icon: 'checkSquare',
                title: 'No tasks created yet',
                description: 'Create a task with due dates and priorities to track daily progress.',
                actionLabel: 'Add Task',
                onAction: () => openTodoModal(null, { defaultDate: today, defaultMyDay: true, onSaved: rerender }),
              })
            : el('div', { className: 'compact-list' },
                todayTaskDisplayList.map((t) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('input', {
                        type: 'checkbox',
                        className: 'ppa-checkbox',
                        checked: t.status === 'completed',
                        onChange: async () => {
                          await toggleTodoComplete(t);
                          rerender();
                        },
                      }),
                      el('span', { className: `compact-row-title ${t.status === 'completed' ? 'done' : ''}`, textContent: t.title }),
                    ]),
                    el('div', { style: 'display:flex;align-items:center;gap:6px;flex-shrink:0;' }, [
                      t.dueTime ? el('span', { style: 'font-size:11px;color:var(--text-muted);', textContent: formatTimeDisplay(t.dueTime, prefs.timeFormat) }) : null,
                      el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority }),
                    ]),
                  ])
                )
              )
        ),
      ]),

      // Upcoming Schedule
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('clock', 16), 'Upcoming Schedule']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Weekly Planner →', onClick: () => router.navigate('weekly-planner') }),
        ]),
        el('div', { className: 'card-body' },
          todayOccs.length === 0 && upcomingOccs.length === 0
            ? emptyState({
                icon: 'clock',
                title: 'No upcoming schedule blocks',
                description: 'Plan your day or import an Excel timetable.',
                actionLabel: 'Add Schedule',
                onAction: () => openScheduleModal(null, { defaultDate: today, onSaved: rerender }),
              })
            : el('div', { className: 'timeline-list' },
                (todayOccs.length > 0 ? todayOccs : upcomingOccs).slice(0, 6).map((occ) => {
                  const master = schedules.find((s) => s.id === occ.id) || occ;
                  return el('div', { className: 'timeline-item' }, [
                    el('span', { className: 'timeline-time', textContent: formatTimeDisplay(occ.startTime, prefs.timeFormat) }),
                    el('span', { className: 'timeline-marker', style: `background:${getCategoryColor(occ.category)};` }),
                    el('div', { style: 'min-width:0;' }, [
                      el('div', { className: 'timeline-title', style: occ.completedOnDate ? 'text-decoration:line-through;color:var(--text-muted);' : '', textContent: occ.title }),
                      el('div', { className: 'timeline-meta', textContent: `${occ.occurrenceDate === today ? 'Today' : formatDateDisplay(occ.occurrenceDate, prefs.dateFormat)} • ${occ.category}${formatRecurrenceLabel(occ) ? ` • ↻ ${formatRecurrenceLabel(occ)}` : ''}` }),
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
                        title: 'Toggle complete',
                        onChange: async () => {
                          await storage.toggleScheduleCompletion(master, occ.occurrenceDate);
                          rerender();
                        },
                      }),
                    ]),
                  ]);
                })
              )
        ),
      ]),

      // Weekly Activity Chart
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Weekly Activity Chart']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Analytics →', onClick: () => router.navigate('analytics') }),
        ]),
        el('div', { className: 'card-body' }, weekChartContainer),
      ]),

      // Monthly Productivity Chart
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Monthly Productivity Chart']),
          el('span', { className: 'badge badge-info', textContent: 'Last 6 Months' }),
        ]),
        el('div', { className: 'card-body' }, monthChartContainer),
      ]),

      // Task Category Distribution
      el('div', { className: 'card col-span-4' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('folderKanban', 16), 'Category Distribution']),
        ]),
        el('div', { className: 'card-body' }, taskCatDonut),
      ]),

      // Goal Progress Indicators
      el('div', { className: 'card col-span-4' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('target', 16), 'Goal Progress']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Yearly Goals →', onClick: () => router.navigate('yearly-goals') }),
        ]),
        el('div', { className: 'card-body' },
          goals.length === 0
            ? emptyState({
                icon: 'target',
                title: 'No goals yet',
                description: 'Set measurable yearly or monthly goals.',
                actionLabel: 'Add Goal',
                onAction: () => openGoalModal(null, { onSaved: rerender }),
              })
            : el('div', { className: 'compact-list' },
                goals.slice(0, 4).map((g) =>
                  el('div', { className: 'compact-row', style: 'flex-direction:column;align-items:stretch;gap:6px;' }, [
                    el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
                      el('span', { style: 'font-weight:600;font-size:var(--text-xs);', textContent: g.title }),
                      el('span', { style: 'font-size:11px;color:var(--text-muted);', textContent: `${g.progress}%` }),
                    ]),
                    el('div', { className: 'progress-track' }, [
                      el('div', { className: 'progress-fill', style: `width:${g.progress}%;` }),
                    ]),
                  ])
                )
              )
        ),
      ]),

      // Deadline Notifications
      el('div', { className: 'card col-span-4' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('bell', 16), 'Deadline Notifications']),
        ]),
        el('div', { className: 'card-body' },
          deadlines.length === 0
            ? emptyState({ icon: 'bell', title: 'No urgent deadlines', description: 'Upcoming task, goal, event, and project deadlines within 14 days appear here.' })
            : el('div', { className: 'compact-list' },
                deadlines.map((dl) => {
                  const isOverdue = dl.date < today;
                  const isToday = dl.date === today;
                  return el('div', { className: 'compact-row', style: 'cursor:pointer;', onClick: () => router.navigate(dl.route) }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('span', { className: `badge ${isOverdue ? 'badge-danger' : isToday ? 'badge-warning' : 'badge-info'}`, textContent: dl.kind }),
                      el('span', { className: 'compact-row-title', textContent: dl.title }),
                    ]),
                    el('span', {
                      style: `font-size:11px;flex-shrink:0;color:${isOverdue ? 'var(--status-danger)' : 'var(--text-muted)'};`,
                      textContent: isOverdue ? `Overdue (${dl.date})` : isToday ? 'Today' : formatDateDisplay(dl.date, prefs.dateFormat),
                    }),
                  ]);
                })
              )
        ),
      ]),

      // Smart Insights + Sync & Activity
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('flame', 16), 'Smart Insights']),
          el('span', { className: 'badge badge-accent', textContent: 'Live Data' }),
        ]),
        el('div', { className: 'card-body', style: 'display:grid;gap:10px;' },
          insights.map((ins) =>
            el('div', { className: 'insight-item' }, [
              el('span', { className: 'insight-icon', style: `background:${ins.tone};color:${ins.fg};` }, createIcon(ins.icon, 15)),
              el('div', { style: 'min-width:0;' }, [
                el('div', { style: 'font-size:var(--text-xs);font-weight:700;color:var(--text-primary);', textContent: ins.title }),
                el('div', { style: 'font-size:11px;color:var(--text-secondary);margin-top:2px;', textContent: ins.detail }),
              ]),
            ])
          )
        ),
      ]),

      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('cloud', 16), 'Cloud Sync & Recent Activity']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Sync Status →', onClick: () => syncManager.openSyncStatusModal() }),
        ]),
        el('div', { className: 'card-body', style: 'display:grid;gap:10px;' }, [
          el('div', { className: 'compact-row', style: 'cursor:pointer;', onClick: () => syncManager.openSyncStatusModal() }, [
            el('div', { style: 'display:flex;align-items:center;gap:8px;' }, [
              createIcon('database', 15),
              el('span', { style: 'font-size:var(--text-xs);font-weight:600;', textContent: syncLabelMap[syncManager.state] || syncManager.state }),
            ]),
            el('span', {
              style: 'font-size:11px;color:var(--text-muted);',
              textContent: syncManager.lastSyncedAt ? `Synced ${formatRelativeTime(syncManager.lastSyncedAt)}` : 'Local IndexedDB',
            }),
          ]),
          activities.length === 0
            ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Your recent edits across tasks, schedules, and goals will appear here.' })
            : el('div', { className: 'compact-list' },
                activities
                  .slice()
                  .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
                  .slice(0, 4)
                  .map((act) =>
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

  // Attach selective 3D micro-tilt to KPI cards on fine-pointer desktop devices
  attachCard3DTilt(container, '.glass-3d-card');
}
