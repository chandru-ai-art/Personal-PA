import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { ROUTES, getDestinationForRoute, getMobileBottomDestForRoute } from '../js/utils/constants.js';

const ALL_19_ROUTES = [
  'overview', 'tasks', 'calendar', 'daily-planner', 'weekly-planner',
  'monthly-planner', 'yearly-goals', 'timetable', 'schedules', 'excel',
  'habits', 'time-tracker', 'study', 'analytics', 'my-day',
  'events', 'projects', 'notes', 'settings',
];

test('All 19 existing routes are preserved in ROUTES and app.js', () => {
  const appJs = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  for (const r of ALL_19_ROUTES) {
    assert.ok(ROUTES[r], `Missing route metadata in ROUTES: ${r}`);
    assert.ok(appJs.includes(`router.register('${r}'`), `Missing router.register for ${r} in js/app.js`);
  }
});

test('All 19 routes map to the 6 main destinations and 4 mobile bottom nav items', () => {
  const validDestinations = new Set(['home', 'plan', 'study', 'life', 'insights', 'settings']);
  const validMobile = new Set(['home', 'plan', 'study', 'menu']);

  for (const r of ALL_19_ROUTES) {
    const dest = getDestinationForRoute(r);
    assert.ok(validDestinations.has(dest), `Invalid destination "${dest}" for route ${r}`);
    const mob = getMobileBottomDestForRoute(r);
    assert.ok(validMobile.has(mob), `Invalid mobile dest "${mob}" for route ${r}`);
  }

  assert.equal(getMobileBottomDestForRoute('overview'), 'home');
  assert.equal(getMobileBottomDestForRoute('tasks'), 'plan');
  assert.equal(getMobileBottomDestForRoute('study'), 'study');
  assert.equal(getMobileBottomDestForRoute('habits'), 'menu');
  assert.equal(getMobileBottomDestForRoute('time-tracker'), 'menu');
  assert.equal(getMobileBottomDestForRoute('analytics'), 'menu');
  assert.equal(getMobileBottomDestForRoute('excel'), 'menu');
  assert.equal(getMobileBottomDestForRoute('settings'), 'menu');
});

test('index.html implements 6-destination sidebar, 4-item mobile bottom nav, and valid route links', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

  // 4 accordion groups + Home + Settings = 6 main destinations
  for (const g of ['plan', 'study', 'life', 'insights']) {
    assert.ok(html.includes(`data-nav-group="${g}"`), `Missing sidebar group ${g}`);
  }
  assert.ok(html.includes('href="#/overview" class="nav-item" data-route="overview"'));
  assert.ok(html.includes('href="#/settings" class="nav-item" data-route="settings"'));

  // 4-item mobile bottom nav: Home, Plan, Study, More (preserving data-mobile-dest="menu")
  for (const m of ['home', 'plan', 'study', 'menu']) {
    assert.ok(html.includes(`data-mobile-dest="${m}"`), `Missing mobile bottom nav destination ${m}`);
  }
  assert.ok(html.includes('<span>More</span>'), 'Bottom nav More label should be visible');
  assert.ok(!html.includes('class="dropdown-wrap desktop-only-control" id="topbar-account-wrap"'), 'Mobile profile avatar must not be hidden with desktop-only-control');

  // Every href="#/..." inside index.html targets a valid route
  const hrefRoutes = [...html.matchAll(/href="#\/([a-z0-9-]+)(?:\?[^"]*)?"/g)].map((m) => m[1]);
  assert.ok(hrefRoutes.length > 0);
  for (const r of hrefRoutes) {
    assert.ok(ROUTES[r], `Broken href route in index.html: #/${r}`);
  }

  // Verify all required Plan, Study, Life & Habits, Insights links and collapsed tooltips
  for (const route of ['tasks', 'calendar', 'schedules', 'daily-planner', 'weekly-planner', 'monthly-planner', 'timetable', 'projects', 'events', 'notes']) {
    assert.ok(html.includes(`href="#/${route}"`), `Missing Plan sub-link #/${route}`);
  }
  for (const tab of ['focus', 'learning', 'activity', 'history', 'insights', 'settings']) {
    assert.ok(html.includes(`href="#/study?tab=${tab}"`), `Missing Study sub-link tab=${tab}`);
  }
  for (const route of ['yearly-goals', 'habits', 'time-tracker']) {
    assert.ok(html.includes(`href="#/${route}"`), `Missing Life & Habits sub-link #/${route}`);
  }
  for (const route of ['analytics', 'excel']) {
    assert.ok(html.includes(`href="#/${route}"`), `Missing Insights sub-link #/${route}`);
  }

  const navJs = fs.readFileSync(new URL('../js/ui/navigation.js', import.meta.url), 'utf8');
  assert.ok(navJs.includes('mobile-more-root'), 'More button should open organized #mobile-more-root launcher');
  assert.ok(navJs.includes('closeMobileMoreSheet'), 'More launcher must support close-on-navigation');
  for (const action of ['task', 'schedule', 'study-session', 'habit', 'event', 'note', 'goal', 'project']) {
    assert.ok(navJs.includes(`id: '${action}'`), `Quick Add missing action ${action}`);
  }
});
