/**
 * Study Companion Main Module (#/study)
 * - Accessible tabbed workspace: Dashboard | Subjects & Topics | Daily Targets & Goals | Study History | Settings
 */
import { studyService } from '../services/study-service.js';
import { studyTimerEngine } from '../services/study-timer-engine.js';
import { router } from '../router.js';
import { el } from '../utils/helpers.js';
import { createIcon } from '../ui/icons.js';
import { renderStudyDashboardView } from './study/study-dashboard.js';
import { openSubjectModal, renderSubjectsView } from './study/study-subjects.js';
import { renderGoalsView } from './study/study-goals.js';
import { renderStudyActivityView } from './study/study-activity.js';
import { openStudySessionModal, renderHistoryView } from './study/study-history.js';
import { renderStudyAnalyticsView } from './study/study-analytics.js';
import { renderStudySettingsView } from './study/study-settings.js';

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'layoutDashboard' },
  { id: 'subjects', label: 'Subjects & Topics', icon: 'bookOpen' },
  { id: 'goals', label: 'Targets & Goals', icon: 'target' },
  { id: 'activity', label: 'Activity', icon: 'cloud' },
  { id: 'history', label: 'Study History', icon: 'clock' },
  { id: 'analytics', label: 'Analytics', icon: 'barChart3' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

const viewState = {
  tab: 'dashboard',
};

const TAB_ALIASES = {
  focus: 'dashboard',
  learning: 'subjects',
  insights: 'analytics',
};

export function resolveStudyTab(rawTab) {
  if (!rawTab) return null;
  const normalized = TAB_ALIASES[rawTab] || rawTab;
  return TABS.some((t) => t.id === normalized) ? normalized : null;
}

export async function renderStudyModule(container, params = {}) {
  await studyTimerEngine.init();
  const resolvedTab = resolveStudyTab(params.tab);
  if (resolvedTab) {
    viewState.tab = resolvedTab;
  }

  const data = await studyService.getDashboardData();
  const rerender = () => renderStudyModule(container, { tab: viewState.tab });
  const switchTab = (tabId) => {
    const targetTab = resolveStudyTab(tabId) || 'dashboard';
    viewState.tab = targetTab;
    router.navigate('study', { tab: targetTab });
  };

  const header = el('div', { className: 'module-header' }, [
    el('div', { className: 'module-title-block' }, [
      el('h2', { textContent: 'Study Companion' }),
      el('p', { textContent: 'Manage subjects, syllabus topics, daily study targets, and session history.' }),
    ]),
    el('div', { className: 'module-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        onClick: () => openSubjectModal(null, { subjects: data.subjects, onSaved: rerender }),
      }, [createIcon('plus', 14), document.createTextNode(' Subject')]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: () => openStudySessionModal(null, { subjects: data.subjects, topics: data.topics, onSaved: rerender }),
      }, [createIcon('plus', 14), document.createTextNode(' Log Study')]),
    ]),
  ]);

  const tabButtons = TABS.map((t, idx) => {
    const active = viewState.tab === t.id;
    const btn = el('button', {
      type: 'button',
      role: 'tab',
      id: `study-tab-${t.id}`,
      className: `study-tab-btn${active ? ' active' : ''}`,
      'aria-selected': String(active),
      'aria-controls': 'study-tabpanel',
      tabIndex: active ? 0 : -1,
      onClick: () => switchTab(t.id),
      onKeydown: (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          const next = TABS[(idx + 1) % TABS.length];
          switchTab(next.id);
          requestAnimationFrame(() => document.getElementById(`study-tab-${next.id}`)?.focus());
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          const prev = TABS[(idx - 1 + TABS.length) % TABS.length];
          switchTab(prev.id);
          requestAnimationFrame(() => document.getElementById(`study-tab-${prev.id}`)?.focus());
        } else if (e.key === 'Home') {
          e.preventDefault();
          switchTab(TABS[0].id);
          requestAnimationFrame(() => document.getElementById(`study-tab-${TABS[0].id}`)?.focus());
        } else if (e.key === 'End') {
          e.preventDefault();
          const last = TABS[TABS.length - 1];
          switchTab(last.id);
          requestAnimationFrame(() => document.getElementById(`study-tab-${last.id}`)?.focus());
        }
      },
    }, [createIcon(t.icon, 15), el('span', { textContent: t.label })]);
    return btn;
  });

  const tablist = el('div', {
    className: 'study-tablist',
    role: 'tablist',
    'aria-label': 'Study Companion sections',
  }, tabButtons);

  const panel = el('div', {
    id: 'study-tabpanel',
    className: 'study-tabpanel',
    role: 'tabpanel',
    'aria-labelledby': `study-tab-${viewState.tab}`,
  });

  if (viewState.tab === 'dashboard') {
    renderStudyDashboardView(panel, data, { onNavigateTab: switchTab, rerender });
  } else if (viewState.tab === 'subjects') {
    renderSubjectsView(panel, data, rerender);
  } else if (viewState.tab === 'goals') {
    renderGoalsView(panel, data, rerender);
  } else if (viewState.tab === 'activity') {
    await renderStudyActivityView(panel, data, rerender);
  } else if (viewState.tab === 'history') {
    renderHistoryView(panel, data, rerender);
  } else if (viewState.tab === 'analytics') {
    await renderStudyAnalyticsView(panel);
  } else if (viewState.tab === 'settings') {
    renderStudySettingsView(panel, data, rerender);
  }

  container.replaceChildren(header, tablist, panel);
}
