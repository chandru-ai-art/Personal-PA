/**
 * Navigation Chrome Controller:
 * - Six-destination collapsible sidebar with single-expanded-group accordion
 * - 4-item mobile bottom navigation (Home, Plan, Study, More) + organized More sheet
 * - Context-aware Quick Add launcher sheet supporting all 8 creation workflows
 * - Keyboard navigation, screen-reader attributes & active-route highlighting
 */
import { getDestinationForRoute, getMobileBottomDestForRoute } from '../utils/constants.js';
import { el } from '../utils/helpers.js';
import { createIcon } from './icons.js';
import { themeManager } from './theme.js';
import { openModal, closeDialog } from './dialogs.js';

const SIDEBAR_COLLAPSE_KEY = 'ppa_sidebar_collapsed';
let expandedGroupId = null;
let lastClickedAliasGroup = null;
let moreCleanup = null;
let moreLastFocused = null;

export const QUICK_ADD_ACTIONS = [
  { id: 'task', label: 'Task', desc: 'Add a task or priority to-do', icon: 'checkSquare' },
  { id: 'schedule', label: 'Schedule', desc: 'Block focused time on your schedule', icon: 'clock' },
  { id: 'study-session', label: 'Study Session', desc: 'Start timer or log a study session', icon: 'graduationCap' },
  { id: 'habit', label: 'Habit', desc: 'Track a recurring daily habit', icon: 'flame' },
  { id: 'event', label: 'Event', desc: 'Schedule a calendar event', icon: 'calendarRange' },
  { id: 'note', label: 'Note', desc: 'Capture a quick note', icon: 'fileText' },
  { id: 'goal', label: 'Goal', desc: 'Set a measurable milestone', icon: 'target' },
  { id: 'project', label: 'Project', desc: 'Organize deliverables in a project', icon: 'folderKanban' },
];

const ROUTE_DEFAULT_QUICK_ADD = {
  overview: 'task',
  tasks: 'task',
  'my-day': 'task',
  schedules: 'schedule',
  timetable: 'schedule',
  'daily-planner': 'schedule',
  'weekly-planner': 'schedule',
  'monthly-planner': 'schedule',
  study: 'study-session',
  habits: 'habit',
  calendar: 'event',
  events: 'event',
  notes: 'note',
  'yearly-goals': 'goal',
  projects: 'project',
};

const MOBILE_MORE_SECTIONS = [
  {
    label: 'Life & Habits',
    items: [
      { route: 'habits', href: '#/habits', label: 'Habits', icon: 'flame' },
      { route: 'yearly-goals', href: '#/yearly-goals', label: 'Goals', icon: 'target' },
      { route: 'time-tracker', href: '#/time-tracker', label: 'Time Tracker', icon: 'timer' },
    ],
  },
  {
    label: 'Planning Views',
    items: [
      { route: 'my-day', href: '#/my-day', label: 'My Day', icon: 'sun' },
      { route: 'calendar', href: '#/calendar', label: 'Calendar', icon: 'calendarRange' },
      { route: 'timetable', href: '#/timetable', label: 'Timetable', icon: 'calendar' },
      { route: 'schedules', href: '#/schedules', label: 'Schedules', icon: 'clock' },
      { route: 'projects', href: '#/projects', label: 'Projects', icon: 'folderKanban' },
      { route: 'events', href: '#/events', label: 'Events', icon: 'calendar' },
      { route: 'notes', href: '#/notes', label: 'Notes', icon: 'fileText' },
    ],
  },
  {
    label: 'Insights & System',
    items: [
      { route: 'analytics', href: '#/analytics', label: 'Analytics', icon: 'barChart3' },
      { route: 'study', studyTab: 'insights', href: '#/study?tab=insights', label: 'Study Stats', icon: 'graduationCap' },
      { route: 'excel', href: '#/excel', label: 'Excel Reports', icon: 'fileSpreadsheet' },
      { route: 'settings', href: '#/settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

function parseCurrentRouteState() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [routePart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart || '');
  return {
    route: routePart || 'overview',
    tab: params.get('tab') || '',
  };
}

export function closeMobileMoreSheet({ restoreFocus = true } = {}) {
  const root = document.getElementById('mobile-more-root');
  const btn = document.getElementById('mobile-more-btn');
  if (moreCleanup) {
    moreCleanup();
    moreCleanup = null;
  }
  if (root) {
    root.replaceChildren();
    root.classList.remove('variant-sheet');
    root.hidden = true;
  }
  document.body.classList.remove('modal-open');
  document.body.style.overflow = '';
  const shell = document.getElementById('app-shell');
  if (shell) shell.inert = false;
  if (btn) btn.setAttribute('aria-expanded', 'false');
  if (restoreFocus && moreLastFocused && typeof moreLastFocused.focus === 'function' && document.contains(moreLastFocused)) {
    moreLastFocused.focus();
  }
  moreLastFocused = null;
}

export function openQuickAddSheet({ route, onSelect } = {}) {
  const currentRoute = route || parseCurrentRouteState().route;
  const recommendedId = ROUTE_DEFAULT_QUICK_ADD[currentRoute] || 'task';
  const primary = QUICK_ADD_ACTIONS.find((a) => a.id === recommendedId) || QUICK_ADD_ACTIONS[0];
  const secondary = QUICK_ADD_ACTIONS.filter((a) => a.id !== primary.id);

  const pick = (id) => {
    closeDialog();
    if (onSelect) onSelect(id);
  };

  const featuredBtn = el('button', {
    type: 'button',
    className: 'quick-add-featured-btn',
    'data-quick-add-choice': primary.id,
    onClick: () => pick(primary.id),
  }, [
    el('span', { className: 'quick-add-featured-icon' }, createIcon(primary.icon, 20)),
    el('span', { className: 'quick-add-featured-text' }, [
      el('span', { className: 'quick-add-featured-head' }, [
        el('strong', { textContent: primary.label }),
        el('span', { className: 'badge badge-accent', textContent: 'Suggested' }),
      ]),
      el('span', { className: 'text-xs text-secondary', textContent: primary.desc }),
    ]),
    createIcon('arrowRight', 16),
  ]);

  const grid = el('div', { className: 'quick-add-grid' }, secondary.map((act) =>
    el('button', {
      type: 'button',
      className: 'quick-add-tile',
      'data-quick-add-choice': act.id,
      onClick: () => pick(act.id),
    }, [
      el('span', { className: 'quick-add-tile-icon' }, createIcon(act.icon, 18)),
      el('span', { className: 'quick-add-tile-label', textContent: act.label }),
    ])
  ));

  const body = el('div', { className: 'quick-add-sheet' }, [
    featuredBtn,
    el('div', { className: 'mobile-more-section-label', textContent: 'All quick actions' }),
    grid,
  ]);

  openModal({
    title: 'Quick Add',
    variant: 'sheet',
    content: body,
  });
}

function isSidebarRailOnly() {
  const shell = document.getElementById('app-shell');
  if (!shell) return false;
  if (shell.classList.contains('mobile-sidebar-open')) return false;
  const w = window.innerWidth;
  if (w >= 1024) return shell.classList.contains('sidebar-collapsed');
  if (w >= 768) return true;
  return false;
}

export function setExpandedNavGroup(groupId) {
  expandedGroupId = groupId || null;
  document.querySelectorAll('#sidebar-nav .nav-accordion').forEach((groupEl) => {
    const id = groupEl.dataset.navGroup;
    const isOpen = Boolean(groupId && id === groupId);
    const trigger = groupEl.querySelector('.nav-accordion-trigger');
    const sublist = groupEl.querySelector('.nav-sublist');
    groupEl.classList.toggle('is-open', isOpen);
    if (trigger) trigger.setAttribute('aria-expanded', String(isOpen));
    if (sublist) sublist.hidden = !isOpen;
  });
}

export function initNavigationChrome({ onQuickAdd, onOpenSearch, onSyncClick, onAccountClick, onEditProfile, onNamiClick, onThemeChange }) {
  const shell = document.getElementById('app-shell');
  const collapseBtn = document.getElementById('sidebar-collapse-btn');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mobileMoreBtn = document.getElementById('mobile-more-btn');
  const backdrop = document.getElementById('sidebar-backdrop');
  const sidebarNav = document.getElementById('sidebar-nav');

  // Restore sidebar collapse state
  try {
    const isCollapsed = localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === 'true';
    if (isCollapsed) {
      shell.classList.add('sidebar-collapsed');
      collapseBtn?.replaceChildren(createIcon('panelLeftOpen', 16));
      collapseBtn?.setAttribute('aria-expanded', 'false');
    } else {
      collapseBtn?.setAttribute('aria-expanded', 'true');
    }
  } catch {
    // ignore
  }

  collapseBtn?.addEventListener('click', () => {
    if (window.innerWidth < 768) {
      shell.classList.remove('mobile-sidebar-open');
      return;
    }
    const collapsed = shell.classList.toggle('sidebar-collapsed');
    collapseBtn.replaceChildren(createIcon(collapsed ? 'panelLeftOpen' : 'panelLeftClose', 16));
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    try {
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(collapsed));
    } catch {
      // ignore
    }
  });

  // Accordion triggers (one expanded navigation group at a time)
  document.querySelectorAll('#sidebar-nav .nav-accordion-trigger').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const groupId = trigger.dataset.groupToggle;
      if (isSidebarRailOnly()) {
        const defaultRoute = trigger.dataset.defaultRoute || 'overview';
        window.location.hash = `#/${defaultRoute}`;
        return;
      }
      setExpandedNavGroup(expandedGroupId === groupId ? null : groupId);
    });
  });

  // Track explicit click on Insights -> Study Analytics alias
  document.querySelectorAll('#sidebar-nav .nav-subitem').forEach((link) => {
    link.addEventListener('click', () => {
      lastClickedAliasGroup = link.dataset.insightsAlias === 'true' ? 'insights' : null;
    });
  });

  // Keyboard navigation across visible sidebar items
  sidebarNav?.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const focusables = [...sidebarNav.querySelectorAll('a.nav-item, button.nav-accordion-trigger')]
      .filter((node) => {
        const sublist = node.closest('.nav-sublist');
        return !sublist || !sublist.hidden;
      });
    const idx = focusables.indexOf(document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === 'ArrowDown') nextIdx = (idx + 1) % focusables.length;
    else if (e.key === 'ArrowUp') nextIdx = (idx - 1 + focusables.length) % focusables.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = focusables.length - 1;
    focusables[nextIdx]?.focus();
  });

  const closeMobileSidebar = () => {
    shell.classList.remove('mobile-sidebar-open');
    if (window.innerWidth >= 768) {
      mobileMoreBtn?.setAttribute('aria-expanded', 'false');
    }
  };

  const openMobileMoreSheet = () => {
    const root = document.getElementById('mobile-more-root');
    if (!root) return;
    if (!root.hidden) {
      closeMobileMoreSheet();
      return;
    }

    moreLastFocused = document.activeElement;
    closeDialog();
    const { route: activeRoute, tab: activeTab } = parseCurrentRouteState();

    const dragHandle = el('div', { className: 'sheet-drag-handle', 'aria-hidden': 'true' });
    const closeBtn = el('button', {
      type: 'button',
      className: 'icon-btn',
      'aria-label': 'Close More menu',
      onClick: () => closeMobileMoreSheet(),
    }, createIcon('x', 16));

    const userNameText = document.getElementById('sidebar-user-name')?.textContent || 'Local Workspace';
    const userSubText = document.getElementById('sidebar-user-email')?.textContent || 'Profile & Cloud Sync';

    const accountBtn = el('button', {
      type: 'button',
      className: 'mobile-more-account-btn',
      onClick: () => {
        closeMobileMoreSheet({ restoreFocus: false });
        if (onEditProfile) onEditProfile();
      },
    }, [
      el('span', { className: 'flex items-center gap-2', style: 'min-width:0;' }, [
        el('span', { className: 'quick-add-tile-icon' }, createIcon('user', 16)),
        el('span', { style: 'min-width:0;' }, [
          el('div', { className: 'font-semibold text-sm', textContent: userNameText }),
          el('div', { className: 'text-xs text-tertiary', textContent: userSubText }),
        ]),
      ]),
      createIcon('arrowRight', 16),
    ]);

    const renderThemePills = () => {
      const wrap = el('div', { className: 'mobile-more-theme-pills', role: 'group', 'aria-label': 'Theme preference' });
      const opts = [
        { id: 'light', label: 'Light', icon: 'sun' },
        { id: 'dark', label: 'Dark', icon: 'moon' },
        { id: 'system', label: 'Auto', icon: 'monitor' },
      ];
      opts.forEach((opt) => {
        const b = el('button', {
          type: 'button',
          className: `mobile-more-theme-btn ${themeManager.preference === opt.id ? 'active' : ''}`,
          onClick: () => {
            themeManager.applyTheme(opt.id);
            if (onThemeChange) onThemeChange(opt.id);
            wrap.querySelectorAll('.mobile-more-theme-btn').forEach((node, i) => {
              node.classList.toggle('active', opts[i].id === themeManager.preference);
            });
          },
        }, [createIcon(opt.icon, 13), opt.label]);
        wrap.appendChild(b);
      });
      return wrap;
    };

    const sectionNodes = MOBILE_MORE_SECTIONS.map((section) =>
      el('div', { className: 'mobile-more-section' }, [
        el('div', { className: 'mobile-more-section-label', textContent: section.label }),
        el('div', { className: 'mobile-more-grid' }, section.items.map((item) => {
          const isCurrent = item.studyTab
            ? activeRoute === 'study' && (activeTab === item.studyTab || activeTab === 'analytics')
            : activeRoute === item.route;
          return el('a', {
            href: item.href,
            className: `mobile-more-tile ${isCurrent ? 'active' : ''}`,
            'data-more-route': item.route,
            onClick: () => closeMobileMoreSheet({ restoreFocus: false }),
          }, [
            createIcon(item.icon, 18),
            el('span', { textContent: item.label }),
          ]);
        })),
      ])
    );

    const dialog = el('div', {
      className: 'modal-dialog modal-sheet mobile-more-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'More navigation and quick tools',
      tabIndex: -1,
    }, [
      dragHandle,
      el('div', { className: 'modal-header' }, [
        el('h2', { className: 'modal-title', textContent: 'More' }),
        closeBtn,
      ]),
      el('div', { className: 'modal-body' }, [
        el('div', { className: 'mobile-more-utilities' }, [
          accountBtn,
          el('div', { className: 'mobile-more-theme-row' }, [
            el('span', { className: 'text-xs font-semibold text-secondary', textContent: 'Appearance' }),
            renderThemePills(),
          ]),
        ]),
        ...sectionNodes,
      ]),
    ]);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMobileMoreSheet();
      }
    };
    const onBackdropClick = (e) => {
      if (e.target === root) closeMobileMoreSheet();
    };

    let touchStartY = 0;
    let touchDeltaY = 0;
    const onTouchStart = (e) => {
      if (e.touches.length === 1) {
        touchStartY = e.touches[0].clientY;
        touchDeltaY = 0;
      }
    };
    const onTouchMove = (e) => {
      if (!touchStartY) return;
      const dy = e.touches[0].clientY - touchStartY;
      if (dy > 0) {
        touchDeltaY = dy;
        dialog.style.transform = `translateY(${Math.min(dy, 180)}px)`;
      }
    };
    const onTouchEnd = () => {
      if (!touchStartY) return;
      touchStartY = 0;
      dialog.style.transform = '';
      if (touchDeltaY > 90) closeMobileMoreSheet();
      touchDeltaY = 0;
    };

    document.addEventListener('keydown', onKeyDown);
    root.addEventListener('click', onBackdropClick);
    dragHandle.addEventListener('touchstart', onTouchStart, { passive: true });
    dragHandle.addEventListener('touchmove', onTouchMove, { passive: true });
    dragHandle.addEventListener('touchend', onTouchEnd);

    moreCleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('click', onBackdropClick);
      dragHandle.removeEventListener('touchstart', onTouchStart);
      dragHandle.removeEventListener('touchmove', onTouchMove);
      dragHandle.removeEventListener('touchend', onTouchEnd);
    };

    shell.inert = true;
    document.body.classList.add('modal-open');
    document.body.style.overflow = 'hidden';
    root.classList.add('variant-sheet');
    root.replaceChildren(dialog);
    root.hidden = false;
    mobileMoreBtn?.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => closeBtn.focus());
  };

  const openMobileDrawerMenu = () => {
    if (window.innerWidth < 768) {
      openMobileMoreSheet();
      return;
    }
    const isOpen = shell.classList.toggle('mobile-sidebar-open');
    if (isOpen) {
      const activeItem = document.querySelector('#sidebar-nav .nav-item.active') || document.querySelector('#sidebar-nav .nav-item');
      requestAnimationFrame(() => activeItem?.focus());
    }
  };

  mobileMenuBtn?.addEventListener('click', openMobileDrawerMenu);

  mobileMoreBtn?.addEventListener('click', openMobileMoreSheet);

  backdrop?.addEventListener('click', closeMobileSidebar);

  window.addEventListener('hashchange', () => {
    closeMobileSidebar();
    closeMobileMoreSheet({ restoreFocus: false });
  });

  document.getElementById('mobile-fab')?.addEventListener('click', () => {
    const { route } = parseCurrentRouteState();
    openQuickAddSheet({ route, onSelect: onQuickAdd });
  });

  if (window.visualViewport) {
    let maxHeight = window.visualViewport.height;
    const syncViewportState = () => {
      const vvHeight = window.visualViewport.height;
      maxHeight = Math.max(maxHeight, vvHeight, window.innerHeight);
      document.documentElement.style.setProperty('--visual-viewport-height', `${Math.round(vvHeight)}px`);
      const isKeyboardOpen = vvHeight < maxHeight * 0.74;
      document.body.classList.toggle('keyboard-open', isKeyboardOpen);
    };
    window.visualViewport.addEventListener('resize', syncViewportState);
    window.addEventListener('orientationchange', () => {
      maxHeight = window.innerHeight;
      setTimeout(syncViewportState, 180);
    });
  }

  // Native Material 3 scroll-aware top app bar elevation
  const syncTopbarScroll = () => {
    const topbar = document.querySelector('.topbar');
    if (topbar) topbar.classList.toggle('is-scrolled', window.scrollY > 6);
  };
  window.addEventListener('scroll', syncTopbarScroll, { passive: true });
  syncTopbarScroll();

  document.querySelectorAll('#sidebar-nav a.nav-item, #mobile-bottom-nav .mobile-bottom-item[data-route]').forEach((link) => {
    link.addEventListener('click', closeMobileSidebar);
  });

  // Dropdown helper
  const setupDropdown = (btnId, menuId) => {
    const btn = document.getElementById(btnId);
    const menu = document.getElementById(menuId);
    if (!btn || !menu) return;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = menu.hidden;
      closeAllMenus();
      menu.hidden = !willOpen;
      btn.setAttribute('aria-expanded', String(willOpen));
    });
  };

  const closeAllMenus = () => {
    ['quick-add-menu', 'theme-menu', 'notifications-panel', 'profile-dropdown-menu'].forEach((id) => {
      const m = document.getElementById(id);
      if (m) m.hidden = true;
    });
    ['quick-add-btn', 'theme-toggle-btn', 'notifications-btn', 'topbar-account-btn'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  };

  setupDropdown('quick-add-btn', 'quick-add-menu');
  setupDropdown('theme-toggle-btn', 'theme-menu');
  setupDropdown('notifications-btn', 'notifications-panel');
  setupDropdown('topbar-account-btn', 'profile-dropdown-menu');

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.dropdown-wrap')) {
      closeAllMenus();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllMenus();
      closeMobileSidebar();
    }
  });

  document.querySelectorAll('[data-quick-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeAllMenus();
      if (onQuickAdd) onQuickAdd(btn.dataset.quickAdd);
    });
  });

  document.querySelectorAll('[data-theme-option]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = btn.dataset.themeOption;
      themeManager.applyTheme(nextTheme);
      if (onThemeChange) onThemeChange(nextTheme);
      closeAllMenus();
    });
  });

  document.getElementById('global-search-trigger')?.addEventListener('click', () => {
    if (onOpenSearch) onOpenSearch();
  });

  document.getElementById('mobile-search-btn')?.addEventListener('click', () => {
    if (onOpenSearch) onOpenSearch();
  });

  document.getElementById('sync-status-btn')?.addEventListener('click', () => {
    if (onSyncClick) onSyncClick();
  });

  document.getElementById('nami-trigger-btn')?.addEventListener('click', () => {
    closeAllMenus();
    if (onNamiClick) onNamiClick();
  });

  document.getElementById('profile-edit-btn')?.addEventListener('click', () => {
    closeAllMenus();
    if (onEditProfile) onEditProfile();
  });

  document.getElementById('profile-settings-btn')?.addEventListener('click', () => {
    closeAllMenus();
    if (onAccountClick) onAccountClick();
  });

  document.getElementById('profile-sync-btn')?.addEventListener('click', () => {
    closeAllMenus();
    if (onSyncClick) onSyncClick();
  });

  document.getElementById('sidebar-auth-btn')?.addEventListener('click', () => {
    closeMobileSidebar();
    if (onAccountClick) onAccountClick();
  });
}

export function setActiveNavRoute(route, meta = {}, params = {}) {
  let activeDest = getDestinationForRoute(route);
  if (route === 'study' && (params.tab === 'analytics' || params.tab === 'insights') && lastClickedAliasGroup === 'insights') {
    activeDest = 'insights';
  }
  const activeStudyTab = params.tab || 'focus';

  // Highlight leaf items & clear old aria-current
  document.querySelectorAll('#sidebar-nav a.nav-item').forEach((item) => {
    const matchRoutes = item.dataset.matchRoutes ? item.dataset.matchRoutes.split(',') : [item.dataset.route];
    let isMatch = matchRoutes.includes(route);
    if (isMatch && route === 'study' && item.dataset.studyTab) {
      const tabs = item.dataset.studyTab.split(',');
      const isInsightsAlias = item.dataset.insightsAlias === 'true';
      isMatch = tabs.includes(activeStudyTab) && (activeDest === 'insights' ? isInsightsAlias : !isInsightsAlias);
    }
    item.classList.toggle('active', isMatch);
    if (isMatch) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });

  // Highlight parent destination trigger & enforce single expanded group
  document.querySelectorAll('#sidebar-nav .nav-accordion-trigger').forEach((trigger) => {
    const isGroupActive = trigger.dataset.groupToggle === activeDest;
    trigger.classList.toggle('group-active', isGroupActive);
  });

  if (['plan', 'study', 'life', 'insights'].includes(activeDest)) {
    setExpandedNavGroup(activeDest);
  } else {
    setExpandedNavGroup(null);
  }

  // 4-item mobile bottom navigation (Home, Plan, Study, Menu)
  const mobileDest = getMobileBottomDestForRoute(route);
  document.querySelectorAll('#mobile-bottom-nav .mobile-bottom-item').forEach((item) => {
    const isActive = item.dataset.mobileDest === mobileDest;
    item.classList.toggle('active', isActive);
    if (isActive && item.tagName === 'A') item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });

  const titleEl = document.getElementById('topbar-title');
  const subEl = document.getElementById('topbar-subtitle');
  if (titleEl && meta.title) titleEl.textContent = meta.title;
  if (subEl) subEl.textContent = meta.subtitle || '';
}

export function updateSidebarBadges({ myDayCount = 0, pendingTasksCount = 0 } = {}) {
  const myDayBadge = document.getElementById('badge-my-day');
  const tasksBadge = document.getElementById('badge-tasks');
  if (myDayBadge) {
    myDayBadge.textContent = String(myDayCount);
    myDayBadge.hidden = myDayCount <= 0;
  }
  if (tasksBadge) {
    tasksBadge.textContent = String(pendingTasksCount);
    tasksBadge.hidden = pendingTasksCount <= 0;
  }
}
