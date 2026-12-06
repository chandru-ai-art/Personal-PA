/**
 * Module 9: Productivity Analytics (Real application data, date filters, native charts).
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el } from '../utils/helpers.js';
import { addDays, dateInRange, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { renderBarChart, renderDonutChart, renderLineChart } from '../ui/charts.js';

const state = {
  range: '30', // 7 | 30 | 90 | custom
  customStart: addDays(todayDateStr(), -29),
  customEnd: todayDateStr(),
};

export async function renderAnalyticsModule(container) {
  const [todos, schedules, projects, habits] = await Promise.all([
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.PROJECTS),
    storage.getAll(COLLECTIONS.HABITS),
  ]);

  const today = todayDateStr();
  let startStr = addDays(today, -29);
  let endStr = today;
  if (state.range === '7') startStr = addDays(today, -6);
  else if (state.range === '90') startStr = addDays(today, -89);
  else if (state.range === 'custom') {
    startStr = state.customStart || addDays(today, -29);
    endStr = state.customEnd || today;
  }

  const rerender = () => renderAnalyticsModule(container);

  const completedTasks = todos.filter((t) => t.status === 'completed');
  const pendingTasks = todos.filter((t) => t.status !== 'completed');
  const overdueTasks = pendingTasks.filter((t) => t.dueDate && t.dueDate < today);

  const rangeSchedules = schedules.filter((s) => dateInRange(s.date, startStr, endStr));
  const completedSchedules = rangeSchedules.filter((s) => s.status === 'Completed');
  const scheduleCompletionPct = rangeSchedules.length ? Math.round((completedSchedules.length / rangeSchedules.length) * 100) : 0;

  const activeProjects = projects.filter((p) => p.status !== 'Archived' && p.status !== 'Completed');
  const completedProjects = projects.filter((p) => p.status === 'Completed');

  // Habit consistency across selected window
  const datesInRange = [];
  let cursor = startStr;
  let guard = 0;
  while (cursor <= endStr && guard < 120) {
    datesInRange.push(cursor);
    cursor = addDays(cursor, 1);
    guard++;
  }

  let habitChecks = 0;
  const habitPossible = habits.length * datesInRange.length;
  for (const h of habits) {
    const set = new Set(h.completions || []);
    for (const d of datesInRange) {
      if (set.has(d)) habitChecks++;
    }
  }
  const habitConsistencyPct = habitPossible ? Math.round((habitChecks / habitPossible) * 100) : 0;

  // Weekly productivity (last 7 days) & Monthly trends
  const recentDays = datesInRange.slice(-14);
  const dailyLabels = recentDays.map((d) => d.slice(5));
  const dailyCompletedVals = recentDays.map((d) =>
    completedTasks.filter((t) => (t.completedAt || t.updatedAt || '').slice(0, 10) === d).length
  );

  // Weekly buckets (4 weeks)
  const weeklyLabels = [];
  const weeklyVals = [];
  for (let w = 3; w >= 0; w--) {
    const wEnd = addDays(today, -w * 7);
    const wStart = addDays(wEnd, -6);
    weeklyLabels.push(`${wStart.slice(5)}`);
    const taskDone = completedTasks.filter((t) => dateInRange((t.completedAt || t.updatedAt || '').slice(0, 10), wStart, wEnd)).length;
    const schDone = schedules.filter((s) => s.status === 'Completed' && dateInRange(s.date, wStart, wEnd)).length;
    weeklyVals.push(taskDone + schDone);
  }

  // Monthly trends (last 6 months)
  const monthLabels = [];
  const monthVals = [];
  const now = new Date();
  for (let m = 5; m >= 0; m--) {
    const dt = new Date(now.getFullYear(), now.getMonth() - m, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    monthLabels.push(dt.toLocaleDateString(undefined, { month: 'short' }));
    monthVals.push(completedTasks.filter((t) => (t.completedAt || t.updatedAt || '').slice(0, 7) === ym).length);
  }

  // Category distribution across tasks & schedules
  const catCounts = new Map();
  for (const t of todos) {
    catCounts.set(t.category || 'Other', (catCounts.get(t.category || 'Other') || 0) + 1);
  }
  for (const s of schedules) {
    catCounts.set(s.category || 'Other', (catCounts.get(s.category || 'Other') || 0) + 1);
  }
  const catSegments = [...catCounts.entries()].map(([label, value]) => ({ label, value }));

  const dailyChart = el('div', { className: 'chart-canvas-wrap' });
  renderBarChart(dailyChart, { labels: dailyLabels, values: dailyCompletedVals });

  const weeklyChart = el('div', { className: 'chart-canvas-wrap' });
  renderLineChart(weeklyChart, { labels: weeklyLabels, values: weeklyVals });

  const monthlyChart = el('div', { className: 'chart-canvas-wrap' });
  renderLineChart(monthlyChart, { labels: monthLabels, values: monthVals, color: 'var(--status-success)' });

  const donutWrap = el('div', { style: 'padding:10px 0;' });
  renderDonutChart(donutWrap, catSegments);

  const habitChartWrap = el('div', { className: 'chart-canvas-wrap' });
  renderBarChart(habitChartWrap, {
    labels: habits.map((h) => h.title.slice(0, 12)),
    values: habits.map((h) => {
      const set = new Set(h.completions || []);
      return datesInRange.filter((d) => set.has(d)).length;
    }),
    color: 'var(--status-warning)',
  });

  const projectProgressEl = projects.length === 0
    ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'No projects created yet.' })
    : el('div', { className: 'compact-list' },
        projects.slice(0, 8).map((p) => {
          const linked = todos.filter((t) => t.projectId === p.id);
          const pct = linked.length
            ? Math.round((linked.filter((t) => t.status === 'completed').length / linked.length) * 100)
            : (p.progress || 0);
          return el('div', { style: 'display:flex;flex-direction:column;gap:5px;' }, [
            el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);' }, [
              el('span', { style: 'font-weight:600;', textContent: p.title }),
              el('span', { textContent: `${pct}% (${p.status})` }),
            ]),
            el('div', { className: 'progress-track' }, [
              el('div', { className: 'progress-fill', style: `width:${pct}%;` }),
            ]),
          ]);
        })
      );

  const rangeTabs = el('div', { className: 'segmented' },
    [
      { id: '7', label: 'Last 7 days' },
      { id: '30', label: 'Last 30 days' },
      { id: '90', label: 'Last 90 days' },
      { id: 'custom', label: 'Custom' },
    ].map((r) =>
      el('button', {
        className: `segmented-btn ${state.range === r.id ? 'active' : ''}`,
        type: 'button',
        textContent: r.label,
        onClick: () => {
          state.range = r.id;
          rerender();
        },
      })
    )
  );

  const customRow = state.range === 'custom'
    ? el('div', { className: 'filter-bar' }, [
        el('label', { className: 'form-label', textContent: 'From:' }),
        el('input', {
          className: 'form-control',
          style: 'width:auto;',
          type: 'date',
          value: state.customStart,
          onChange: (e) => { state.customStart = e.target.value; rerender(); },
        }),
        el('label', { className: 'form-label', textContent: 'To:' }),
        el('input', {
          className: 'form-control',
          style: 'width:auto;',
          type: 'date',
          value: state.customEnd,
          onChange: (e) => { state.customEnd = e.target.value; rerender(); },
        }),
      ])
    : null;

  const metrics = [
    { label: 'Total Tasks', val: todos.length },
    { label: 'Completed Tasks', val: completedTasks.length },
    { label: 'Pending / Overdue', val: `${pendingTasks.length} / ${overdueTasks.length}` },
    { label: 'Schedule Completion', val: `${scheduleCompletionPct}%` },
    { label: 'Active / Completed Projects', val: `${activeProjects.length} / ${completedProjects.length}` },
    { label: 'Habit Consistency', val: `${habitConsistencyPct}%` },
  ];

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Productivity Analytics' }),
        el('p', { textContent: `Real metrics from ${startStr} to ${endStr}` }),
      ]),
      el('div', { className: 'module-actions' }, [rangeTabs]),
    ]),
    customRow,
    el('section', { className: 'kpi-grid' },
      metrics.map((m) =>
        el('div', { className: 'kpi-card', style: 'cursor:default;' }, [
          el('div', { className: 'kpi-top' }, [el('span', { textContent: m.label })]),
          el('div', { className: 'kpi-value', textContent: String(m.val) }),
        ])
      )
    ),
    el('div', { className: 'analytics-grid' }, [
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Daily Task Completion'])]),
        el('div', { className: 'card-body' }, dailyChart),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Weekly Productivity (Tasks + Schedules)'])]),
        el('div', { className: 'card-body' }, weeklyChart),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Monthly Task Trends'])]),
        el('div', { className: 'card-body' }, monthlyChart),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('folderKanban', 16), 'Category Distribution'])]),
        el('div', { className: 'card-body' }, donutWrap),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('folderKanban', 16), 'Project Progress'])]),
        el('div', { className: 'card-body' }, projectProgressEl),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('flame', 16), 'Habit Consistency (Completions in Range)'])]),
        el('div', { className: 'card-body' }, habits.length ? habitChartWrap : el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Create habits to visualize consistency.' })),
      ]),
    ])
  );
}
