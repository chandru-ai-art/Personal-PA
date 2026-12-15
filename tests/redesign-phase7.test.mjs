import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ACCENT_COLORS, DEFAULT_PREFERENCES } from '../js/utils/constants.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('Light and Dark themes define required Personal PA 3.0 Indigo/Violet palette tokens', () => {
  const light = read('../css/light-theme.css');
  const dark = read('../css/dark-theme.css');
  const vars = read('../css/variables.css');

  for (const hex of ['#F6F7FB', '#FFFFFF', '#0F172A', '#0D9488', '#B45309', '#BE123C']) {
    assert.ok(light.includes(hex), `Light theme missing ${hex}`);
  }
  for (const hex of ['#0B1120', '#111A2E', '#18233C', '#F8FAFC', '#A78BFA', '#8B5CF6']) {
    assert.ok(dark.includes(hex), `Dark theme missing ${hex}`);
  }
  for (const token of ['--accent-primary: #4F46E5', '--accent-secondary: #4338CA', '--secondary-brand: #0D9488']) {
    assert.ok(vars.includes(token), `Variables missing ${token}`);
  }

  assert.equal(DEFAULT_PREFERENCES.accentColor, 'indigo');
  assert.equal(ACCENT_COLORS[0].id, 'indigo');
});

test('Navigation, Mobile Profile, Bottom Bar, Quick Add, and Dialog Variants meet shell contracts', () => {
  const html = read('../index.html');
  const navJs = read('../js/ui/navigation.js');
  const dialogsJs = read('../js/ui/dialogs.js');
  const compCss = read('../css/components.css');
  const iconsJs = read('../js/ui/icons.js');

  assert.ok(html.includes('data-accent="indigo"'));
  assert.ok(html.includes('data-mobile-dest="menu"'));
  assert.ok(html.includes('<span>More</span>'));
  assert.ok(!html.includes('class="dropdown-wrap desktop-only-control" id="topbar-account-wrap"'));

  for (const action of ['task', 'schedule', 'study-session', 'habit', 'event', 'note', 'goal', 'project']) {
    assert.ok(navJs.includes(`id: '${action}'`), `Missing quick add action ${action}`);
    assert.ok(html.includes(`data-quick-add="${action}"`), `Desktop dropdown missing data-quick-add="${action}"`);
  }

  for (const variant of ['variant-compact', 'variant-sheet', 'variant-fullscreen']) {
    assert.ok(compCss.includes(variant), `Missing CSS dialog variant ${variant}`);
  }
  assert.ok(dialogsJs.includes("['compact', 'sheet', 'fullscreen']"));
  assert.ok(navJs.includes('--visual-viewport-height'));
  assert.ok(iconsJs.includes('arrowRight:'));
});

test('Reduced motion rules disable transitions and animations properly across reset and components CSS', () => {
  const resetCss = read('../css/reset.css');
  const compCss = read('../css/components.css');

  assert.ok(resetCss.includes('animation-duration: 0.01ms !important;'));
  assert.ok(resetCss.includes('transition-duration: 0.01ms !important;'));
  assert.ok(compCss.includes('.modal-dialog'));
  assert.ok(compCss.includes('@media (prefers-reduced-motion: reduce)'));
});

test('Charts and analytics modules use semantic theme variables without hardcoded SVG hex palettes', () => {
  const chartsJs = read('../js/ui/charts.js');
  const analyticsJs = read('../js/modules/analytics.js');

  assert.ok(chartsJs.includes("var(--chart-indigo)"));
  assert.ok(chartsJs.includes("var(--chart-grid)"));
  assert.ok(chartsJs.includes("var(--chart-axis)"));
  assert.ok(!chartsJs.includes("['#6366F1'"));
  assert.ok(analyticsJs.includes("var(--chart-emerald)"));
  assert.ok(analyticsJs.includes("kpi-grid-3"));
});

test('Mobile web media queries match installed APK Material 3 chrome and native behavior', () => {
  const html = read('../index.html');
  const mobileCss = read('../css/mobile.css');
  const themeJs = read('../js/ui/theme.js');
  const navJs = read('../js/ui/navigation.js');
  const routerJs = read('../js/router.js');

  assert.ok(html.includes('id="meta-theme-color"'));
  assert.ok(html.includes('mobile-web-app-capable'));
  assert.ok(themeJs.includes("querySelectorAll('meta[name=\"theme-color\"]')"));
  assert.ok(navJs.includes("classList.toggle('is-scrolled'"));
  assert.ok(routerJs.includes('window.scrollTo(0, 0)'));
  assert.ok(mobileCss.includes('width: 64px;'));
  assert.ok(mobileCss.includes('body.modal-open .mobile-fab'));
  assert.ok(mobileCss.includes('.topbar.is-scrolled'));
});

test('Service Worker asset manifest points to valid files and updated cache name', () => {
  const sw = read('../service-worker.js');
  assert.ok(sw.includes("const CACHE_NAME = 'personal-pa-shell-v16'"));
  const matches = [...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]);
  assert.ok(matches.length > 20);
  for (const rel of matches) {
    assert.ok(fs.existsSync(new URL(`../${rel}`, import.meta.url)), `Service worker asset missing: ${rel}`);
  }
});
