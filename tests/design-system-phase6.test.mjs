import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  computeTaskBreakdown,
  computeHabitSummary,
  computeGoalSummary,
} from '../js/services/home-summary.js';
import {
  AVATAR_PRESETS,
  getInitials,
  resolveAvatarVisual,
} from '../js/ui/avatars.js';
import {
  NAMI_STATES,
  NAMI_AVATAR_SRC,
  buildNamiDigest,
} from '../js/ui/nami.js';
import {
  ILLUSTRATION_KEYS,
  WEBP_ILLUSTRATIONS,
} from '../js/ui/illustrations.js';

const ROOT = process.cwd();

test('Home dashboard extended selectors compute task, habit, and goal summaries accurately', () => {
  const todos = [
    { id: '1', status: 'pending', dueDate: '2026-12-10' }, // overdue
    { id: '2', status: 'pending', dueDate: '2026-12-14' }, // due today
    { id: '3', status: 'completed', dueDate: '2026-12-14' },
  ];
  const tasks = computeTaskBreakdown(todos, '2026-12-14');
  assert.equal(tasks.total, 3);
  assert.equal(tasks.completed, 1);
  assert.equal(tasks.open, 2);
  assert.equal(tasks.overdue, 1);
  assert.equal(tasks.dueToday, 1);
  assert.equal(tasks.percent, 33);

  const habits = computeHabitSummary([
    { id: 'h1', completions: ['2026-12-13', '2026-12-14'], streak: 2 },
    { id: 'h2', completions: ['2026-12-12'], bestStreak: 5 },
  ], '2026-12-14');
  assert.equal(habits.totalHabits, 2);
  assert.equal(habits.completedToday, 1);
  assert.equal(habits.completionPercent, 50);
  assert.equal(habits.bestStreak, 5);

  const goals = computeGoalSummary([
    { id: 'g1', progress: 100, status: 'completed' },
    { id: 'g2', progress: 50, status: 'in_progress' },
  ]);
  assert.equal(goals.totalGoals, 2);
  assert.equal(goals.completedGoals, 1);
  assert.equal(goals.activeGoals, 1);
  assert.equal(goals.avgProgress, 75);
});

test('Avatar system resolves initials fallback, Google photo, and SVG presets cleanly', () => {
  assert.equal(getInitials('Chandru K', ''), 'CK');
  assert.equal(getInitials('alex', ''), 'AL');
  assert.equal(getInitials('', 'user@example.com'), 'US');
  assert.equal(getInitials('', ''), 'PA');
  assert.equal(AVATAR_PRESETS.length, 6);

  for (const preset of AVATAR_PRESETS) {
    const abs = path.join(ROOT, preset.src.replace(/^\.\//, ''));
    assert.equal(fs.existsSync(abs), true, `Missing avatar SVG: ${preset.src}`);
  }

  const presetVis = resolveAvatarVisual({
    profile: { displayName: 'Alex', avatarType: 'preset', avatarId: 'prism' },
    authUser: { picture: 'https://example.com/a.jpg' },
  });
  assert.equal(presetVis.mode, 'image');
  assert.equal(presetVis.src, './assets/avatars/avatar-prism.svg');

  const googleVis = resolveAvatarVisual({
    profile: { displayName: '', avatarType: 'auto', avatarId: 'orbit' },
    authUser: { name: 'Alex Lee', email: 'alex@example.com', picture: 'https://example.com/a.jpg' },
  });
  assert.equal(googleVis.mode, 'image');
  assert.equal(googleVis.src, 'https://example.com/a.jpg');

  const fallbackVis = resolveAvatarVisual({
    profile: { displayName: 'Sam Ray', avatarType: 'initials', avatarId: 'orbit' },
    authUser: { picture: 'https://example.com/a.jpg' },
  });
  assert.equal(fallbackVis.mode, 'initials');
  assert.equal(fallbackVis.initials, 'SR');
});

test('NAMI assistant defines all 5 visual states, SVG asset, and contextual digest responses', () => {
  assert.deepEqual(NAMI_STATES, ['idle', 'listening', 'thinking', 'speaking', 'offline']);
  assert.equal(fs.existsSync(path.join(ROOT, NAMI_AVATAR_SRC.replace(/^\.\//, ''))), true);

  const studyDigest = buildNamiDigest({
    query: 'study focus check',
    studyData: {
      dailyProgress: { completedMinutes: 25, targetMinutes: 60 },
      subjects: [{ id: 's1' }],
      streak: 3,
      masteredTopicsCount: 4,
    },
    today: '2026-12-14',
  });
  assert.equal(studyDigest.recommendedRoute, 'study');
  assert.match(studyDigest.summary, /25 of 60/);

  const habitDigest = buildNamiDigest({
    query: 'habit progress',
    habits: [{ id: 'h1', completions: ['2026-12-14'], streak: 4 }],
    goals: [{ id: 'g1', progress: 80 }],
    today: '2026-12-14',
  });
  assert.equal(habitDigest.recommendedRoute, 'habits');
  assert.match(habitDigest.summary, /1 of 1 habits/);
});

test('Optimized WebP illustrations exist on disk under 25 KB and light/dark CSS tokens match', () => {
  assert.equal(ILLUSTRATION_KEYS.length >= 7, true);
  for (const rel of Object.values(WEBP_ILLUSTRATIONS)) {
    const abs = path.join(ROOT, rel.replace(/^\.\//, ''));
    assert.equal(fs.existsSync(abs), true, `Missing WebP illustration: ${rel}`);
    const stat = fs.statSync(abs);
    assert.equal(stat.size < 25 * 1024, true, `WebP illustration too large: ${rel} (${stat.size} bytes)`);
  }

  const lightCss = fs.readFileSync(path.join(ROOT, 'css/light-theme.css'), 'utf8');
  const darkCss = fs.readFileSync(path.join(ROOT, 'css/dark-theme.css'), 'utf8');
  for (const token of ['--text-faint:', '--bg-tertiary:', '--chart-indigo:', '--chart-emerald:', '--aurora-indigo:']) {
    assert.equal(lightCss.includes(token), true, `Light theme missing ${token}`);
    assert.equal(darkCss.includes(token), true, `Dark theme missing ${token}`);
  }
});
