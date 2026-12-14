import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  classifyUrl,
  isAllowlistedAppOrigin,
  validateBridgeEnvelope,
} from '../extension/shared/classifier.js';
import {
  createExtTimer,
  getExtTimerMetrics,
  pauseExtTimer,
  resumeExtTimer,
} from '../extension/shared/ext-timer.js';
import {
  ingestExtensionEventsBatch,
  isValidBridgeOrigin,
  sanitizeExtensionEvent,
} from '../js/services/extension-bridge.js';

test('Manifest V3 configuration uses minimal permissions and required extension surfaces', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.background?.service_worker === 'background.js');
  assert.ok(manifest.action?.default_popup === 'popup/popup.html');
  assert.ok(manifest.side_panel?.default_path === 'sidepanel/sidepanel.html');
  assert.ok(manifest.options_page === 'options/options.html');
  assert.ok(!manifest.permissions.includes('<all_urls>'));
  assert.ok(Array.isArray(manifest.optional_host_permissions));
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.permissions.includes('sidePanel'));
});

test('Website classifier recognizes all 8 built-in categories + custom sites and rejects unrelated sites', () => {
  const cases = [
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&token=secret123', 'YouTube', 'youtube', 'dQw4w9WgXcQ'],
    ['https://onlinecourses.nptel.ac.in/noc24_cs01/unit', 'NPTEL', 'web', 'onlinecourses.nptel.ac.in/noc24_cs01/unit'],
    ['https://www.coursera.org/learn/algorithms-part1', 'Coursera', 'web', 'coursera.org/learn/algorithms-part1'],
    ['https://www.geeksforgeeks.org/dynamic-programming/', 'GeeksforGeeks', 'web', 'geeksforgeeks.org/dynamic-programming/'],
    ['https://www.hackerrank.com/domains/algorithms', 'HackerRank', 'web', 'hackerrank.com/domains/algorithms'],
    ['https://github.com/chandru/personal-pa?tab=repositories', 'GitHub', 'web', 'github.com/chandru/personal-pa'],
    ['https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API', 'MDN', 'web', 'developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API'],
    ['https://docs.python.org/3/library/asyncio.html', 'Python Docs', 'web', 'docs.python.org/3/library/asyncio.html'],
  ];

  for (const [url, expectedCat, expectedSource, expectedId] of cases) {
    const res = classifyUrl(url);
    assert.equal(res.permitted, true, `Expected permitted for ${url}`);
    assert.equal(res.category, expectedCat);
    assert.equal(res.source, expectedSource);
    assert.equal(res.urlOrVideoId, expectedId);
  }

  // Custom user-configured site
  const custom = classifyUrl('https://leetcode.com/problems/two-sum/', [{ domain: 'leetcode.com', category: 'DSA Practice' }]);
  assert.equal(custom.permitted, true);
  assert.equal(custom.category, 'DSA Practice');

  // Unrelated / private URLs must NOT be tracked
  assert.equal(classifyUrl('https://mybank.example.com/login?pw=123').permitted, false);
  assert.equal(classifyUrl('https://mail.google.com/mail/u/0/#inbox').permitted, false);
  assert.equal(classifyUrl('chrome://extensions').permitted, false);
  assert.equal(classifyUrl('file:///home/user/passwords.txt').permitted, false);
});

test('Origin allowlist and bridge origin checks reject untrusted origins', () => {
  assert.equal(isAllowlistedAppOrigin('http://localhost:8080'), true);
  assert.equal(isAllowlistedAppOrigin('http://127.0.0.1:5500'), true);
  assert.equal(isAllowlistedAppOrigin('https://user.github.io'), true);
  assert.equal(isAllowlistedAppOrigin('https://evil.example.com'), false);
  assert.equal(isAllowlistedAppOrigin('https://study.example.com', ['https://study.example.com/app']), true);

  assert.equal(isValidBridgeOrigin('https://user.github.io', 'https://user.github.io'), true);
  assert.equal(isValidBridgeOrigin('https://attacker.com', 'https://user.github.io'), false);
  assert.equal(validateBridgeEnvelope({ channel: 'ppa-ext-to-web', type: 'EVENTS_BATCH' }, 'ppa-ext-to-web'), true);
  assert.equal(validateBridgeEnvelope({ channel: 'other', type: 'EVENTS_BATCH' }, 'ppa-ext-to-web'), false);
});

test('Idempotent batch ingestion prevents duplicate activity logs and study sessions', async () => {
  const dbMap = new Map();
  const processedSet = new Set();

  const events = [
    {
      eventId: 'evt_1',
      kind: 'activity_log',
      payload: {
        id: 'evt_1',
        source: 'web',
        domain: 'developer.mozilla.org',
        urlOrVideoId: 'developer.mozilla.org/en-US/docs/Web',
        title: 'MDN Web Docs',
        channelOrCategory: 'MDN',
        date: '2026-12-14',
        durationSeconds: 320,
      },
    },
    {
      eventId: 'evt_2',
      kind: 'study_session',
      payload: {
        id: 'ses_ext_1',
        title: 'Algorithms Practice',
        mode: 'pomodoro',
        date: '2026-12-14',
        durationSeconds: 1500,
      },
    },
    // Malformed event (zero duration) should be ignored cleanly
    {
      eventId: 'evt_bad',
      kind: 'activity_log',
      payload: { id: 'evt_bad', date: '2026-12-14', durationSeconds: 0 },
    },
  ];

  const deps = {
    getById: async (col, id) => dbMap.get(`${col}:${id}`) || null,
    createRecord: async (col, rec) => {
      dbMap.set(`${col}:${rec.id}`, rec);
      return rec;
    },
    processedSet,
  };

  const first = await ingestExtensionEventsBatch(events, deps);
  assert.equal(first.insertedCount, 2);
  assert.deepEqual(first.ackedEventIds, ['evt_1', 'evt_2']);

  // Replay exact same batch (e.g. retry before ACK arrived) -> 0 new inserts, still ACKed!
  const second = await ingestExtensionEventsBatch(events, deps);
  assert.equal(second.insertedCount, 0);
  assert.deepEqual(second.ackedEventIds, ['evt_1', 'evt_2']);

  // Simulate fresh browser session (empty processedSet) with same DB -> still 0 duplicates!
  const third = await ingestExtensionEventsBatch(events, { ...deps, processedSet: new Set() });
  assert.equal(third.insertedCount, 0);
  assert.deepEqual(third.ackedEventIds, ['evt_1', 'evt_2']);
  assert.equal(sanitizeExtensionEvent(null), null);
});

test('Extension timer preserves accurate state across pause/resume', () => {
  const t0 = 1_700_000_000_000;
  let t = createExtTimer({ mode: 'pomodoro', focusMinutes: 25, shortBreakMinutes: 5 }, t0);
  t = pauseExtTimer(t, t0 + 120_000);
  assert.equal(getExtTimerMetrics(t, t0 + 300_000).productiveSeconds, 120);
  t = resumeExtTimer(t, t0 + 300_000);
  assert.equal(getExtTimerMetrics(t, t0 + 360_000).productiveSeconds, 180);
});
