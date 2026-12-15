/**
 * Home Daily Overview Dashboard (#/overview) — Phase 6.6.1 Pilot Screen
 * Features personalized greeting, Profile Avatar, Productivity Overview (Tasks, Study, Habits, Goals),
 * Today's Focus HUD, Interactive Tasks (with Undo Toast) & Habits, Mini Calendar Overview,
 * NAMI Assistant access, and Progressive Disclosure for detailed Goals & Recent Activity.
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { googleAuth } from '../auth/google-auth.js';
import { studyService } from '../services/study-service.js';
import { getTimerMetrics, studyTimerEngine } from '../services/study-timer-engine.js';
import {
  computeGoalSummary,
  computeHabitSummary,
  computeTaskBreakdown,
  selectUpcomingEvents,
  selectUpcomingTasks,
  shouldShowStudyReminder,
} from '../services/home-summary.js';
import { el, priorityBadgeClass } from '../utils/helpers.js';
import {
  formatDateDisplay,
  formatRelativeTime,
  formatTimeDisplay,
  getGreeting,
  getWeekDates,
  todayDateStr,
} from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { emptyState } from '../ui/components.js';
import { showToast } from '../ui/toast.js';
import { getLocalProfile, openProfileEditorModal, renderAvatarNode } from '../ui/avatars.js';
import { createIllustrationImage, createIllustrationNode } from '../ui/illustrations.js';
import { createNamiAvatar, openNamiAssistant } from '../ui/nami.js';
import { router } from '../router.js';
import { openTodoModal, toggleTodoComplete } from './todos.js';
import { toggleHabitDate } from './habits.js';
import { openQuickNoteModal } from './notes.js';
import { formatDurationHms, formatDurationShort } from './time-tracker.js';

let disclosureExpanded = false;

export async function renderDashboardModule(container) {
  await studyTimerEngine.init();

  const [todos, events, schedules, habits, goals, activityLog, studyData, prefs, profile] = await Promise.all([
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.HABITS),
    storage.getAll(COLLECTIONS.GOALS),
    storage.getAll(COLLECTIONS.ACTIVITY_LOG),
    studyService.getDashboardData(),
    storage.getPreferences(),
    getLocalProfile(),
  ]);

  const activeTimer = await studyTimerEngine.getActiveTimer();
  const today = todayDateStr();
  const rerender = () => renderDashboardModule(container);

  const taskSummary = computeTaskBreakdown(todos, today);
  const habitSummary = computeHabitSummary(habits, today);
  const goalSummary = computeGoalSummary(goals);
  const upcomingTasks = selectUpcomingTasks(todos, today, 5);
  const upcomingEvents = selectUpcomingEvents(events, today, 3);
  const { dailyProgress, subjects, topics, streak, last7Days } = studyData;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const topicMap = new Map(topics.map((t) => [t.id, t]));

  const displayName = (profile.displayName || googleAuth.user?.name || '').trim();
  const firstName = displayName ? `, ${displayName.split(' ')[0]}` : '';
  const dateLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const subtitleParts = [
    `${taskSummary.open} open task${taskSummary.open === 1 ? '' : 's'}`,
    `${dailyProgress.completedMinutes}m studied today`,
    habitSummary.totalHabits > 0 ? `${habitSummary.completedToday}/${habitSummary.totalHabits} habits done` : null,
  ].filter(Boolean);

  // 1. Personalized Welcome Hero Header
  const avatarBtn = el('button', {
    type: 'button',
    className: 'home-avatar-btn',
    title: 'Edit Profile & Avatar',
    'aria-label': 'Edit Profile & Avatar',
    onClick: () => openProfileEditorModal({ authUser: googleAuth.user, onSaved: rerender }),
  }, renderAvatarNode({ profile, authUser: googleAuth.user, size: 52 }));

  const welcomeHeader = el('section', { className: 'home-hero card' }, [
    el('div', { className: 'home-hero-identity' }, [
      avatarBtn,
      el('div', { className: 'home-hero-copy' }, [
        el('div', { className: 'home-date-row' }, [
          createIcon('calendarDays', 13),
          el('span', { textContent: dateLabel }),
        ]),
        el('h2', { className: 'home-greeting', textContent: `${getGreeting()}${firstName}` }),
        el('p', { className: 'home-subtitle', textContent: subtitleParts.join(' · ') }),
      ]),
    ]),
    el('div', { className: 'home-quick-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: () => openTodoModal(null, { defaultDate: today, defaultMyDay: true, onSaved: rerender }),
      }, [createIcon('plus', 14), document.createTextNode('Add Task')]),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        onClick: () => router.navigate('study', { tab: 'focus' }),
      }, [createIcon('graduationCap', 14), document.createTextNode('Study')]),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        onClick: () => openQuickNoteModal({ onSaved: rerender }),
      }, [createIcon('fileText', 14), document.createTextNode('Note')]),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm home-nami-cta',
        onClick: () => openNamiAssistant(),
      }, [createNamiAvatar({ size: 22 }), document.createTextNode('Ask NAMI')]),
    ]),
  ]);

  // 2. Productivity Overview (4 Balanced Cards)
  const overviewCards = [
    {
      label: 'Tasks',
      icon: 'checkSquare',
      value: `${taskSummary.completed} / ${taskSummary.total}`,
      sub: `${taskSummary.todayOpen} open for today · ${taskSummary.overdue} overdue`,
      percent: taskSummary.percent,
      tone: 'indigo',
      route: 'tasks',
    },
    {
      label: 'Study Progress',
      icon: 'graduationCap',
      value: formatDurationShort(dailyProgress.completedSeconds),
      sub: `${dailyProgress.completedMinutes}m of ${dailyProgress.targetMinutes}m goal · ${streak || 0}d streak`,
      percent: dailyProgress.percent,
      tone: 'sky',
      route: 'study',
    },
    {
      label: 'Habit Progress',
      icon: 'flame',
      value: `${habitSummary.completedToday} / ${habitSummary.totalHabits}`,
      sub: habitSummary.totalHabits > 0
        ? `${habitSummary.completionPercent}% done today · best ${habitSummary.bestStreak}d`
        : 'Add daily habits to build consistency',
      percent: habitSummary.completionPercent,
      tone: 'emerald',
      route: 'habits',
    },
    {
      label: 'Goal Progress',
      icon: 'target',
      value: `${goalSummary.avgProgress}%`,
      sub: goalSummary.totalGoals > 0
        ? `${goalSummary.activeGoals} active · ${goalSummary.completedGoals} achieved`
        : 'Set yearly milestones to track progress',
      percent: goalSummary.avgProgress,
      tone: 'amber',
      route: 'yearly-goals',
    },
  ];

  const overviewGrid = el('section', { className: 'home-overview-grid', 'aria-label': 'Productivity overview' },
    overviewCards.map((item) =>
      el('button', {
        type: 'button',
        className: `card home-stat-card tone-${item.tone}`,
        onClick: () => router.navigate(item.route),
      }, [
        el('div', { className: 'home-stat-top' }, [
          el('span', { className: 'home-stat-label', textContent: item.label }),
          el('span', { className: 'home-stat-icon' }, createIcon(item.icon, 15)),
        ]),
        el('div', { className: 'home-stat-value', textContent: item.value }),
        el('div', { className: 'home-stat-sub', textContent: item.sub }),
        el('div', { className: 'progress-track' }, [
          el('div', { className: 'progress-fill', style: `width:${item.percent}%` }),
        ]),
      ])
    )
  );

  // 3. Today's Focus Banner (Active Timer HUD or Focus CTA)
  let focusBanner;
  if (activeTimer) {
    const subj = subjectMap.get(activeTimer.subjectId);
    const topic = topicMap.get(activeTimer.topicId);
    const modeLabel = activeTimer.mode === 'pomodoro'
      ? (activeTimer.phase === 'short_break' ? 'Pomodoro · Short Break' : activeTimer.phase === 'long_break' ? 'Pomodoro · Long Break' : `Pomodoro · Focus #${activeTimer.focusBlockIndex || 1}`)
      : activeTimer.mode === 'countdown'
        ? 'Countdown'
        : 'Stopwatch';

    const clockNode = el('div', { className: 'home-focus-clock', id: 'home-focus-clock' });
    const statusBadge = el('span', { className: `badge ${activeTimer.status === 'running' ? 'badge-info' : 'badge-warning'}` });

    const syncClock = (t) => {
      const m = getTimerMetrics(t, Date.now());
      const sec = t.mode === 'stopwatch' ? Math.floor(m.phaseElapsedMs / 1000) : Math.ceil(m.phaseRemainingMs / 1000);
      clockNode.textContent = formatDurationHms(sec);
      statusBadge.textContent = t.status === 'running' ? 'Running' : 'Paused';
      statusBadge.className = `badge ${t.status === 'running' ? 'badge-info' : 'badge-warning'}`;
    };
    syncClock(activeTimer);

    const toggleBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      onClick: async () => {
        if (studyTimerEngine.timer?.status === 'running') await studyTimerEngine.pause();
        else await studyTimerEngine.resume();
        rerender();
      },
    }, [
      createIcon(activeTimer.status === 'running' ? 'pause' : 'play', 14),
      document.createTextNode(activeTimer.status === 'running' ? 'Pause' : 'Resume'),
    ]);

    focusBanner = el('section', { className: 'card home-focus-card active' }, [
      el('div', { className: 'home-focus-meta' }, [
        el('div', { className: 'home-focus-badges' }, [
          el('span', { className: 'badge badge-accent', textContent: modeLabel }),
          statusBadge,
        ]),
        el('h3', { className: 'home-focus-title', textContent: subj?.title || activeTimer.title || 'Focus Session' }),
        el('p', {
          className: 'home-focus-sub',
          textContent: [activeTimer.title, topic?.title ? `Topic: ${topic.title}` : null].filter(Boolean).join(' · '),
        }),
      ]),
      el('div', { className: 'home-focus-right' }, [
        clockNode,
        el('div', { className: 'home-focus-actions' }, [
          toggleBtn,
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            textContent: 'Open Study',
            onClick: () => router.navigate('study', { tab: 'focus' }),
          }),
        ]),
      ]),
    ]);

    const onTimerChanged = (e) => {
      const detail = e?.detail || {};
      if (detail.completed || detail.stopped || detail.discarded || detail.phaseChanged) {
        rerender();
        return;
      }
      if (detail.timer) syncClock(detail.timer);
    };
    window.addEventListener('study-timer:changed', onTimerChanged);
    window.addEventListener('route:leaving', () => {
      window.removeEventListener('study-timer:changed', onTimerChanged);
    }, { once: true });
  } else {
    const targetCopy = shouldShowStudyReminder({ activeTimer, dailyProgress })
      ? `${dailyProgress.remainingMinutes} minutes remaining to reach today’s ${dailyProgress.targetMinutes}m study target.`
      : 'Daily study target reached. Start an extra review block whenever ready.';
    focusBanner = el('section', { className: 'card home-focus-card' }, [
      el('div', { className: 'home-focus-lead' }, [
        el('div', { className: 'home-focus-thumb' }, createIllustrationImage('studyFocus', 'Study focus')),
        el('div', { className: 'home-focus-meta' }, [
          el('span', { className: 'badge badge-accent', textContent: 'Today’s Focus' }),
          el('h3', { className: 'home-focus-title', textContent: 'Ready for a calm focus block?' }),
          el('p', { className: 'home-focus-sub', textContent: targetCopy }),
        ]),
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: () => router.navigate('study', { tab: 'focus' }),
      }, [createIcon('play', 14), document.createTextNode('Launch Focus Timer')]),
    ]);
  }

  // 4A. Left Column — Today's Activities (Tasks with Undo + Quick Habit Toggles)
  const taskListNode = upcomingTasks.length === 0
    ? emptyState({
        illustration: createIllustrationNode('empty-tasks', { width: 112, height: 82 }),
        title: 'All clear on tasks',
        description: 'Capture your top priority for today to keep momentum steady.',
        actionLabel: 'Add Task',
        onAction: () => openTodoModal(null, { defaultDate: today, defaultMyDay: true, onSaved: rerender }),
      })
    : el('div', { className: 'compact-list' }, upcomingTasks.map((t) =>
        el('div', { className: 'compact-row' }, [
          el('div', { className: 'compact-row-main' }, [
            el('input', {
              type: 'checkbox',
              className: 'ppa-checkbox',
              checked: t.status === 'completed',
              'aria-label': `Mark ${t.title} complete`,
              onChange: async () => {
                const updated = await toggleTodoComplete(t);
                showToast({
                  title: updated?.status === 'completed' ? 'Task completed' : 'Task reopened',
                  message: t.title,
                  type: 'success',
                  actionLabel: 'Undo',
                  onAction: async () => {
                    await toggleTodoComplete(updated || { ...t, status: 'completed' });
                    rerender();
                  },
                });
                rerender();
              },
            }),
            el('button', {
              type: 'button',
              className: `home-item-link${t.status === 'completed' ? ' done' : ''}`,
              textContent: t.title,
              onClick: () => openTodoModal(t, { onSaved: rerender }),
            }),
          ]),
          el('div', { className: 'home-row-meta' }, [
            t.dueDate
              ? el('span', { className: 'home-row-date', textContent: t.dueDate === today ? 'Today' : formatDateDisplay(t.dueDate, prefs.dateFormat) })
              : null,
            el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority || 'medium' }),
          ].filter(Boolean)),
        ])
      ));

  const habitCheckinStrip = el('div', { className: 'home-habits-strip' }, [
    el('div', { className: 'home-subhead' }, [
      el('span', { textContent: 'Today’s Habits' }),
      el('button', { type: 'button', className: 'btn-link', textContent: 'Manage', onClick: () => router.navigate('habits') }),
    ]),
    habits.length === 0
      ? el('p', { className: 'text-xs text-tertiary', textContent: 'No habits tracked yet.' })
      : el('div', { className: 'home-habit-pills' }, habits.slice(0, 4).map((h) => {
          const doneToday = Array.isArray(h.completions) && h.completions.includes(today);
          return el('button', {
            type: 'button',
            className: `home-habit-pill${doneToday ? ' done' : ''}`,
            'aria-pressed': String(doneToday),
            onClick: async () => {
              await toggleHabitDate(h, today);
              showToast({
                title: doneToday ? 'Habit unchecked' : 'Habit completed',
                message: h.title,
                type: doneToday ? 'info' : 'success',
                actionLabel: 'Undo',
                onAction: async () => {
                  const latest = await storage.getById(COLLECTIONS.HABITS, h.id);
                  if (latest) await toggleHabitDate(latest, today);
                  rerender();
                },
              });
              rerender();
            },
          }, [
            createIcon(doneToday ? 'checkCircle' : 'flame', 13),
            el('span', { textContent: h.title }),
          ]);
        })),
  ]);

  const activitiesCard = el('section', { className: 'card' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title' }, [createIcon('checkSquare', 16), 'Today’s Activities']),
      el('button', { className: 'btn-link', type: 'button', textContent: 'All Tasks →', onClick: () => router.navigate('tasks') }),
    ]),
    el('div', { className: 'card-body home-activities-body' }, [taskListNode, habitCheckinStrip]),
  ]);

  // 4B. Right Column — Calendar Overview (7-day strip + schedules & upcoming events)
  const weekDates = getWeekDates(today, prefs.weekStart || 'monday');
  const eventDates = new Set(events.filter((e) => e.status !== 'cancelled').map((e) => e.startDate));
  const scheduleDates = new Set(schedules.filter((s) => s.status !== 'completed').map((s) => s.date));

  const miniWeekStrip = el('div', { className: 'home-week-strip', role: 'list', 'aria-label': 'This week' },
    weekDates.map((d) => {
      const parsed = new Date(`${d}T00:00:00`);
      const dayShort = parsed.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2);
      const dayNum = parsed.getDate();
      const isToday = d === today;
      const hasDot = eventDates.has(d) || scheduleDates.has(d);
      return el('button', {
        type: 'button',
        className: `home-week-cell${isToday ? ' is-today' : ''}`,
        'aria-current': isToday ? 'date' : null,
        onClick: () => router.navigate('calendar'),
      }, [
        el('span', { className: 'home-week-name', textContent: dayShort }),
        el('span', { className: 'home-week-num', textContent: String(dayNum) }),
        el('span', { className: `home-week-dot${hasDot ? ' active' : ''}`, 'aria-hidden': 'true' }),
      ]);
    })
  );

  const todaySchedules = schedules
    .filter((s) => s.date === today && s.status !== 'completed')
    .map((s) => ({
      id: s.id,
      kind: 'Schedule',
      title: s.title,
      date: s.date,
      time: s.startTime || '',
    }));

  const combinedAgenda = [
    ...todaySchedules,
    ...upcomingEvents.map((ev) => ({
      id: ev.id,
      kind: 'Event',
      title: ev.title,
      date: ev.startDate,
      time: ev.startTime || '',
    })),
  ]
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''))
    .slice(0, 4);

  const calendarCard = el('section', { className: 'card' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title' }, [createIcon('calendarDays', 16), 'Calendar Overview']),
      el('button', { className: 'btn-link', type: 'button', textContent: 'Calendar →', onClick: () => router.navigate('calendar') }),
    ]),
    el('div', { className: 'card-body home-activities-body' }, [
      miniWeekStrip,
      combinedAgenda.length === 0
        ? emptyState({
            illustration: createIllustrationNode('empty-calendar', { width: 112, height: 82 }),
            title: 'Schedule looks open',
            description: 'Add events or time-blocks on your calendar to see them here.',
            actionLabel: 'Open Calendar',
            onAction: () => router.navigate('calendar'),
          })
        : el('div', { className: 'compact-list' }, combinedAgenda.map((item) =>
            el('div', { className: 'compact-row' }, [
              el('div', { className: 'compact-row-main' }, [
                el('span', { className: 'badge badge-neutral', textContent: item.kind }),
                el('span', { className: 'compact-row-title', textContent: item.title }),
              ]),
              el('div', { className: 'home-row-meta' }, [
                el('span', {
                  className: 'home-row-date',
                  textContent: item.date === today ? 'Today' : formatDateDisplay(item.date, prefs.dateFormat),
                }),
                item.time
                  ? el('span', { className: 'badge badge-info', textContent: formatTimeDisplay(item.time, prefs.timeFormat) })
                  : null,
              ].filter(Boolean)),
            ])
          )),
    ]),
  ]);

  const workspaceGrid = el('div', { className: 'home-two-col' }, [activitiesCard, calendarCard]);

  // 5. Progressive Disclosure Section (Goals Highlights, Weekly Study Bars, Recent Activity)
  const disclosureBody = el('div', { className: 'home-disclosure-body', hidden: !disclosureExpanded });
  const renderDisclosureContent = () => {
    const sortedGoals = [...goals]
      .sort((a, b) => Number(b.progress || 0) - Number(a.progress || 0))
      .slice(0, 3);
    const recentLogs = [...activityLog]
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
      .slice(0, 5);
    const maxMin = Math.max(30, ...(last7Days || []).map((d) => Number(d.minutes || 0)));

    disclosureBody.replaceChildren(
      el('div', { className: 'home-disclosure-grid' }, [
        el('section', { className: 'card' }, [
          el('div', { className: 'card-header' }, [
            el('h3', { className: 'card-title' }, [createIcon('target', 16), 'Goal Highlights']),
            el('button', { className: 'btn-link', type: 'button', textContent: 'All Goals →', onClick: () => router.navigate('yearly-goals') }),
          ]),
          el('div', { className: 'card-body' },
            sortedGoals.length === 0
              ? emptyState({
                  illustration: createIllustrationNode('goal-milestone', { width: 96, height: 74 }),
                  title: 'No goals added yet',
                  description: 'Create a yearly goal to monitor milestones here.',
                })
              : el('div', { className: 'compact-list' }, sortedGoals.map((g) => {
                  const pct = Math.min(100, Math.max(0, Number(g.progress || 0)));
                  return el('div', { className: 'home-goal-row' }, [
                    el('div', { className: 'home-subhead' }, [
                      el('span', { className: 'font-medium', textContent: g.title }),
                      el('span', { className: 'text-xs text-secondary', textContent: `${pct}%` }),
                    ]),
                    el('div', { className: 'progress-track' }, [
                      el('div', { className: 'progress-fill', style: `width:${pct}%` }),
                    ]),
                  ]);
                }))
          ),
        ]),

        el('section', { className: 'card' }, [
          el('div', { className: 'card-header' }, [
            el('h3', { className: 'card-title' }, [createIcon('activity', 16), '7-Day Study & Activity']),
            el('button', { className: 'btn-link', type: 'button', textContent: 'Insights →', onClick: () => router.navigate('analytics') }),
          ]),
          el('div', { className: 'card-body home-activities-body' }, [
            el('div', { className: 'home-momentum-head' }, [
              el('div', { className: 'home-momentum-bars' }, (last7Days || []).map((day) => {
                const hPct = Math.max(8, Math.round((Number(day.minutes || 0) / maxMin) * 100));
                return el('div', { className: 'home-mbar-col', title: `${day.date}: ${day.minutes}m` }, [
                  el('div', { className: 'home-mbar-track' }, [
                    el('div', { className: 'home-mbar-fill', style: `height:${hPct}%` }),
                  ]),
                  el('span', { className: 'home-mbar-lbl', textContent: (day.label || day.date.slice(8)).slice(0, 2) }),
                ]);
              })),
              el('div', { className: 'home-momentum-visual' }, [
                createIllustrationImage(streak >= 3 ? 'achievementTrophy' : 'productivityOverview', 'Productivity trend'),
              ]),
            ]),
            recentLogs.length === 0
              ? el('p', { className: 'text-xs text-tertiary', textContent: 'No recent workspace activity recorded yet.' })
              : el('div', { className: 'compact-list' }, recentLogs.map((log) =>
                  el('div', { className: 'compact-row' }, [
                    el('span', { className: 'text-xs', textContent: `${log.action || 'Updated'} · ${log.entityType || 'item'}` }),
                    el('span', { className: 'home-row-date', textContent: formatRelativeTime(log.timestamp) }),
                  ])
                )),
          ]),
        ]),
      ])
    );
  };

  if (disclosureExpanded) renderDisclosureContent();

  const disclosureToggle = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm home-disclosure-toggle',
    'aria-expanded': String(disclosureExpanded),
    onClick: () => {
      disclosureExpanded = !disclosureExpanded;
      disclosureToggle.setAttribute('aria-expanded', String(disclosureExpanded));
      disclosureToggle.replaceChildren(
        createIcon(disclosureExpanded ? 'chevronDown' : 'chevronRight', 15),
        document.createTextNode(disclosureExpanded ? 'Hide Detailed Insights & Activity' : 'More Insights & Recent Activity')
      );
      disclosureBody.hidden = !disclosureExpanded;
      if (disclosureExpanded && !disclosureBody.hasChildNodes()) {
        renderDisclosureContent();
      }
    },
  }, [
    createIcon(disclosureExpanded ? 'chevronDown' : 'chevronRight', 15),
    document.createTextNode(disclosureExpanded ? 'Hide Detailed Insights & Activity' : 'More Insights & Recent Activity'),
  ]);

  const disclosureSection = el('section', { className: 'home-disclosure' }, [
    el('div', { className: 'home-disclosure-bar' }, disclosureToggle),
    disclosureBody,
  ]);

  container.replaceChildren(welcomeHeader, overviewGrid, focusBanner, workspaceGrid, disclosureSection);
}
