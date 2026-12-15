/**
 * Productivity Analytics Module:
 * - Completed vs Pending tasks
 * - Time spent by category (from Time Tracker + Scheduled timetable hours)
 * - Daily & Weekly productivity
 * - Goal completion percentage
 * - Focus-time summaries, Habit consistency & Project progress
 * All charts & KPIs use 100% real IndexedDB records.
 */
import { COLLECTIONS, getCategoryColor } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el } from '../utils/helpers.js';
import { addDays, dateInRange, todayDateStr } from '../utils/dates.js';
import { expandScheduleOccurrences, getScheduleDurationMinutes } from '../utils/recurrence.js';
import { createIcon } from '../ui/icons.js';
import { renderBarChart, renderDonutChart, renderLineChart } from '../ui/charts.js';
import { formatDurationShort } from './time-tracker.js';
import { getStudyAnalyticsReport } from '../services/study-analytics-service.js';

const state = {
  range: '30', // 7 | 30 | 90 | custom
  customStart: addDays(todayDateStr(), -29),
  customEnd: todayDateStr(),
};

export async function renderAnalyticsModule(container) {
  const [todos, schedules, projects, habits, goals, timeLogs] = await Promise.all([
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.PROJECTS),
    storage.getAll(COLLECTIONS.HABITS),
    storage.getAll(COLLECTIONS.GOALS),
    storage.getAll(COLLECTIONS.TIME_LOGS),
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

  const rangeOccurrences = expandScheduleOccurrences(schedules, startStr, endStr);
  const completedOccurrences = rangeOccurrences.filter((o) => o.completedOnDate);
  const scheduleCompletionPct = rangeOccurrences.length
    ? Math.round((completedOccurrences.length / rangeOccurrences.length) * 100)
    : 0;

  // Focus time metrics from Time_Logs in range
  const rangeTimeLogs = timeLogs.filter((l) => dateInRange(l.date, startStr, endStr));
  const totalFocusSec = rangeTimeLogs.reduce((sum, l) => sum + Number(l.durationSeconds || 0), 0);
  const todayFocusSec = timeLogs
    .filter((l) => l.date === today)
    .reduce((sum, l) => sum + Number(l.durationSeconds || 0), 0);

  // Goal completion percentage
  const completedGoals = goals.filter((g) => g.status === 'Completed' || g.progress >= 100);
  const goalCompletionPct = goals.length
    ? Math.round(goals.reduce((s, g) => s + Number(g.progress || 0), 0) / goals.length)
    : 0;

  // Dates window (capped for clean chart rendering)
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

  // Daily productivity (last 14 days: completed tasks + completed schedules)
  const recentDays = datesInRange.slice(-14);
  const dailyLabels = recentDays.map((d) => d.slice(5));
  const dailyProdVals = recentDays.map((d) => {
    const tDone = completedTasks.filter((t) => (t.completedAt || t.updatedAt || '').slice(0, 10) === d).length;
    const sDone = rangeOccurrences.filter((o) => o.occurrenceDate === d && o.completedOnDate).length;
    return tDone + sDone;
  });

  // Weekly productivity (4 weeks)
  const weeklyLabels = [];
  const weeklyVals = [];
  for (let w = 3; w >= 0; w--) {
    const wEnd = addDays(today, -w * 7);
    const wStart = addDays(wEnd, -6);
    weeklyLabels.push(wStart.slice(5));
    const taskDone = completedTasks.filter((t) => dateInRange((t.completedAt || t.updatedAt || '').slice(0, 10), wStart, wEnd)).length;
    const schDone = expandScheduleOccurrences(schedules, wStart, wEnd).filter((o) => o.completedOnDate).length;
    weeklyVals.push(taskDone + schDone);
  }

  // Time spent by category (prefer tracked Time_Logs; if none in range, summarize scheduled minutes)
  const catMinsMap = new Map();
  let timeSourceNote = 'Tracked focus minutes by category';
  if (rangeTimeLogs.length > 0) {
    for (const l of rangeTimeLogs) {
      const cat = l.category || 'Other';
      catMinsMap.set(cat, (catMinsMap.get(cat) || 0) + Math.max(1, Math.round(Number(l.durationSeconds || 0) / 60)));
    }
  } else {
    timeSourceNote = 'Scheduled timetable minutes by category (no timer sessions logged in range yet)';
    for (const o of rangeOccurrences) {
      const cat = o.category || 'Other';
      catMinsMap.set(cat, (catMinsMap.get(cat) || 0) + getScheduleDurationMinutes(o));
    }
  }
  const timeCatSegments = [...catMinsMap.entries()].map(([cat, mins]) => ({
    label: `${cat} (${Math.round((mins / 60) * 10) / 10}h)`,
    value: mins,
    color: getCategoryColor(cat),
  }));

  // Completed vs Pending Tasks Donut
  const taskStatusSegments = [
    { label: 'Completed', value: completedTasks.length, color: 'var(--chart-emerald)' },
    { label: 'Pending (On Time)', value: Math.max(0, pendingTasks.length - overdueTasks.length), color: 'var(--chart-sky)' },
    { label: 'Overdue', value: overdueTasks.length, color: 'var(--chart-rose)' },
  ].filter((s) => s.value > 0);

  // Focus minutes per day (last 7 days)
  const last7 = datesInRange.slice(-7);
  const focusDailyWrap = el('div', { className: 'chart-canvas-wrap' });
  renderBarChart(focusDailyWrap, {
    labels: last7.map((d) => d.slice(5)),
    values: last7.map((d) =>
      Math.round(timeLogs.filter((l) => l.date === d).reduce((s, l) => s + Number(l.durationSeconds || 0), 0) / 60)
    ),
    color: 'var(--aurora-lavender)',
  });

  const dailyChart = el('div', { className: 'chart-canvas-wrap' });
  renderBarChart(dailyChart, { labels: dailyLabels, values: dailyProdVals, color: 'var(--aurora-indigo)' });

  const weeklyChart = el('div', { className: 'chart-canvas-wrap' });
  renderLineChart(weeklyChart, { labels: weeklyLabels, values: weeklyVals, color: 'var(--aurora-sky)' });

  const timeCatDonut = el('div', { style: 'padding:10px 0;' });
  renderDonutChart(timeCatDonut, timeCatSegments);

  const taskStatusDonut = el('div', { style: 'padding:10px 0;' });
  renderDonutChart(taskStatusDonut, taskStatusSegments);

  const goalProgressEl = goals.length === 0
    ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'No goals created yet. Add goals in Goals & Habits.' })
    : el('div', { className: 'compact-list' },
        goals.slice(0, 8).map((g) =>
          el('div', { style: 'display:flex;flex-direction:column;gap:5px;' }, [
            el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);' }, [
              el('span', { style: 'font-weight:600;', textContent: g.title }),
              el('span', { textContent: `${g.progress}% (${g.currentValue}/${g.targetValue} ${g.unit || '%'})` }),
            ]),
            el('div', { className: 'progress-track' }, [
              el('div', { className: 'progress-fill', style: `width:${g.progress}%;background:${g.status === 'Completed' ? 'var(--status-success)' : 'var(--accent-primary)'};` }),
            ]),
          ])
        )
      );

  const habitChartWrap = el('div', { className: 'chart-canvas-wrap' });
  renderBarChart(habitChartWrap, {
    labels: habits.map((h) => h.title.slice(0, 12)),
    values: habits.map((h) => {
      const set = new Set(h.completions || []);
      return datesInRange.filter((d) => set.has(d)).length;
    }),
    color: 'var(--aurora-amber)',
  });

  const projectProgressEl = projects.length === 0
    ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'No projects created yet.' })
    : el('div', { className: 'compact-list' },
        projects.slice(0, 6).map((p) => {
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
          className: 'form-control analytics-date-input',
          style: 'width:auto;',
          type: 'date',
          value: state.customStart,
          onChange: (e) => { state.customStart = e.target.value; rerender(); },
        }),
        el('label', { className: 'form-label', textContent: 'To:' }),
        el('input', {
          className: 'form-control analytics-date-input',
          style: 'width:auto;',
          type: 'date',
          value: state.customEnd,
          onChange: (e) => { state.customEnd = e.target.value; rerender(); },
        }),
      ])
    : null;

  const avgDailyFocus = datesInRange.length ? Math.round(totalFocusSec / datesInRange.length) : 0;

  const metrics = [
    { label: 'Completed vs Pending Tasks', val: `${completedTasks.length} / ${pendingTasks.length}`, sub: `${overdueTasks.length} overdue` },
    { label: 'Focus Time (Range)', val: formatDurationShort(totalFocusSec), sub: `Today: ${formatDurationShort(todayFocusSec)} • Avg ${formatDurationShort(avgDailyFocus)}/d` },
    { label: 'Schedule Completion', val: `${scheduleCompletionPct}%`, sub: `${completedOccurrences.length}/${rangeOccurrences.length} blocks` },
    { label: 'Goal Completion', val: `${goalCompletionPct}%`, sub: `${completedGoals.length}/${goals.length} achieved` },
    { label: 'Habit Consistency', val: `${habitConsistencyPct}%`, sub: `${habitChecks} completions` },
    { label: 'Active Projects', val: projects.filter((p) => p.status !== 'Archived' && p.status !== 'Completed').length, sub: `${projects.length} total projects` },
  ];

  const [{ report: studyReport }] = await Promise.all([getStudyAnalyticsReport(30)]);

  const studySummaryCard = el('div', { className: 'card', style: 'margin-top:var(--space-5);' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title' }, [createIcon('graduationCap', 16), 'Study Companion Insights (Last 30 Days)']),
      el('a', { className: 'btn btn-ghost btn-sm', href: '#/study?tab=analytics', textContent: 'Open Study Analytics' }),
    ]),
    el('div', { className: 'card-body' }, [
      el('div', { className: 'kpi-grid-3' }, [
        el('div', { className: 'kpi-card', style: 'cursor:default;' }, [
          el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Study Hours (30d)' })]),
          el('div', { className: 'kpi-value', textContent: `${studyReport.totalStudyHours}h` }),
          el('div', { className: 'kpi-sub', textContent: `${studyReport.focusSessionsCount} focus sessions` }),
        ]),
        el('div', { className: 'kpi-card', style: 'cursor:default;' }, [
          el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Study Streak' })]),
          el('div', { className: 'kpi-value', textContent: `${studyReport.currentStreak}d` }),
          el('div', { className: 'kpi-sub', textContent: `${studyReport.targetCompletionRatePct}% daily target rate` }),
        ]),
        el('div', { className: 'kpi-card', style: 'cursor:default;' }, [
          el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Planned vs Actual' })]),
          el('div', { className: 'kpi-value', textContent: `${studyReport.actualHours}h / ${studyReport.plannedHours}h` }),
          el('div', { className: 'kpi-sub', textContent: `${studyReport.plannedVsActualPct}% attainment` }),
        ]),
      ]),
    ]),
  ]);

  container.replaceChildren(
    ...[
      el('div', { className: 'module-header' }, [
        el('div', { className: 'module-title-block' }, [
          el('h2', { textContent: 'Productivity Analytics' }),
          el('p', { textContent: `Real workspace metrics from ${startStr} to ${endStr}` }),
        ]),
        el('div', { className: 'module-actions' }, [rangeTabs]),
      ]),
      customRow,
    el('section', { className: 'kpi-grid' },
      metrics.map((m) =>
        el('div', { className: 'kpi-card', style: 'cursor:default;' }, [
          el('div', { className: 'kpi-top' }, [el('span', { textContent: m.label })]),
          el('div', { className: 'kpi-value', textContent: String(m.val) }),
          el('div', { className: 'kpi-sub', textContent: m.sub }),
        ])
      )
    ),
    el('div', { className: 'analytics-grid' }, [
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('checkSquare', 16), 'Completed vs Pending Tasks'])]),
        el('div', { className: 'card-body' }, taskStatusDonut),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('clock', 16), 'Time Spent by Category']),
        ]),
        el('div', { className: 'card-body' }, [
          el('p', { style: 'font-size:11px;color:var(--text-muted);margin-bottom:8px;', textContent: timeSourceNote }),
          timeCatDonut,
        ]),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Daily Productivity (Tasks + Schedules)'])]),
        el('div', { className: 'card-body' }, dailyChart),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Weekly Productivity Trend'])]),
        el('div', { className: 'card-body' }, weeklyChart),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('timer', 16), 'Focus Minutes (Last 7 Days)'])]),
        el('div', { className: 'card-body' }, focusDailyWrap),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('target', 16), 'Goal Completion Progress'])]),
        el('div', { className: 'card-body' }, goalProgressEl),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('flame', 16), 'Habit Consistency'])]),
        el('div', { className: 'card-body' }, habits.length ? habitChartWrap : el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Create habits to visualize consistency.' })),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('folderKanban', 16), 'Project Progress'])]),
        el('div', { className: 'card-body' }, projectProgressEl),
      ]),
    ]),
    studySummaryCard,
    ].filter(Boolean)
  );
}
