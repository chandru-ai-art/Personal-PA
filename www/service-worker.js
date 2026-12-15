/**
 * Personal PA Service Worker (GitHub Pages Subdirectory-Safe)
 * - Caches static shell & JS/CSS/icon assets relative to registration scope
 * - NEVER caches Google APIs, OAuth endpoints, or private user data
 */
const CACHE_NAME = 'personal-pa-shell-v17';

const RELATIVE_ASSETS = [
  './',
  './index.html',
  './offline.html',
  './manifest.json',
  './assets/icons/logo.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/avatars/avatar-orbit.svg',
  './assets/avatars/avatar-sprout.svg',
  './assets/avatars/avatar-prism.svg',
  './assets/avatars/avatar-horizon.svg',
  './assets/avatars/avatar-owl.svg',
  './assets/avatars/avatar-compass.svg',
  './assets/nami/nami-avatar.svg',
  './assets/illustrations/study-focus.webp',
  './assets/illustrations/productivity-overview.webp',
  './assets/illustrations/achievement-trophy.webp',
  './assets/fonts/fira-sans-400.woff2',
  './assets/fonts/fira-sans-500.woff2',
  './assets/fonts/fira-sans-600.woff2',
  './assets/fonts/fira-sans-700.woff2',
  './assets/fonts/fira-code-400.woff2',
  './assets/fonts/fira-code-600.woff2',
  './css/reset.css',
  './css/variables.css',
  './css/light-theme.css',
  './css/dark-theme.css',
  './css/layout.css',
  './css/components.css',
  './css/dashboard.css',
  './css/calendar.css',
  './css/modules.css',
  './css/study.css',
  './css/responsive.css',
  './css/mobile.css',
  './js/app.js',
  './js/config.js',
  './js/router.js',
  './js/platform/native-bridge.js',
  './js/vendor/xlsx.full.min.js',
  './js/auth/google-auth.js',
  './js/cloud/backup-manager.js',
  './js/cloud/conflict-manager.js',
  './js/cloud/drive-api.js',
  './js/cloud/drive-files.js',
  './js/cloud/sync-errors.js',
  './js/cloud/sync-manager.js',
  './js/services/sheets-service.js',
  './js/services/excel-service.js',
  './js/services/home-summary.js',
  './js/services/study-service.js',
  './js/services/study-analytics-service.js',
  './js/services/study-timer-engine.js',
  './js/services/study-timer-math.js',
  './js/services/extension-bridge.js',
  './js/database/indexeddb.js',
  './js/database/integrity.js',
  './js/database/migration.js',
  './js/database/storage-service.js',
  './js/modules/analytics.js',
  './js/modules/calendar.js',
  './js/modules/dashboard.js',
  './js/modules/events.js',
  './js/modules/excel-manager.js',
  './js/modules/habits.js',
  './js/modules/my-day.js',
  './js/modules/notes.js',
  './js/modules/notifications.js',
  './js/modules/projects.js',
  './js/modules/schedules.js',
  './js/modules/search.js',
  './js/modules/settings.js',
  './js/modules/study.js',
  './js/modules/study/study-activity.js',
  './js/modules/study/study-analytics.js',
  './js/modules/study/study-dashboard.js',
  './js/modules/study/study-subjects.js',
  './js/modules/study/study-goals.js',
  './js/modules/study/study-history.js',
  './js/modules/study/study-settings.js',
  './js/modules/study/study-timer.js',
  './js/modules/time-tracker.js',
  './js/modules/timetable.js',
  './js/modules/todos.js',
  './js/ui/avatars.js',
  './js/ui/charts.js',
  './js/ui/components.js',
  './js/ui/dialogs.js',
  './js/ui/effects.js',
  './js/ui/icons.js',
  './js/ui/illustrations.js',
  './js/ui/nami.js',
  './js/ui/navigation.js',
  './js/ui/theme.js',
  './js/ui/toast.js',
  './js/utils/constants.js',
  './js/utils/dates.js',
  './js/utils/helpers.js',
  './js/utils/recurrence.js',
  './js/utils/validation.js',
];

function resolveScopedUrls(paths) {
  const base = self.registration?.scope || self.location.href;
  return paths.map((p) => new URL(p, base).toString());
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const urls = resolveScopedUrls(RELATIVE_ASSETS);
      try {
        await cache.addAll(urls);
      } catch (err) {
        const results = await Promise.allSettled(
          urls.map(async (u) => {
            const res = await fetch(u, { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            await cache.put(u, res);
          })
        );
        const failed = results
          .map((r, i) => (r.status === 'rejected' ? `${urls[i]} (${r.reason?.message || r.reason})` : null))
          .filter(Boolean);
        console.error('Service Worker install failed for asset(s):', failed);
        if (failed.length > 0) {
          throw new Error(`Service Worker failed to cache ${failed.length} asset(s): ${failed[0]}`);
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache Google OAuth, Identity Services, Sheets API, Drive API, or cross-origin API calls
  if (url.origin !== self.location.origin) {
    return;
  }

  // Navigation requests: serve cached app shell offline or offline.html fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          const cachedIndex = await caches.match(new URL('./index.html', self.registration.scope).toString());
          if (cachedIndex) return cachedIndex;
          const cachedOffline = await caches.match(new URL('./offline.html', self.registration.scope).toString());
          return cachedOffline || Response.error();
        })
    );
    return;
  }

  // Same-origin static assets: Cache-first with background refresh
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
