/**
 * NAMI AI Assistant Avatar & Local Contextual Briefing Controller.
 * Visual states: idle, listening, thinking, speaking, offline.
 */
import { COLLECTIONS } from '../utils/constants.js';
import { el } from '../utils/helpers.js';
import { todayDateStr } from '../utils/dates.js';
import { storage } from '../database/storage-service.js';
import { studyService } from '../services/study-service.js';
import { computeTaskBreakdown, computeHabitSummary, computeGoalSummary, selectUpcomingEvents } from '../services/home-summary.js';
import { openModal, closeDialog } from './dialogs.js';
import { createIcon } from './icons.js';
import { router } from '../router.js';

export const NAMI_STATES = ['idle', 'listening', 'thinking', 'speaking', 'offline'];
export const NAMI_AVATAR_SRC = './assets/nami/nami-avatar.svg';

const STATE_LABELS = {
  idle: 'Ready to assist',
  listening: 'Listening for your request',
  thinking: 'Reviewing your workspace',
  speaking: 'Sharing today’s briefing',
  offline: 'Offline local mode',
};

let currentNamiState = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'idle';
let networkBound = false;

export function getNamiState() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'offline';
  }
  return currentNamiState;
}

export function setNamiState(nextState) {
  const safeState = NAMI_STATES.includes(nextState) ? nextState : 'idle';
  currentNamiState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : safeState;
  if (typeof document !== 'undefined') {
    document.querySelectorAll('[data-nami-shell]').forEach((shell) => {
      shell.setAttribute('data-nami-state', currentNamiState);
      shell.setAttribute('title', `NAMI: ${STATE_LABELS[currentNamiState]}`);
    });
    const statusText = document.getElementById('nami-modal-status-label');
    if (statusText) {
      statusText.textContent = STATE_LABELS[currentNamiState];
    }
    document.querySelectorAll('[data-nami-state-pill]').forEach((btn) => {
      const isCurrent = btn.getAttribute('data-nami-state-pill') === currentNamiState;
      btn.classList.toggle('btn-primary', isCurrent);
      btn.classList.toggle('btn-secondary', !isCurrent);
      btn.setAttribute('aria-pressed', String(isCurrent));
    });
  }
  return currentNamiState;
}

export function initNamiNetworkListeners() {
  if (networkBound || typeof window === 'undefined') return;
  networkBound = true;
  window.addEventListener('online', () => setNamiState('idle'));
  window.addEventListener('offline', () => setNamiState('offline'));
}

export function createNamiAvatar({ size = 34, state = getNamiState() } = {}) {
  const img = el('img', {
    src: NAMI_AVATAR_SRC,
    alt: 'NAMI Assistant',
    width: size - 4,
    height: size - 4,
    loading: 'lazy',
    decoding: 'async',
  });
  return el('span', {
    className: 'nami-avatar-shell',
    'data-nami-shell': 'true',
    'data-nami-state': state,
    style: `width:${size}px;height:${size}px`,
    title: `NAMI: ${STATE_LABELS[state] || STATE_LABELS.idle}`,
  }, [
    img,
    el('span', { className: 'nami-status-dot', 'aria-hidden': 'true' }),
  ]);
}

export function buildNamiDigest({
  query = '',
  todos = [],
  habits = [],
  goals = [],
  schedules = [],
  events = [],
  studyData = null,
  today = todayDateStr(),
} = {}) {
  const q = String(query || '').trim().toLowerCase();
  const taskStats = computeTaskBreakdown(todos, today);
  const habitStats = computeHabitSummary(habits, today);
  const goalStats = computeGoalSummary(goals);
  const studyMinutes = Number(studyData?.dailyProgress?.completedMinutes ?? studyData?.dailyProgress?.todayMinutes ?? 0);
  const studyTarget = Number(studyData?.dailyProgress?.targetMinutes || 60);
  const todaySchedules = schedules.filter((s) => s.date === today && s.status !== 'completed');
  const upcomingEvent = selectUpcomingEvents(events, today, 1)[0];

  if (q.includes('study')) {
    return {
      headline: 'Study Focus Check',
      summary: `You have logged ${studyMinutes} of ${studyTarget} study minutes today across ${studyData?.subjects?.length || 0} subjects (current streak: ${studyData?.streak || 0}d).`,
      bullets: [
        studyMinutes < studyTarget
          ? `${Math.max(0, studyTarget - studyMinutes)} minutes remaining to hit today's study goal.`
          : 'Daily study target reached. Consider reviewing mastered topics.',
        `Topics mastered so far: ${studyData?.masteredTopicsCount || 0}.`,
      ],
      recommendedRoute: 'study',
      recommendedLabel: 'Open Study Companion',
    };
  }

  if (q.includes('habit') || q.includes('goal')) {
    return {
      headline: 'Habits & Goals Momentum',
      summary: `${habitStats.completedToday} of ${habitStats.totalHabits} habits checked off today (${habitStats.completionPercent}%). ${goalStats.avgProgress}% average progress across ${goalStats.activeGoals} active goals.`,
      bullets: [
        habitStats.bestStreak > 0
          ? `Best active habit streak: ${habitStats.bestStreak} days.`
          : 'Check off one habit today to kick off a streak.',
        goalStats.completedGoals > 0
          ? `${goalStats.completedGoals} goal(s) already completed.`
          : 'Review milestones on your highest-priority yearly goal.',
      ],
      recommendedRoute: 'habits',
      recommendedLabel: 'Review Habits',
    };
  }

  const nextSchedule = todaySchedules.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''))[0];
  return {
    headline: 'Today’s Workspace Briefing',
    summary: `You have ${taskStats.open} open tasks (${taskStats.overdue} overdue, ${taskStats.dueToday} due today), ${studyMinutes}m studied today, and ${habitStats.completedToday}/${habitStats.totalHabits} habits done.`,
    bullets: [
      nextSchedule
        ? `Next scheduled block: ${nextSchedule.title} (${nextSchedule.startTime || 'today'}).`
        : 'No pending time-blocks left on today’s schedule.',
      upcomingEvent
        ? `Next calendar event: ${upcomingEvent.title} on ${upcomingEvent.startDate || upcomingEvent.date}.`
        : 'Calendar is clear for upcoming events.',
    ],
    recommendedRoute: taskStats.overdue > 0 ? 'tasks' : 'my-day',
    recommendedLabel: taskStats.overdue > 0 ? 'Triage Overdue Tasks' : 'Open My Day',
  };
}

export async function openNamiAssistant({ initialQuery = '' } = {}) {
  initNamiNetworkListeners();
  setNamiState('thinking');

  const [todos, habits, goals, schedules, events, studyData] = await Promise.all([
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.HABITS),
    storage.getAll(COLLECTIONS.GOALS),
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.EVENTS),
    studyService.getDashboardData(),
  ]);

  const replyHeading = el('div', { className: 'font-semibold', style: 'margin-bottom:6px' });
  const replyText = el('p', { className: 'text-sm text-secondary', style: 'margin-bottom:8px' });
  const replyBullets = el('ul', { className: 'text-xs text-secondary', style: 'padding-left:18px;display:grid;gap:4px' });
  const routeActionBtn = el('button', { type: 'button', className: 'btn btn-sm btn-secondary', style: 'margin-top:10px' });

  const renderReply = (queryText = '') => {
    const digest = buildNamiDigest({ query: queryText, todos, habits, goals, schedules, events, studyData });
    replyHeading.textContent = digest.headline;
    replyText.textContent = digest.summary;
    replyBullets.replaceChildren(...digest.bullets.map((line) => el('li', { textContent: line })));
    routeActionBtn.replaceChildren(createIcon('arrowRight', 14), digest.recommendedLabel);
    routeActionBtn.onclick = () => {
      closeDialog();
      setNamiState('idle');
      router.navigate(digest.recommendedRoute);
    };
    setNamiState(navigator.onLine === false ? 'offline' : 'speaking');
  };

  const promptInput = el('input', {
    className: 'input',
    type: 'text',
    placeholder: 'Ask NAMI about tasks, study, habits, or schedule...',
    value: initialQuery,
  });

  const askForm = el('form', {
    className: 'flex items-center gap-2 nami-ask-form',
    novalidate: true,
    onSubmit: (e) => {
      e.preventDefault();
      setNamiState('thinking');
      setTimeout(() => renderReply(promptInput.value), 120);
    },
  }, [
    promptInput,
    el('button', { className: 'btn btn-primary btn-sm', type: 'submit' }, [createIcon('sparkles', 14), 'Ask']),
  ]);

  const statePills = el('div', { className: 'nami-state-pills' }, NAMI_STATES.map((st) =>
    el('button', {
      type: 'button',
      className: 'btn btn-xs btn-secondary',
      'data-nami-state-pill': st,
      'aria-pressed': 'false',
      onClick: () => {
        if (st === 'offline' && navigator.onLine) {
          currentNamiState = 'offline';
          document.querySelectorAll('[data-nami-shell]').forEach((s) => s.setAttribute('data-nami-state', 'offline'));
          const lbl = document.getElementById('nami-modal-status-label');
          if (lbl) lbl.textContent = STATE_LABELS.offline;
          document.querySelectorAll('[data-nami-state-pill]').forEach((b) => {
            const cur = b.getAttribute('data-nami-state-pill') === 'offline';
            b.classList.toggle('btn-primary', cur);
            b.classList.toggle('btn-secondary', !cur);
            b.setAttribute('aria-pressed', String(cur));
          });
          return;
        }
        setNamiState(st);
      },
      textContent: st.charAt(0).toUpperCase() + st.slice(1),
    })
  ));

  const quickChips = el('div', { className: 'nami-prompt-chips' }, [
    { label: 'Today’s Briefing', query: '' },
    { label: 'Study Plan Check', query: 'study' },
    { label: 'Habit & Goal Pulse', query: 'habit' },
  ].map((item) =>
    el('button', {
      type: 'button',
      className: 'btn btn-xs btn-ghost',
      onClick: () => {
        promptInput.value = item.query || item.label;
        renderReply(item.query);
      },
      textContent: item.label,
    })
  ));

  const body = el('div', { className: 'nami-modal-layout' }, [
    el('div', { className: 'nami-header-card' }, [
      createNamiAvatar({ size: 56, state: getNamiState() }),
      el('div', { style: 'flex:1;min-width:0' }, [
        el('div', { className: 'font-semibold', textContent: 'NAMI Personal Companion' }),
        el('div', { id: 'nami-modal-status-label', className: 'text-xs text-secondary', textContent: STATE_LABELS[getNamiState()] }),
        el('div', { style: 'margin-top:8px' }, statePills),
      ]),
    ]),
    quickChips,
    el('div', { className: 'nami-reply-box' }, [replyHeading, replyText, replyBullets, routeActionBtn]),
    askForm,
  ]);

  openModal({
    title: 'NAMI Assistant',
    size: 'md',
    content: body,
    onClose: () => {
      if (navigator.onLine !== false) setNamiState('idle');
    },
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-secondary', textContent: 'Close', onClick: () => closeDialog() }),
    ],
  });

  renderReply(initialQuery);
}
