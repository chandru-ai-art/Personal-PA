/**
 * Study Companion — Analytics View
 * Visualizes daily/weekly/monthly study hours, subject/topic/website time,
 * focus sessions vs break duration, streaks, daily target completion, and planned vs actual.
 */
import { getStudyAnalyticsReport } from '../../services/study-analytics-service.js';
import { exportStudyWorkbook } from '../../services/excel-service.js';
import { formatDurationShort } from '../time-tracker.js';
import { el } from '../../utils/helpers.js';
import { createIcon } from '../../ui/icons.js';
import { emptyState } from '../../ui/components.js';
import { renderBarChart, renderDonutChart, renderLineChart } from '../../ui/charts.js';
import { showToast } from '../../ui/toast.js';

const analyticsState = {
  daysWindow: 30,
};

export async function renderStudyAnalyticsView(container) {
  const { subjects, topics, sessions, goals, activityLogs, report } = await getStudyAnalyticsReport(analyticsState.daysWindow);

  const rerender = () => renderStudyAnalyticsView(container);

  const rangeControls = el('div', { className: 'segmented' }, [7, 30, 90].map((days) =>
    el('button', {
      type: 'button',
      className: `segmented-btn${analyticsState.daysWindow === days ? ' active' : ''}`,
      textContent: `${days}d`,
      onClick: () => {
        analyticsState.daysWindow = days;
        rerender();
      },
    })
  ));

  const exportBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    onClick: async () => {
      try {
        await exportStudyWorkbook({ subjects, topics, sessions, goals, activityLogs });
        showToast({ title: 'Study Excel exported', message: 'Downloaded multi-sheet .xlsx report.', type: 'success' });
      } catch (err) {
        showToast({ title: 'Export failed', message: err.message, type: 'error' });
      }
    },
  }, [createIcon('download', 14), document.createTextNode(' Export .xlsx')]);

  const toolbar = el('div', { className: 'study-section-toolbar' }, [
    el('div', { className: 'study-section-heading' }, [
      el('h3', { textContent: 'Study Analytics & Insights' }),
      el('p', { textContent: `${report.startDate} to ${report.endDate} · All metrics computed locally from IndexedDB.` }),
    ]),
    el('div', { className: 'module-actions' }, [rangeControls, exportBtn]),
  ]);

  const kpiGrid = el('div', { className: 'study-kpi-grid' }, [
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Total Study Time' }),
      el('strong', { className: 'study-kpi-value', textContent: `${report.totalStudyHours}h` }),
      el('span', { className: 'study-kpi-sub', textContent: `${report.focusSessionsCount} sessions · avg ${report.averageSessionMinutes}m` }),
    ]),
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Break Duration' }),
      el('strong', { className: 'study-kpi-value', textContent: `${report.breakDurationHours}h` }),
      el('span', { className: 'study-kpi-sub', textContent: `${report.totalBreaksTaken} breaks (excluded from study)` }),
    ]),
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Target Completion' }),
      el('strong', { className: 'study-kpi-value', textContent: `${report.targetCompletionRatePct}%` }),
      el('span', { className: 'study-kpi-sub', textContent: `${report.daysTargetMet}/${report.daysWindow} days · ${report.currentStreak}d streak` }),
    ]),
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Planned vs Actual' }),
      el('strong', { className: 'study-kpi-value', textContent: `${report.actualHours}h / ${report.plannedHours}h` }),
      el('span', { className: 'study-kpi-sub', textContent: `${report.plannedVsActualPct}% attainment` }),
    ]),
  ]);

  // Charts
  const dailyWrap = el('div', { className: 'chart-canvas-wrap' });
  renderBarChart(dailyWrap, {
    labels: report.dailySeries.map((d) => d.label),
    values: report.dailySeries.map((d) => d.hours),
    color: 'var(--accent-primary)',
  });

  const weeklyWrap = el('div', { className: 'chart-canvas-wrap' });
  renderLineChart(weeklyWrap, {
    labels: report.weeklySeries.map((w) => w.label),
    values: report.weeklySeries.map((w) => w.hours),
    color: 'var(--aurora-sky, #38BDF8)',
  });

  const monthlyWrap = el('div', { className: 'chart-canvas-wrap' });
  renderBarChart(monthlyWrap, {
    labels: report.monthlySeries.map((m) => m.label),
    values: report.monthlySeries.map((m) => m.hours),
    color: 'var(--aurora-lavender, #A78BFA)',
  });

  const subjectDonut = el('div', { style: 'padding:8px 0;' });
  renderDonutChart(
    subjectDonut,
    report.bySubject.map((s) => ({
      label: `${s.title} (${s.hours}h)`,
      value: Math.max(1, s.minutes),
      color: s.color,
    }))
  );

  // Topic-wise breakdown
  const topicList = report.byTopic.length === 0
    ? emptyState({ iconName: 'graduationCap', title: 'No topic-linked sessions yet', message: 'Select a topic when starting a study session.' })
    : el('div', { className: 'study-compact-list' }, report.byTopic.slice(0, 8).map((t) =>
        el('div', { className: 'study-compact-row study-history-mini' }, [
          el('div', { className: 'study-topic-title-line' }, [
            el('span', { className: 'study-color-dot', style: `background:${t.color}` }),
            el('span', { className: 'record-title', textContent: t.title }),
            t.subjectTitle ? el('span', { className: 'badge badge-neutral', textContent: t.subjectTitle }) : null,
          ].filter(Boolean)),
          el('span', { className: 'study-muted-sub', textContent: formatDurationShort(t.seconds) }),
        ])
      ));

  // Website-wise breakdown
  const websiteList = report.byWebsite.length === 0
    ? emptyState({ iconName: 'cloud', title: 'No website activity synced yet', message: 'Permitted learning website durations from the Chrome extension appear here.' })
    : el('div', { className: 'study-compact-list' }, report.byWebsite.slice(0, 8).map((w) =>
        el('div', { className: 'study-compact-row study-history-mini' }, [
          el('div', { className: 'study-topic-title-line' }, [
            el('span', { className: 'badge badge-info', textContent: w.category }),
            el('span', { className: 'record-title', textContent: w.domain }),
          ]),
          el('span', { className: 'study-muted-sub', textContent: `${formatDurationShort(w.seconds)} (${w.visits}x)` }),
        ])
      ));

  const chartsGrid = el('div', { className: 'analytics-grid' }, [
    el('section', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h4', { className: 'card-title', textContent: 'Daily Study Hours (14d)' })]),
      el('div', { className: 'card-body' }, dailyWrap),
    ]),
    el('section', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h4', { className: 'card-title', textContent: 'Weekly Study Hours (8w)' })]),
      el('div', { className: 'card-body' }, weeklyWrap),
    ]),
    el('section', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h4', { className: 'card-title', textContent: 'Monthly Study Hours (6m)' })]),
      el('div', { className: 'card-body' }, monthlyWrap),
    ]),
    el('section', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h4', { className: 'card-title', textContent: 'Subject-Wise Distribution' })]),
      el('div', { className: 'card-body' }, subjectDonut),
    ]),
    el('section', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h4', { className: 'card-title', textContent: 'Topic-Wise Study Time' })]),
      el('div', { className: 'card-body' }, topicList),
    ]),
    el('section', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h4', { className: 'card-title', textContent: 'Website-Wise Learning Time' })]),
      el('div', { className: 'card-body' }, websiteList),
    ]),
  ]);

  container.replaceChildren(toolbar, kpiGrid, chartsGrid);
}
