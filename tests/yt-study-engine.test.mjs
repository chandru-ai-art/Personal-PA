import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_YT_SETTINGS,
  applyYouTubeEvent,
  createYouTubeStudyState,
  getYouTubeStudyMetrics,
  reconcileYouTubeStudy,
  skipOrResumeFromBreak,
  startBreakNow,
} from '../extension/shared/yt-study-engine.js';

test('Paused playback and buffering exclude non-playback time while tab-open duration tracks independently', () => {
  const t0 = 1_700_000_000_000;
  let s = createYouTubeStudyState({
    videoId: 'vid_123456',
    videoTitle: 'MIT 6.006 Lecture 1',
    channelName: 'MIT OCW',
    settings: { ...DEFAULT_YT_SETTINGS, ytBenchmarkMinutes: 25 },
  }, t0);

  // Start playing at t0
  s = applyYouTubeEvent(s, { type: 'play', isPlaying: true, isBuffering: false }, DEFAULT_YT_SETTINGS, t0);
  // Play for 60s
  s = applyYouTubeEvent(s, { type: 'pause', isPlaying: false }, DEFAULT_YT_SETTINGS, t0 + 60_000);

  // Remain paused for 120s (tab still open)
  let m = getYouTubeStudyMetrics(s, DEFAULT_YT_SETTINGS, t0 + 180_000);
  assert.equal(Math.floor(m.blockPlaybackMs / 1000), 60);
  assert.equal(Math.floor(m.tabOpenMs / 1000), 180);

  // Resume play at +180s, then buffer at +210s (30s playback)
  s = applyYouTubeEvent(s, { type: 'playing', isPlaying: true, isBuffering: false }, DEFAULT_YT_SETTINGS, t0 + 180_000);
  s = applyYouTubeEvent(s, { type: 'waiting', isBuffering: true }, DEFAULT_YT_SETTINGS, t0 + 210_000);

  // Buffer for 45s (does NOT count toward playback)
  m = getYouTubeStudyMetrics(s, DEFAULT_YT_SETTINGS, t0 + 255_000);
  assert.equal(Math.floor(m.blockPlaybackMs / 1000), 90);
  assert.equal(Math.floor(m.tabOpenMs / 1000), 255);
});

test('Seeking forward or backward never inflates or reduces actual playback progression', () => {
  const t0 = 1_700_000_000_000;
  let s = createYouTubeStudyState({ videoId: 'vid_seek1' }, t0);
  s = applyYouTubeEvent(s, { type: 'playing', isPlaying: true, currentTime: 10 }, DEFAULT_YT_SETTINGS, t0);

  // Play 40 real seconds, then user seeks forward from 50s to 2400s (40:00)
  s = applyYouTubeEvent(s, { type: 'seeking', currentTime: 2400 }, DEFAULT_YT_SETTINGS, t0 + 40_000);
  s = applyYouTubeEvent(s, { type: 'seeked', currentTime: 2400 }, DEFAULT_YT_SETTINGS, t0 + 41_000);

  // Play 20 more real seconds
  const m = getYouTubeStudyMetrics(s, DEFAULT_YT_SETTINGS, t0 + 61_000);
  assert.equal(Math.floor(m.blockPlaybackMs / 1000), 60);
});

test('Background tabs and inactive windows obey user settings', () => {
  const t0 = 1_700_000_000_000;
  const strictSettings = {
    ...DEFAULT_YT_SETTINGS,
    allowBackgroundPlayback: false,
    trackInactiveTab: false,
  };
  let s = createYouTubeStudyState({ videoId: 'vid_bg1', settings: strictSettings }, t0);
  s = applyYouTubeEvent(s, { type: 'playing', isPlaying: true, isTabVisible: true, isWindowFocused: true }, strictSettings, t0);

  // Switch to background tab at +30s
  s = applyYouTubeEvent(s, { type: 'visibility', isTabVisible: false }, strictSettings, t0 + 30_000);
  let m = getYouTubeStudyMetrics(s, strictSettings, t0 + 90_000);
  assert.equal(Math.floor(m.blockPlaybackMs / 1000), 30);

  // With allowBackgroundPlayback: true and trackInactiveTab: true, background audio counts!
  const bgAllowed = { ...DEFAULT_YT_SETTINGS, allowBackgroundPlayback: true, trackInactiveTab: true };
  s = applyYouTubeEvent(s, { type: 'visibility', isTabVisible: false, isWindowFocused: false }, bgAllowed, t0 + 90_000);
  m = getYouTubeStudyMetrics(s, bgAllowed, t0 + 120_000);
  assert.equal(Math.floor(m.blockPlaybackMs / 1000), 60);
});

test('Benchmark completion saves session once, starts break, notifies once across restart, and supports skip/resume', () => {
  const t0 = 1_700_000_000_000;
  const settings = {
    ...DEFAULT_YT_SETTINGS,
    ytBenchmarkMinutes: 25,
    ytShortBreakMinutes: 5,
    autoStartBreak: true,
  };
  let s = createYouTubeStudyState({ videoId: 'vid_bench', videoTitle: 'DSA Trees', settings }, t0);
  s = applyYouTubeEvent(s, { type: 'playing', isPlaying: true }, settings, t0);

  // Reach 25m benchmark + 10s
  const rec1 = reconcileYouTubeStudy(s, settings, t0 + 25 * 60_000 + 10_000);
  assert.equal(rec1.sessionsToSave.length, 1);
  assert.equal(rec1.sessionsToSave[0].durationSeconds, 1500);
  assert.equal(rec1.notifications.length, 1);
  assert.equal(rec1.nextState.phase, 'short_break');

  // Simulate browser restart & duplicate reconciliation 5s later -> 0 duplicate sessions, 0 duplicate notifications!
  const recDup = reconcileYouTubeStudy(rec1.nextState, settings, t0 + 25 * 60_000 + 15_000);
  assert.equal(recDup.sessionsToSave.length, 0);
  assert.equal(recDup.notifications.length, 0);

  // Break completes at +30m + 10s -> notifies break finished & offers resume
  const recBrkDone = reconcileYouTubeStudy(recDup.nextState, settings, t0 + 30 * 60_000 + 10_000);
  assert.equal(recBrkDone.nextState.phase, 'break_finished');
  assert.equal(recBrkDone.notifications.length, 1);

  // Re-reconcile after break finished -> no duplicate notification
  const recBrkDup = reconcileYouTubeStudy(recBrkDone.nextState, settings, t0 + 30 * 60_000 + 20_000);
  assert.equal(recBrkDup.notifications.length, 0);

  // Resume studying resets phase to studying
  const resumed = skipOrResumeFromBreak(recBrkDone.nextState, settings, t0 + 30 * 60_000 + 30_000);
  assert.equal(resumed.phase, 'studying');
  assert.equal(resumed.accumulatedPlaybackMs, 0);

  // Manual startBreakNow works when autoStartBreak is false
  const manualBrk = startBreakNow({ ...resumed, completedBlocks: 1, phase: 'break_ready' }, t0 + 31 * 60_000);
  assert.equal(manualBrk.phase, 'short_break');
});
