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

  const closeMobileMore = () => {
    const moreRoot = document.getElementById('mobile-more-root');
    if (!moreRoot) return;
    moreRoot.replaceChildren();
    moreRoot.hidden = true;
  };

  const openMobileMore = () => {
    const moreRoot = document.getElementById('mobile-more-root');
    if (!moreRoot) {
      shell.classList.toggle('mobile-sidebar-open');
      return;
    }
    if (!moreRoot.hidden) {
      closeMobileMore();
      return;
    }

    const items = [
      { route: 'my-day', label: 'My Day', icon: 'star' },
      { route: 'schedules', label: 'Schedules', icon: 'clock' },
      { route: 'weekly-planner', label: 'Weekly', icon: 'table' },
      { route: 'monthly-planner', label: 'Monthly', icon: 'calendarRange' },
      { route: 'yearly-goals', label: 'Yearly Goals', icon: 'target' },
      { route: 'habits', label: 'Habits', icon: 'flame' },
      { route: 'time-tracker', label: 'Time Tracker', icon: 'timer' },
      { route: 'study', label: 'Study Companion', icon: 'graduationCap' },
      { route: 'events', label: 'Events', icon: 'calendarRange' },
      { route: 'projects', label: 'Projects', icon: 'folderKanban' },
      { route: 'notes', label: 'Notes', icon: 'fileText' },
      { route: 'analytics', label: 'Analytics', icon: 'barChart3' },
      { route: 'excel', label: 'Excel', icon: 'fileSpreadsheet' },
      { route: 'settings', label: 'Settings', icon: 'settings' },
    ];

    const dialog = document.createElement('div');
    dialog.className = 'modal-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'All modules');

    const handle = document.createElement('div');
    handle.className = 'sheet-drag-handle';
    handle.setAttribute('aria-hidden', 'true');

    const header = document.createElement('div');
    header.className = 'modal-header';
    const title = document.createElement('h2');
    title.className = 'modal-title';
    title.textContent = 'All Modules';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'icon-btn';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close menu');
    closeBtn.appendChild(createIcon('x', 16));
    closeBtn.addEventListener('click', closeMobileMore);
    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'modal-body';

    const utilities = document.createElement('div');
    utilities.className = 'mobile-more-utilities';

    const userName = document.getElementById('sidebar-user-name')?.textContent || 'Local Workspace';
    const userEmail = document.getElementById('sidebar-user-email')?.textContent || 'Tap to connect Google Sync';
    const acctBtn = document.createElement('button');
    acctBtn.type = 'button';
    acctBtn.className = 'mobile-more-account-btn';
    const acctLeft = document.createElement('div');
    acctLeft.style.cssText = 'display:flex;align-items:center;gap:10px;min-width:0;';
    acctLeft.appendChild(createIcon('user', 18));
    const acctText = document.createElement('div');
    acctText.style.cssText = 'min-width:0;';
    const acctTitle = document.createElement('div');
    acctTitle.style.cssText = 'font-size:13px;font-weight:700;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    acctTitle.textContent = userName;
    const acctSub = document.createElement('div');
    acctSub.style.cssText = 'font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    acctSub.textContent = userEmail;
    acctText.append(acctTitle, acctSub);
    acctLeft.appendChild(acctText);
    acctBtn.append(acctLeft, createIcon('chevronRight', 16));
    acctBtn.addEventListener('click', () => {
      closeMobileMore();
      if (onAccountClick) onAccountClick();
    });

    const themeRow = document.createElement('div');
    themeRow.className = 'mobile-more-theme-row';
    const themeLabel = document.createElement('span');
    themeLabel.style.cssText = 'font-size:13px;font-weight:600;color:var(--text-primary);';
    themeLabel.textContent = 'Appearance';
    const themePills = document.createElement('div');
    themePills.className = 'mobile-more-theme-pills';
    const themeOpts = [
      { id: 'light', label: 'Light' },
      { id: 'dark', label: 'Dark' },
      { id: 'system', label: 'Auto' },
    ];
    themeOpts.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mobile-more-theme-btn${themeManager.preference === opt.id ? ' active' : ''}`;
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        themeManager.applyTheme(opt.id);
        if (onThemeChange) onThemeChange(opt.id);
        themePills.querySelectorAll('.mobile-more-theme-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
      themePills.appendChild(btn);
    });
    themeRow.append(themeLabel, themePills);

    utilities.append(acctBtn, themeRow);

    const grid = document.createElement('div');
    grid.className = 'mobile-more-grid';

    const currentRoute = window.location.hash.replace(/^#\/?/, '').split('?')[0] || 'overview';
    items.forEach((item) => {
      const link = document.createElement('a');
      link.href = `#/${item.route}`;
      link.className = `mobile-more-tile${currentRoute === item.route ? ' active' : ''}`;
      link.appendChild(createIcon(item.icon, 20));
      const span = document.createElement('span');
      span.textContent = item.label;
      link.appendChild(span);
      link.addEventListener('click', closeMobileMore);
      grid.appendChild(link);
    });

    body.append(utilities, grid);
    dialog.append(handle, header, body);
    moreRoot.replaceChildren(dialog);
    moreRoot.hidden = false;

    moreRoot.onclick = (e) => {
      if (e.target === moreRoot) closeMobileMore();
    };
  };

  mobileMenuBtn?.addEventListener('click', () => {
    shell.classList.toggle('mobile-sidebar-open');
  });

  mobileMoreBtn?.addEventListener('click', openMobileMore);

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

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllMenus();
      closeMobileSidebar();
      closeMobileMore();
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

export function setActiveNavRoute(route, meta = {}) {
  document.querySelectorAll('#sidebar-nav .nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.route === route);
  });
  const primaryBottomRoutes = ['overview', 'tasks', 'daily-planner', 'calendar'];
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
