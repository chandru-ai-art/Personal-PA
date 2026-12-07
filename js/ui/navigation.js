/**
 * Navigation Chrome Controller: Sidebar collapse, mobile drawer, topbar menus, badges.
 */
import { createIcon } from './icons.js';
import { themeManager } from './theme.js';

const SIDEBAR_COLLAPSE_KEY = 'ppa_sidebar_collapsed';

export function initNavigationChrome({ onQuickAdd, onOpenSearch, onSyncClick, onAccountClick, onThemeChange }) {
  const shell = document.getElementById('app-shell');
  const collapseBtn = document.getElementById('sidebar-collapse-btn');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mobileMoreBtn = document.getElementById('mobile-more-btn');
  const backdrop = document.getElementById('sidebar-backdrop');

  // Restore sidebar collapse state
  try {
    if (localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === 'true') {
      shell.classList.add('sidebar-collapsed');
      collapseBtn?.replaceChildren(createIcon('panelLeftOpen', 16));
    }
  } catch {
    // ignore
  }

  collapseBtn?.addEventListener('click', () => {
    const collapsed = shell.classList.toggle('sidebar-collapsed');
    collapseBtn.replaceChildren(createIcon(collapsed ? 'panelLeftOpen' : 'panelLeftClose', 16));
    try {
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(collapsed));
    } catch {
      // ignore
    }
  });

  const closeMobileSidebar = () => shell.classList.remove('mobile-sidebar-open');

  mobileMenuBtn?.addEventListener('click', () => {
    shell.classList.toggle('mobile-sidebar-open');
  });

  mobileMoreBtn?.addEventListener('click', () => {
    shell.classList.toggle('mobile-sidebar-open');
  });

  backdrop?.addEventListener('click', closeMobileSidebar);

  document.querySelectorAll('#sidebar-nav .nav-item, #mobile-bottom-nav .mobile-bottom-item[data-route]').forEach((link) => {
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

export function setActiveNavRoute(route, meta = {}) {
  document.querySelectorAll('#sidebar-nav .nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.route === route);
  });
  const primaryBottomRoutes = ['overview', 'timetable', 'tasks', 'time-tracker'];
  document.querySelectorAll('#mobile-bottom-nav .mobile-bottom-item[data-route]').forEach((item) => {
    item.classList.toggle('active', item.dataset.route === route);
  });
  const moreBtn = document.getElementById('mobile-more-btn');
  if (moreBtn) {
    moreBtn.classList.toggle('active', !primaryBottomRoutes.includes(route));
  }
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
