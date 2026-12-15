/**
 * Personal PA Application Bootstrapper
 * - Loads UI & IndexedDB immediately (never blocks on cloud API calls)
 * - Lazy-loads productivity modules on demand for fast initial startup
 * - Registers Service Worker & PWA install prompt handler
 */
import { isGoogleClientConfigured } from './config.js';
import { COLLECTIONS } from './utils/constants.js';
import { todayDateStr } from './utils/dates.js';
import { runMigrations } from './database/migration.js';
import { storage } from './database/storage-service.js';
import { googleAuth } from './auth/google-auth.js';
import { syncManager } from './cloud/sync-manager.js';
import { hydrateIcons } from './ui/icons.js';
import { themeManager } from './ui/theme.js';
import { clearSystemBanner, renderSystemBanner } from './ui/components.js';
import { initNavigationChrome, updateSidebarBadges, closeMobileMoreSheet } from './ui/navigation.js';
import { closeDialog } from './ui/dialogs.js';
import { showToast } from './ui/toast.js';
import { router } from './router.js';
import { isNativePlatform, initNativeShell } from './platform/native-bridge.js';
import { initGlobalSearchShortcut, openGlobalSearch, closeGlobalSearch } from './modules/search.js';
import { notificationService } from './modules/notifications.js';
import { studyTimerEngine } from './services/study-timer-engine.js';
import { extensionBridge } from './services/extension-bridge.js';
import { syncProfileChrome, openProfileEditorModal } from './ui/avatars.js';
import { createNamiAvatar, initNamiNetworkListeners, openNamiAssistant } from './ui/nami.js';

async function refreshGlobalBadges() {
  const todos = await storage.getAll(COLLECTIONS.TODOS);
  const today = todayDateStr();
  const pending = todos.filter((t) => t.status !== 'completed');
  const myDayCount = pending.filter((t) => t.myDay || t.dueDate === today).length;
  updateSidebarBadges({ myDayCount, pendingTasksCount: pending.length });
}

function updateSystemBanners() {
  if (!navigator.onLine) {
    renderSystemBanner({
      id: 'banner-offline',
      variant: 'warning',
      text: 'You are currently offline. Changes are saved to IndexedDB and queued for Google Sheets synchronization when connectivity returns.',
    });
  } else {
    clearSystemBanner('banner-offline');
  }

  if (googleAuth.permissionRequired && navigator.onLine) {
    clearSystemBanner('banner-reconnect');
    renderSystemBanner({
      id: 'banner-permission',
      variant: 'danger',
      text: `Google Drive permission (drive.file) is missing for ${googleAuth.user?.email || 'your account'}. Reauthorize and allow Drive access to resume synchronization.`,
      actionLabel: 'Grant Drive Access',
      onAction: async () => {
        try {
          await googleAuth.reconnect({ forceConsent: true });
          await syncManager.initialCloudSync();
          updateSystemBanners();
        } catch (err) {
          showToast({ title: 'Authorization failed', message: err.message, type: 'error', duration: 6000 });
        }
      },
    });
  } else if (googleAuth.reconnectRequired && navigator.onLine) {
    clearSystemBanner('banner-permission');
    renderSystemBanner({
      id: 'banner-reconnect',
      variant: 'warning',
      text: `Google session for ${googleAuth.user?.email || 'your account'} needs reauthorization to resume Google Sheets & Drive sync.`,
      actionLabel: 'Reauthorize Google',
      onAction: async () => {
        try {
          await googleAuth.reconnect();
          await syncManager.initialCloudSync();
          updateSystemBanners();
        } catch (err) {
          showToast({ title: 'Reauthorization failed', message: err.message, type: 'error', duration: 6000 });
        }
      },
    });
  } else {
    clearSystemBanner('banner-permission');
    clearSystemBanner('banner-reconnect');
  }

  if (!isGoogleClientConfigured() && !localStorage.getItem('ppa_hide_setup_banner')) {
    renderSystemBanner({
      id: 'banner-setup',
      variant: 'info',
      text: 'Offline-first mode active. Configure your Google OAuth Client ID in Settings to sync with Google Sheets and back up to Google Drive.',
      actionLabel: 'Configure',
      onAction: () => router.navigate('settings', { tab: 'account' }),
      dismissible: true,
      onDismiss: () => {
        try {
          localStorage.setItem('ppa_hide_setup_banner', '1');
        } catch {
          // ignore
        }
      },
    });
  } else {
    clearSystemBanner('banner-setup');
  }
}

async function handleQuickAdd(kind) {
  const onSaved = () => router.render();
  if (kind === 'task') {
    const { openTodoModal } = await import('./modules/todos.js');
    openTodoModal(null, { onSaved });
  } else if (kind === 'schedule') {
    const { openScheduleModal } = await import('./modules/schedules.js');
    openScheduleModal(null, { onSaved });
  } else if (kind === 'event') {
    const { openEventModal } = await import('./modules/events.js');
    openEventModal(null, { onSaved });
  } else if (kind === 'project') {
    const { openProjectModal } = await import('./modules/projects.js');
    openProjectModal(null, { onSaved });
  } else if (kind === 'note') {
    const { openQuickNoteModal } = await import('./modules/notes.js');
    openQuickNoteModal({ onSaved });
  } else if (kind === 'habit') {
    const { openHabitModal } = await import('./modules/habits.js');
    openHabitModal(null, { onSaved });
  } else if (kind === 'goal') {
    const { openGoalModal } = await import('./modules/habits.js');
    openGoalModal(null, { onSaved });
  } else if (kind === 'study-session') {
    router.navigate('study', { tab: 'focus' });
  }
}

function registerPwaSupport() {
  if (isNativePlatform()) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__ppaInstallPrompt = e;
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('./service-worker.js', { scope: './' })
      .catch((err) => console.warn('Service worker registration skipped:', err.message));
  }
}

async function bootstrap() {
  hydrateIcons(document);
  themeManager.init();
  registerPwaSupport();
  initNativeShell({
    onBackButton: () => {
      const searchRoot = document.getElementById('search-modal-root');
      if (searchRoot && !searchRoot.hidden) {
        closeGlobalSearch();
        return true;
      }
      const modalRoot = document.getElementById('modal-root');
      if (modalRoot && !modalRoot.hidden) {
        closeDialog();
        return true;
      }
      const moreRoot = document.getElementById('mobile-more-root');
      if (moreRoot && !moreRoot.hidden) {
        closeMobileMoreSheet();
        return true;
      }
      const shell = document.getElementById('app-shell');
      if (shell && shell.classList.contains('mobile-sidebar-open')) {
        shell.classList.remove('mobile-sidebar-open');
        return true;
      }
      return false;
    },
  });

  await runMigrations();
  const prefs = await storage.getPreferences();
  if (prefs.theme && !localStorage.getItem('ppa_theme')) {
    themeManager.applyTheme(prefs.theme);
  }
  if (prefs.accentColor && !localStorage.getItem('ppa_accent')) {
    themeManager.applyAccent(prefs.accentColor);
  }

  await googleAuth.init();
  await syncManager.init();
  await notificationService.init();
  await studyTimerEngine.init();
  if (!isNativePlatform()) {
    await extensionBridge.init();
  }

  initNavigationChrome({
    onQuickAdd: handleQuickAdd,
    onOpenSearch: openGlobalSearch,
    onSyncClick: () => syncManager.openSyncStatusModal(),
    onAccountClick: () => router.navigate('settings', { tab: 'account' }),
    onEditProfile: () => openProfileEditorModal({ authUser: googleAuth.user }),
    onNamiClick: () => openNamiAssistant(),
    onThemeChange: (nextTheme) => {
      storage.updatePreferences({ theme: nextTheme }).catch(() => {});
    },
  });

  const namiSlot = document.getElementById('nami-trigger-avatar');
  if (namiSlot) namiSlot.replaceChildren(createNamiAvatar({ size: 22 }));
  initNamiNetworkListeners();
  await syncProfileChrome(googleAuth.user, {
    reconnectRequired: googleAuth.reconnectRequired,
    permissionRequired: googleAuth.permissionRequired,
  });

  initGlobalSearchShortcut();

  // Lazy-loaded route handlers for optimal initial load performance
  router.register('overview', async (c, p) => (await import('./modules/dashboard.js')).renderDashboardModule(c, p));
  router.register('daily-planner', async (c, p) => (await import('./modules/timetable.js')).renderTimetableModule(c, { ...p, view: 'day', lockNavRoute: true }));
  router.register('weekly-planner', async (c, p) => (await import('./modules/timetable.js')).renderTimetableModule(c, { ...p, view: 'week', lockNavRoute: true }));
  router.register('monthly-planner', async (c, p) => (await import('./modules/timetable.js')).renderTimetableModule(c, { ...p, view: 'month', lockNavRoute: true }));
  router.register('yearly-goals', async (c, p) => (await import('./modules/timetable.js')).renderTimetableModule(c, { ...p, view: 'year', lockNavRoute: true }));
  router.register('timetable', async (c, p) => (await import('./modules/timetable.js')).renderTimetableModule(c, p));
  router.register('my-day', async (c, p) => (await import('./modules/my-day.js')).renderMyDayModule(c, p));
  router.register('calendar', async (c, p) => (await import('./modules/calendar.js')).renderCalendarModule(c, p));
  router.register('schedules', async (c, p) => (await import('./modules/schedules.js')).renderSchedulesModule(c, p));
  router.register('tasks', async (c, p) => (await import('./modules/todos.js')).renderTodosModule(c, p));
  router.register('excel', async (c, p) => (await import('./modules/excel-manager.js')).renderExcelManagerModule(c, p));
  router.register('events', async (c, p) => (await import('./modules/events.js')).renderEventsModule(c, p));
  router.register('projects', async (c, p) => (await import('./modules/projects.js')).renderProjectsModule(c, p));
  router.register('notes', async (c, p) => (await import('./modules/notes.js')).renderNotesModule(c, p));
  router.register('habits', async (c, p) => (await import('./modules/habits.js')).renderHabitsModule(c, p));
  router.register('time-tracker', async (c, p) => (await import('./modules/time-tracker.js')).renderTimeTrackerModule(c, p));
  router.register('study', async (c, p) => (await import('./modules/study.js')).renderStudyModule(c, p));
  router.register('analytics', async (c, p) => (await import('./modules/analytics.js')).renderAnalyticsModule(c, p));
  router.register('settings', async (c, p) => (await import('./modules/settings.js')).renderSettingsModule(c, p));

  window.addEventListener('data:changed', async (e) => {
    refreshGlobalBadges();
    if (e?.detail?.collection === COLLECTIONS.SETTINGS && e?.detail?.action === 'cloud_refresh') {
      const updatedPrefs = await storage.getPreferences();
      if (updatedPrefs.theme) themeManager.applyTheme(updatedPrefs.theme);
      if (updatedPrefs.accentColor) themeManager.applyAccent(updatedPrefs.accentColor);
      if (router.currentRoute === 'settings') router.render();
    }
  });
  window.addEventListener('online', updateSystemBanners);
  window.addEventListener('offline', updateSystemBanners);
  window.addEventListener('auth:changed', updateSystemBanners);
  window.addEventListener('profile:changed', () => {
    if (router.currentRoute === 'overview') router.render();
  });

  await refreshGlobalBadges();
  updateSystemBanners();
  router.start();
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap Personal PA:', err);
  const main = document.getElementById('main-content');
  if (main) {
    main.textContent = `Initialization error: ${err.message}`;
  }
});
