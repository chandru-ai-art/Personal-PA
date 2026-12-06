/**
 * Module 1: Advanced Productivity Dashboard (Overview).
 * Every metric, chart, and list comes directly from real IndexedDB/Drive records.
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { googleAuth } from '../auth/google-auth.js';
import { el, priorityBadgeClass, priorityWeight } from '../utils/helpers.js';
import { addDays, formatDateDisplay, formatRelativeTime, formatTimeDisplay, getGreeting, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { emptyState } from '../ui/components.js';
import { renderBarChart } from '../ui/charts.js';
import { router } from '../router.js';
import { openScheduleModal } from './schedules.js';
import { openTodoModal, toggleTodoComplete } from './todos.js';
import { openEventModal } from './events.js';
import { openProjectModal } from './projects.js';
import { openQuickNoteModal } from './notes.js';

let clockInterval = null;

function computeDailyProductivityScore({ todaySchedules, todayTasks, habits, today }) {
  let possible = 0;
  let achieved = 0;

  if (todaySchedules.length > 0) {
    possible += 35;
    const doneSch = todaySchedules.filter((s) => s.status === 'Completed').length;
    achieved += (doneSch / todaySchedules.length) * 35;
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

  const [schedules, todos, events, projects, habits, activities, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getAll(COLLECTIONS.PROJECTS),
    storage.getAll(COLLECTIONS.HABITS),
    storage.getAll(COLLECTIONS.ACTIVITY_LOG),
    storage.getPreferences(),
  ]);

  const today = todayDateStr();
  const rerender = () => renderDashboardModule(container);

  const todaySchedules = schedules
    .filter((s) => s.date === today)
    .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  const upcomingSchedules = schedules
    .filter((s) => s.date >= today && s.status !== 'Completed' && s.status !== 'Cancelled')
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
    .slice(0, 5);

  const pendingTasks = todos.filter((t) => t.status !== 'completed');
  const completedTasks = todos.filter((t) => t.status === 'completed');
  const overdueTasks = pendingTasks.filter((t) => t.dueDate && t.dueDate < today);
  const todayTasks = todos.filter((t) => t.dueDate === today || t.myDay);

  const upcomingEvents = events
    .filter((e) => (e.endDate || e.startDate) >= today)
    .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))
    .slice(0, 5);

  const activeProjects = projects
    .filter((p) => p.status !== 'Archived' && p.status !== 'Completed')
    .slice(0, 5);

  const priorityTasks = [...pendingTasks]
    .sort((a, b) => priorityWeight(b.priority) - priorityWeight(a.priority))
    .slice(0, 5);

  const recentActivity = [...activities]
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 6);

  const score = computeDailyProductivityScore({ todaySchedules, todayTasks, habits, today });

  const userName = googleAuth.user?.name ? `, ${googleAuth.user.name.split(' ')[0]}` : '';
  const messageText = pendingTasks.length === 0 && todaySchedules.length === 0
    ? 'Your workspace is clear. Add schedules, tasks, or goals to structure your day.'
    : overdueTasks.length > 0
    ? `You have ${overdueTasks.length} overdue task${overdueTasks.length > 1 ? 's' : ''} and ${todaySchedules.length} scheduled block${todaySchedules.length === 1 ? '' : 's'} today.`
    : `${pendingTasks.length} pending task${pendingTasks.length === 1 ? '' : 's'} and ${upcomingEvents.length} upcoming event${upcomingEvents.length === 1 ? '' : 's'} on your radar.`;

  const clockEl = el('span', { id: 'dash-live-clock', textContent: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  const updateClock = () => {
    const node = document.getElementById('dash-live-clock');
    if (node) node.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };
  updateClock();
  clockInterval = setInterval(updateClock, 1000);

  // Build weekly completion bar chart data (last 7 days from real completedAt timestamps)
  const weekLabels = [];
  const weekValues = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i);
    const [yy, mm, dd] = d.split('-').map(Number);
    weekLabels.push(new Date(yy, mm - 1, dd).toLocaleDateString(undefined, { weekday: 'short' }));
    const count = completedTasks.filter((t) => (t.completedAt || t.updatedAt || '').slice(0, 10) === d).length;
    weekValues.push(count);
  }
  const weekChartContainer = el('div', { className: 'chart-canvas-wrap', style: 'height:190px;' });
  renderBarChart(weekChartContainer, { labels: weekLabels, values: weekValues, height: 190 });

  const kpiCards = [
    { label: "Today's Schedules", val: todaySchedules.length, sub: `${upcomingSchedules.length} upcoming`, icon: 'clock', route: 'schedules', tone: 'var(--accent-soft)', fg: 'var(--accent-text)' },
    { label: 'Pending Tasks', val: pendingTasks.length, sub: `${todayTasks.filter((t) => t.status !== 'completed').length} for today`, icon: 'checkSquare', route: 'tasks', tone: 'var(--status-info-bg)', fg: 'var(--status-info)' },
    { label: 'Completed Tasks', val: completedTasks.length, sub: 'Total finished', icon: 'check', route: 'tasks', tone: 'var(--status-success-bg)', fg: 'var(--status-success)' },
    { label: 'Upcoming Events', val: upcomingEvents.length, sub: 'Scheduled ahead', icon: 'calendarRange', route: 'events', tone: 'var(--accent-soft)', fg: 'var(--accent-text)' },
    { label: 'Active Projects', val: activeProjects.length, sub: `${projects.length} total`, icon: 'folderKanban', route: 'projects', tone: 'var(--status-warning-bg)', fg: 'var(--status-warning)' },
    { label: 'Overdue Tasks', val: overdueTasks.length, sub: overdueTasks.length ? 'Needs attention' : 'All caught up', icon: 'alertTriangle', route: 'my-day', tone: 'var(--status-danger-bg)', fg: 'var(--status-danger)' },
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
          googleAuth.user?.email ? el('span', { className: 'badge badge-accent', textContent: googleAuth.user.email }) : el('span', { className: 'badge badge-neutral', textContent: 'Offline / Local Mode' }),
        ]),
        el('p', { className: 'hero-message', textContent: messageText }),
      ]),
      el('div', { className: 'hero-right' }, [
        el('div', { className: 'score-ring-card' }, [
          el('div', { className: 'score-ring-meta' }, [
            el('span', { className: 'score-ring-value', textContent: `${score}%` }),
            el('span', { className: 'score-ring-label', textContent: 'Daily Productivity Score' }),
          ]),
        ]),
      ]),
    ]),

    // Quick Actions Bar
    el('div', { className: 'quick-actions-bar' }, [
      el('button', { className: 'btn btn-primary btn-sm', type: 'button', onClick: () => openTodoModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('plus', 14), 'Add Task']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openScheduleModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('clock', 14), 'Add Schedule']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openEventModal(null, { defaultDate: today, onSaved: rerender }) }, [createIcon('calendarRange', 14), 'Add Event']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openQuickNoteModal({ onSaved: rerender }) }, [createIcon('fileText', 14), 'Add Note']),
      el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => openProjectModal(null, { onSaved: rerender }) }, [createIcon('folderKanban', 14), 'Create Project']),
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
      // Today's Timeline
      el('div', { className: 'card col-span-7' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('clock', 16), "Today's Timeline"]),
          el('button', { className: 'btn-link', type: 'button', textContent: 'View All →', onClick: () => router.navigate('schedules') }),
        ]),
        el('div', { className: 'card-body' },
          todaySchedules.length === 0
            ? emptyState({
                icon: 'clock',
                title: 'No schedules planned for today',
                description: 'Add a time block to organize your day.',
                actionLabel: 'Add Schedule',
                onAction: () => openScheduleModal(null, { defaultDate: today, onSaved: rerender }),
              })
            : el('div', { className: 'timeline-list' },
                todaySchedules.map((s) =>
                  el('div', { className: 'timeline-item' }, [
                    el('span', { className: 'timeline-time', textContent: formatTimeDisplay(s.startTime, prefs.timeFormat) }),
                    el('span', { className: 'timeline-marker' }),
                    el('div', {}, [
                      el('div', { className: 'timeline-title', textContent: s.title }),
                      el('div', { className: 'timeline-meta', textContent: `${s.category}${s.location ? ` • ${s.location}` : ''}` }),
                    ]),
                    el('span', { className: `badge ${s.status === 'Completed' ? 'badge-success' : 'badge-neutral'}`, textContent: s.status }),
                  ])
                )
              )
        ),
      ]),

      // Weekly Completion Overview Chart
      el('div', { className: 'card col-span-5' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Weekly Completion Overview']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Analytics →', onClick: () => router.navigate('analytics') }),
        ]),
        el('div', { className: 'card-body' }, weekChartContainer),
      ]),

      // Priority Tasks
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('checkSquare', 16), 'Priority Tasks']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'All Tasks →', onClick: () => router.navigate('tasks') }),
        ]),
        el('div', { className: 'card-body' },
          priorityTasks.length === 0
            ? emptyState({ icon: 'checkSquare', title: 'No pending tasks', description: 'Create a task to track your priorities.' })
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

      // Upcoming Events & Schedules
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('calendarRange', 16), 'Upcoming Events']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Events →', onClick: () => router.navigate('events') }),
        ]),
        el('div', { className: 'card-body' },
          upcomingEvents.length === 0
            ? emptyState({ icon: 'calendarRange', title: 'No upcoming events', description: 'Keep track of conferences, deadlines, and meetings.' })
            : el('div', { className: 'compact-list' },
                upcomingEvents.map((ev) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('span', { className: 'badge badge-info', textContent: ev.category }),
                      el('span', { className: 'compact-row-title', textContent: ev.title }),
                    ]),
                    el('span', { style: 'font-size:11px;color:var(--text-muted);', textContent: formatDateDisplay(ev.startDate, prefs.dateFormat) }),
                  ])
                )
              )
        ),
      ]),

      // Active Projects
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('folderKanban', 16), 'Active Projects']),
          el('button', { className: 'btn-link', type: 'button', textContent: 'Projects →', onClick: () => router.navigate('projects') }),
        ]),
        el('div', { className: 'card-body' },
          activeProjects.length === 0
            ? emptyState({ icon: 'folderKanban', title: 'No active projects', description: 'Start a project to organize linked tasks and deadlines.' })
            : el('div', { className: 'compact-list' },
                activeProjects.map((p) => {
                  const linked = todos.filter((t) => t.projectId === p.id);
                  const pct = linked.length
                    ? Math.round((linked.filter((t) => t.status === 'completed').length / linked.length) * 100)
                    : (p.progress || 0);
                  return el('div', { className: 'compact-row', style: 'flex-direction:column;align-items:stretch;gap:6px;' }, [
                    el('div', { style: 'display:flex;justify-content:space-between;align-items:center;' }, [
                      el('span', { style: 'font-weight:600;font-size:var(--text-sm);', textContent: p.title }),
                      el('span', { style: 'font-size:11px;color:var(--text-muted);', textContent: `${pct}% • ${p.status}` }),
                    ]),
                    el('div', { className: 'progress-track' }, [
                      el('div', { className: 'progress-fill', style: `width:${pct}%;` }),
                    ]),
                  ]);
                })
              )
        ),
      ]),

      // Recent Activity
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('refresh', 16), 'Recent Activity']),
        ]),
        el('div', { className: 'card-body' },
          recentActivity.length === 0
            ? emptyState({ icon: 'refresh', title: 'No recorded activity yet', description: 'Actions across tasks, schedules, notes, and habits appear here.' })
            : el('div', { className: 'compact-list' },
                recentActivity.map((act) =>
                  el('div', { className: 'compact-row' }, [
                    el('span', { className: 'compact-row-title', textContent: act.title }),
                    el('span', { style: 'font-size:11px;color:var(--text-muted);flex-shrink:0;', textContent: formatRelativeTime(act.createdAt) }),
                  ])
                )
              )
        ),
      ]),
    ])
  );
}
