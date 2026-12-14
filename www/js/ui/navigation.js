/**
 * Navigation Chrome Controller:
 * - Six-destination collapsible sidebar with single-expanded-group accordion
 * - 4-item mobile bottom navigation (Home, Plan, Study, Menu) + Menu launcher sheet
 * - Keyboard navigation, screen-reader attributes & active-route highlighting
 */
import { getDestinationForRoute, getMobileBottomDestForRoute } from '../utils/constants.js';
import { createIcon } from './icons.js';
import { themeManager } from './theme.js';

const SIDEBAR_COLLAPSE_KEY = 'ppa_sidebar_collapsed';
let expandedGroupId = null;
let lastClickedAliasGroup = null;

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

export function initNavigationChrome({ onQuickAdd, onOpenSearch, onSyncClick, onAccountClick, onThemeChange }) {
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
    mobileMoreBtn?.setAttribute('aria-expanded', 'false');
  };

  const openMobileDrawerMenu = () => {
    const isOpen = shell.classList.toggle('mobile-sidebar-open');
    mobileMoreBtn?.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      const activeItem = document.querySelector('#sidebar-nav .nav-item.active') || document.querySelector('#sidebar-nav .nav-item');
      requestAnimationFrame(() => activeItem?.focus());
    }
  };

  mobileMenuBtn?.addEventListener('click', openMobileDrawerMenu);

  mobileMoreBtn?.addEventListener('click', openMobileDrawerMenu);

  backdrop?.addEventListener('click', closeMobileSidebar);

  document.getElementById('mobile-fab')?.addEventListener('click', () => {
    const route = window.location.hash.replace(/^#\/?/, '').split('?')[0] || 'overview';
    const routeToEntity = {
      tasks: 'task',
      'my-day': 'task',
      schedules: 'schedule',
      events: 'event',
      projects: 'project',
      notes: 'note',
      habits: 'habit',
      'yearly-goals': 'goal',
    };
    if (onQuickAdd) onQuickAdd(routeToEntity[route] || 'task');
  });

  if (window.visualViewport) {
    const baseHeight = window.visualViewport.height;
    window.visualViewport.addEventListener('resize', () => {
      const isKeyboardOpen = window.visualViewport.height < baseHeight * 0.75;
      document.body.classList.toggle('keyboard-open', isKeyboardOpen);
    });
  }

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
    ['quick-add-menu', 'theme-menu', 'notifications-panel'].forEach((id) => {
      const m = document.getElementById(id);
      if (m) m.hidden = true;
    });
    ['quick-add-btn', 'theme-toggle-btn', 'notifications-btn'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  };

  setupDropdown('quick-add-btn', 'quick-add-menu');
  setupDropdown('theme-toggle-btn', 'theme-menu');
  setupDropdown('notifications-btn', 'notifications-panel');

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

  document.getElementById('topbar-account-btn')?.addEventListener('click', () => {
    if (onAccountClick) onAccountClick();
  });

  document.getElementById('sidebar-auth-btn')?.addEventListener('click', () => {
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
