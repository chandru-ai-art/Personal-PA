/**
 * Study Companion — Dashboard View
 */
import { el } from '../../utils/helpers.js';
import { formatDateDisplay } from '../../utils/dates.js';
import { formatDurationShort } from '../time-tracker.js';
import { createIcon } from '../../ui/icons.js';
import { emptyState } from '../../ui/components.js';
import { openSubjectModal } from './study-subjects.js';
import { openStudySessionModal } from './study-history.js';
import { renderStudyTimerWidget } from './study-timer.js';

export function renderStudyDashboardView(container, data, { onNavigateTab, rerender }) {
  const {
    subjects,
    topics,
    goals,
    dailyProgress,
    weeklyMinutes,
    weeklyPercent,
    settings,
    streak,
    last7Days,
    recentSessions,
    masteredTopicsCount,
  } = data;

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const timerHost = el('div', { className: 'study-timer-host' });
  renderStudyTimerWidget(timerHost, data, { onSessionSaved: rerender });

  // KPI Strip
  const kpiGrid = el('div', { className: 'study-kpi-grid' }, [
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Today\'s Study' }),
      el('strong', { className: 'study-kpi-value', textContent: `${dailyProgress.completedMinutes}m` }),
      el('span', { className: 'study-kpi-sub', textContent: `${dailyProgress.percent}% of ${dailyProgress.targetMinutes}m target` }),
    ]),
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Last 7 Days' }),
      el('strong', { className: 'study-kpi-value', textContent: formatDurationShort(weeklyMinutes * 60) }),
      el('span', { className: 'study-kpi-sub', textContent: `${weeklyPercent}% of ${Math.round(settings.weeklyTargetMinutes / 60)}h weekly goal` }),
    ]),
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Study Streak' }),
      el('strong', { className: 'study-kpi-value', textContent: `${streak}d` }),
      el('span', { className: 'study-kpi-sub', textContent: 'Consecutive active days' }),
    ]),
    el('div', { className: 'card study-kpi-card' }, [
      el('span', { className: 'study-kpi-label', textContent: 'Topics Mastered' }),
      el('strong', { className: 'study-kpi-value', textContent: `${masteredTopicsCount}/${topics.length}` }),
      el('span', { className: 'study-kpi-sub', textContent: `${subjects.length} active subjects` }),
    ]),
  ]);

  // Daily Target + 7-Day Attainment Card
  const targetCard = el('section', { className: 'card study-panel' }, [
    el('div', { className: 'study-panel-header' }, [
      el('div', {}, [
        el('h3', { textContent: 'Daily Target Progress' }),
        el('p', {
          className: 'study-muted-sub',
          textContent: dailyProgress.met
            ? 'Daily target achieved! Great consistency.'
            : `${dailyProgress.remainingMinutes} minutes remaining to hit today's target.`,
        }),
      ]),
      el('div', { className: 'module-actions' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          textContent: 'Adjust Target',
          onClick: () => onNavigateTab('goals'),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          onClick: () => openStudySessionModal(null, { subjects, topics, onSaved: rerender }),
        }, [createIcon('plus', 14), document.createTextNode(' Log Session')]),
      ]),
    ]),
    el('div', { className: 'study-progress-track study-progress-lg' }, [
      el('div', { className: 'study-progress-fill', style: `width:${dailyProgress.percent}%` }),
    ]),
    el('div', { className: 'study-week-strip' }, last7Days.map((day) =>
      el('div', { className: `study-day-pill${day.met ? ' met' : ''}` }, [
        el('span', { className: 'study-day-label', textContent: day.date.slice(5) }),
        el('div', { className: 'study-day-bar-wrap' }, [
          el('div', { className: 'study-day-bar-fill', style: `height:${Math.max(6, day.percent)}%` }),
        ]),
        el('span', { className: 'study-day-mins', textContent: `${day.completedMinutes}m` }),
      ])
    )),
  ]);

  // Two-column lower grid: Subjects Overview + Recent Sessions & Goals
  const subjectsCard = el('section', { className: 'card study-panel' }, [
    el('div', { className: 'study-panel-header' }, [
      el('h3', { textContent: 'Subjects' }),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        textContent: 'Manage All',
        onClick: () => onNavigateTab('subjects'),
      }),
    ]),
    subjects.length === 0
      ? emptyState({
          icon: 'bookOpen',
          title: 'No subjects added',
          description: 'Add your courses or exam topics to track progress.',
          actionLabel: 'Add Subject',
          onAction: () => openSubjectModal(null, { subjects, onSaved: rerender }),
        })
      : el('div', { className: 'study-compact-list' }, subjects.slice(0, 5).map((s) => {
          const subTopics = topics.filter((t) => t.subjectId === s.id);
          const mastered = subTopics.filter((t) => t.masteryLevel === 'Mastered').length;
          const pct = subTopics.length ? Math.round((mastered / subTopics.length) * 100) : 0;
          return el('div', { className: 'study-compact-item' }, [
            el('div', { className: 'study-compact-row' }, [
              el('span', { className: 'study-topic-title-line' }, [
                el('span', { className: 'study-color-dot', style: `background:${s.color || 'var(--accent-primary)'}` }),
                el('strong', { textContent: s.title }),
              ]),
              el('span', { className: 'study-muted-sub', textContent: `${mastered}/${subTopics.length} mastered` }),
            ]),
            el('div', { className: 'study-progress-track' }, [
              el('div', { className: 'study-progress-fill', style: `width:${pct}%;background:${s.color || 'var(--accent-primary)'}` }),
            ]),
          ]);
        })),
  ]);

  const historyCard = el('section', { className: 'card study-panel' }, [
    el('div', { className: 'study-panel-header' }, [
      el('h3', { textContent: 'Recent Study History' }),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        textContent: 'View All',
        onClick: () => onNavigateTab('history'),
      }),
    ]),
    recentSessions.length === 0
      ? emptyState({
          icon: 'clock',
          title: 'No study sessions yet',
          description: 'Log a study session to start building your streak.',
          actionLabel: 'Log Session',
          onAction: () => openStudySessionModal(null, { subjects, topics, onSaved: rerender }),
        })
      : el('div', { className: 'study-compact-list' }, recentSessions.slice(0, 5).map((sess) => {
          const subj = subjectMap.get(sess.subjectId);
          return el('div', { className: 'study-compact-row study-history-mini' }, [
            el('div', { className: 'study-topic-title-line' }, [
              subj ? el('span', { className: 'study-color-dot', style: `background:${subj.color || 'var(--accent-primary)'}` }) : null,
              el('span', { className: 'record-title', textContent: sess.title }),
            ].filter(Boolean)),
            el('span', {
              className: 'study-muted-sub',
              textContent: `${formatDateDisplay(sess.date)} · ${formatDurationShort(sess.durationSeconds)}`,
            }),
          ]);
        })),
  ]);

  const goalsPreview = el('section', { className: 'card study-panel' }, [
    el('div', { className: 'study-panel-header' }, [
      el('h3', { textContent: 'Active Study Goals' }),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        textContent: 'Manage Goals',
        onClick: () => onNavigateTab('goals'),
      }),
    ]),
    goals.length === 0
      ? emptyState({
          icon: 'target',
          title: 'No study goals yet',
          description: 'Create daily or weekly goals for your subjects.',
          actionLabel: 'Add Goal',
          onAction: () => onNavigateTab('goals'),
        })
      : el('div', { className: 'study-compact-list' }, goals.slice(0, 4).map((g) =>
          el('div', { className: 'study-compact-item' }, [
            el('div', { className: 'study-compact-row' }, [
              el('strong', { textContent: g.title }),
              el('span', { className: 'study-muted-sub', textContent: `${g.computedMinutes}/${g.targetMinutes}m (${g.progressPercent}%)` }),
            ]),
            el('div', { className: 'study-progress-track' }, [
              el('div', { className: 'study-progress-fill', style: `width:${g.progressPercent}%` }),
            ]),
          ])
        )),
  ]);

  const lowerGrid = el('div', { className: 'study-dashboard-grid' }, [subjectsCard, historyCard, goalsPreview]);
  container.replaceChildren(timerHost, kpiGrid, targetCard, lowerGrid);
}
