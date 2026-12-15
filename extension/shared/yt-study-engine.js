/**
 * Pure YouTube Study & Smart Break State Machine
 * - Tracks actual countable video playback separately from tab-open duration
 * - Handles pause, buffering, seeking, background tabs, inactive windows, and browser restart recovery
 * - Uses timestamps + alarms (never relies on continuous background intervals)
 */

export const DEFAULT_YT_SETTINGS = {
  allowBackgroundPlayback: true,
  trackInactiveTab: false,
  ytBenchmarkMinutes: 25,
  ytShortBreakMinutes: 5,
  ytLongBreakMinutes: 15,
  ytSessionsBeforeLongBreak: 4,
  autoStartBreak: true,
  soundEnabled: true,
};

export function createYouTubeStudyState({
  videoId = '',
  videoTitle = '',
  channelName = '',
  subjectId = '',
  settings = DEFAULT_YT_SETTINGS,
  nowMs = Date.now(),
} = {}) {
  const benchmarkMinutes = Math.max(1, Math.min(240, Math.round(Number(settings.ytBenchmarkMinutes || 25))));
  const shortBreakMinutes = Math.max(1, Math.min(60, Math.round(Number(settings.ytShortBreakMinutes || 5))));
  const longBreakMinutes = Math.max(1, Math.min(90, Math.round(Number(settings.ytLongBreakMinutes || 15))));
  const sessionsBeforeLongBreak = Math.max(1, Math.min(12, Math.round(Number(settings.ytSessionsBeforeLongBreak || 4))));

  return {
    sessionId: `yt_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    videoId: String(videoId || ''),
    videoTitle: String(videoTitle || 'YouTube Study Video').slice(0, 200),
    channelName: String(channelName || 'YouTube').slice(0, 120),
    subjectId: String(subjectId || ''),

    // Playback & context flags
    isPlaying: false,
    isBuffering: false,
    isEnded: false,
    isTabVisible: true,
    isWindowFocused: true,
    isBrowserActive: true,
    playbackRate: 1,
    lastVideoTimeSec: 0,

    // Actual playback progression (strictly excludes pause, buffering, hidden/inactive when disabled, and breaks)
    activeSegmentStartedAtMs: null,
    accumulatedPlaybackMs: 0,
    totalPlaybackMs: 0,

    // Tab-open duration (tracked independently from playback)
    tabOpenSegmentStartedAtMs: nowMs,
    accumulatedTabOpenMs: 0,

    // Benchmark & Smart Break state
    phase: 'studying', // studying | short_break | long_break | break_ready | break_finished
    benchmarkMs: benchmarkMinutes * 60 * 1000,
    shortBreakMs: shortBreakMinutes * 60 * 1000,
    longBreakMs: longBreakMinutes * 60 * 1000,
    sessionsBeforeLongBreak,
    completedBlocks: 0,

    breakStartedAtMs: null,
    breakAccumulatedMs: 0,
    breakTargetMs: 0,
    breakPausedAtMs: null,

    savedBlockIds: [],
    notifiedKeys: [],
    lastEventAtMs: nowMs,
  };
}

export function shouldCountPlayback(state, settings = DEFAULT_YT_SETTINGS) {
  if (!state || state.phase !== 'studying') return false;
  if (!state.isPlaying || state.isBuffering || state.isEnded) return false;
  if (!state.isTabVisible && !settings.allowBackgroundPlayback) return false;
  if (!state.isWindowFocused && !settings.trackInactiveTab) return false;
  if (!state.isBrowserActive && !settings.allowBackgroundPlayback) return false;
  return true;
}

export function shouldCountTabOpen(state) {
  if (!state) return false;
  return Boolean(state.isTabVisible || state.isWindowFocused);
}

/**
 * Flush current running playback & tab-open segments up to nowMs using timestamp deltas.
 */
export function flushYouTubeSegments(state, settings = DEFAULT_YT_SETTINGS, nowMs = Date.now()) {
  if (!state) return state;
  let next = { ...state, lastEventAtMs: nowMs };

  if (next.activeSegmentStartedAtMs != null) {
    const delta = Math.max(0, nowMs - Number(next.activeSegmentStartedAtMs));
    // Cap any single uncheckpointed segment to remaining benchmarkMs during studying to prevent sleep inflation
    const remainingToBenchmark = Math.max(0, Number(next.benchmarkMs || 1500_000) - Number(next.accumulatedPlaybackMs || 0));
    const countedDelta = next.phase === 'studying' ? Math.min(delta, remainingToBenchmark) : 0;
    next.accumulatedPlaybackMs = Number(next.accumulatedPlaybackMs || 0) + countedDelta;
    next.totalPlaybackMs = Number(next.totalPlaybackMs || 0) + countedDelta;
    next.activeSegmentStartedAtMs = shouldCountPlayback(next, settings) ? nowMs : null;
  }

  if (next.tabOpenSegmentStartedAtMs != null) {
    const tabDelta = Math.max(0, nowMs - Number(next.tabOpenSegmentStartedAtMs));
    // Guard against multi-hour laptop sleep inflating tabOpenMs in a single jump
    const safeTabDelta = Math.min(tabDelta, 3600_000);
    next.accumulatedTabOpenMs = Number(next.accumulatedTabOpenMs || 0) + safeTabDelta;
    next.tabOpenSegmentStartedAtMs = shouldCountTabOpen(next) ? nowMs : null;
  }

  return next;
}

/**
 * Apply a playback/visibility/focus/idle/seek update and keep segment timestamps consistent.
 */
export function applyYouTubeEvent(state, patch = {}, settings = DEFAULT_YT_SETTINGS, nowMs = Date.now()) {
  if (!state) return state;

  // Flush elapsed time BEFORE changing flags or handling seek
  let next = flushYouTubeSegments(state, settings, nowMs);

  // Seeking must NEVER credit or subtract playback time for skipped video positions
  if (patch.type === 'seeking' || patch.type === 'seeked') {
    next.activeSegmentStartedAtMs = null;
    if (typeof patch.currentTime === 'number' && Number.isFinite(patch.currentTime)) {
      next.lastVideoTimeSec = Math.max(0, patch.currentTime);
    }
    if (patch.type === 'seeked' && shouldCountPlayback(next, settings)) {
      next.activeSegmentStartedAtMs = nowMs;
    }
    return next;
  }

  if (patch.videoId !== undefined && patch.videoId !== next.videoId) {
    next.videoId = String(patch.videoId || '');
  }
  if (patch.videoTitle !== undefined && patch.videoTitle) {
    next.videoTitle = String(patch.videoTitle).slice(0, 200);
  }
  if (patch.channelName !== undefined && patch.channelName) {
    next.channelName = String(patch.channelName).slice(0, 120);
  }
  if (patch.subjectId !== undefined) next.subjectId = String(patch.subjectId || '');
  if (patch.isPlaying !== undefined) next.isPlaying = Boolean(patch.isPlaying);
  if (patch.isBuffering !== undefined) next.isBuffering = Boolean(patch.isBuffering);
  if (patch.isEnded !== undefined) {
    next.isEnded = Boolean(patch.isEnded);
    if (next.isEnded) next.isPlaying = false;
  }
  if (patch.isTabVisible !== undefined) next.isTabVisible = Boolean(patch.isTabVisible);
  if (patch.isWindowFocused !== undefined) next.isWindowFocused = Boolean(patch.isWindowFocused);
  if (patch.isBrowserActive !== undefined) next.isBrowserActive = Boolean(patch.isBrowserActive);
  if (typeof patch.playbackRate === 'number' && patch.playbackRate > 0) next.playbackRate = patch.playbackRate;
  if (typeof patch.currentTime === 'number' && Number.isFinite(patch.currentTime)) {
    next.lastVideoTimeSec = Math.max(0, patch.currentTime);
  }

  if (shouldCountPlayback(next, settings)) {
    if (next.activeSegmentStartedAtMs == null) next.activeSegmentStartedAtMs = nowMs;
  } else {
    next.activeSegmentStartedAtMs = null;
  }

  if (shouldCountTabOpen(next)) {
    if (next.tabOpenSegmentStartedAtMs == null) next.tabOpenSegmentStartedAtMs = nowMs;
  } else {
    next.tabOpenSegmentStartedAtMs = null;
  }

  return next;
}

export function getYouTubeStudyMetrics(state, settings = DEFAULT_YT_SETTINGS, nowMs = Date.now()) {
  if (!state) {
    return {
      isCountingPlayback: false,
      blockPlaybackMs: 0,
      totalPlaybackMs: 0,
      tabOpenMs: 0,
      benchmarkMs: 1500_000,
      remainingToBenchmarkMs: 1500_000,
      benchmarkPercent: 0,
      breakRemainingMs: 0,
      breakTargetMs: 0,
    };
  }

  const isCounting = shouldCountPlayback(state, settings) && state.activeSegmentStartedAtMs != null;
  const liveDelta = isCounting ? Math.max(0, nowMs - Number(state.activeSegmentStartedAtMs)) : 0;
  const rawBlockMs = Number(state.accumulatedPlaybackMs || 0) + liveDelta;
  const benchmarkMs = Math.max(60_000, Number(state.benchmarkMs || 1500_000));
  const blockPlaybackMs = state.phase === 'studying' ? Math.min(benchmarkMs, rawBlockMs) : Number(state.accumulatedPlaybackMs || 0);
  const countedLive = Math.max(0, blockPlaybackMs - Number(state.accumulatedPlaybackMs || 0));

  const tabLive = state.tabOpenSegmentStartedAtMs != null
    ? Math.min(3600_000, Math.max(0, nowMs - Number(state.tabOpenSegmentStartedAtMs)))
    : 0;
  const tabOpenMs = Number(state.accumulatedTabOpenMs || 0) + tabLive;

  let breakRemainingMs = 0;
  if (state.phase === 'short_break' || state.phase === 'long_break') {
    const brkLive = state.breakStartedAtMs != null && state.breakPausedAtMs == null
      ? Math.max(0, nowMs - Number(state.breakStartedAtMs))
      : 0;
    const brkElapsed = Number(state.breakAccumulatedMs || 0) + brkLive;
    breakRemainingMs = Math.max(0, Number(state.breakTargetMs || 0) - brkElapsed);
  }

  return {
    isCountingPlayback: isCounting,
    blockPlaybackMs,
    totalPlaybackMs: Number(state.totalPlaybackMs || 0) + countedLive,
    tabOpenMs,
    benchmarkMs,
    remainingToBenchmarkMs: Math.max(0, benchmarkMs - blockPlaybackMs),
    benchmarkPercent: Math.min(100, Math.round((blockPlaybackMs / benchmarkMs) * 100)),
    breakRemainingMs,
    breakTargetMs: Number(state.breakTargetMs || 0),
  };
}

/**
 * Reconcile benchmark attainment and break completion using wall-clock timestamps.
 * Prevents duplicate sessions & duplicate notifications via savedBlockIds & notifiedKeys.
 */
export function reconcileYouTubeStudy(state, settings = DEFAULT_YT_SETTINGS, nowMs = Date.now()) {
  if (!state) return { nextState: null, sessionsToSave: [], notifications: [] };

  let next = flushYouTubeSegments(state, settings, nowMs);
  next.savedBlockIds = [...(next.savedBlockIds || [])];
  next.notifiedKeys = [...(next.notifiedKeys || [])];

  const sessionsToSave = [];
  const notifications = [];

  // 1. Check benchmark completion
  if (next.phase === 'studying' && next.accumulatedPlaybackMs >= next.benchmarkMs) {
    const nextBlockNum = Number(next.completedBlocks || 0) + 1;
    const blockId = `${next.sessionId}_yt_${nextBlockNum}`;

    if (!next.savedBlockIds.includes(blockId)) {
      const durSec = Math.max(1, Math.round(next.benchmarkMs / 1000));
      const tabSec = Math.max(durSec, Math.round(next.accumulatedTabOpenMs / 1000));
      sessionsToSave.push({
        id: blockId,
        title: `${next.videoTitle} (YouTube Block #${nextBlockNum})`,
        subjectId: next.subjectId || '',
        topicId: '',
        mode: 'countdown',
        durationSeconds: durSec,
        plannedSeconds: durSec,
        notes: `YouTube: ${next.channelName} (${next.videoId}) · Playback ${Math.round(durSec / 60)}m / Tab open ${Math.round(tabSec / 60)}m`,
        videoId: next.videoId,
        channelName: next.channelName,
        tabOpenSeconds: tabSec,
      });
      next.savedBlockIds.push(blockId);
    }

    const isLong = (nextBlockNum % next.sessionsBeforeLongBreak) === 0;
    const breakPhase = isLong ? 'long_break' : 'short_break';
    const breakTargetMs = isLong ? next.longBreakMs : next.shortBreakMs;

    next.completedBlocks = nextBlockNum;
    next.accumulatedPlaybackMs = 0;
    next.activeSegmentStartedAtMs = null;

    const notifKey = `yt_bench_${blockId}`;
    if (!next.notifiedKeys.includes(notifKey)) {
      notifications.push({
        key: notifKey,
        title: `Study Benchmark Reached (${Math.round(next.benchmarkMs / 60000)}m)`,
        message: `${next.videoTitle} saved. Time for a ${isLong ? 'long' : 'short'} break!`,
      });
      next.notifiedKeys.push(notifKey);
    }

    if (settings.autoStartBreak !== false) {
      next.phase = breakPhase;
      next.breakStartedAtMs = nowMs;
      next.breakAccumulatedMs = 0;
      next.breakTargetMs = breakTargetMs;
      next.breakPausedAtMs = null;
    } else {
      next.phase = 'break_ready';
      next.breakStartedAtMs = null;
      next.breakAccumulatedMs = 0;
      next.breakTargetMs = breakTargetMs;
      next.breakPausedAtMs = null;
    }
  }

  // 2. Check break countdown completion
  if ((next.phase === 'short_break' || next.phase === 'long_break') && next.breakStartedAtMs != null && next.breakPausedAtMs == null) {
    const brkElapsed = Number(next.breakAccumulatedMs || 0) + Math.max(0, nowMs - Number(next.breakStartedAtMs));
    if (brkElapsed >= Number(next.breakTargetMs || 0)) {
      const brkKey = `yt_brk_done_${next.sessionId}_${next.completedBlocks}`;
      next.phase = 'break_finished';
      next.breakStartedAtMs = null;
      next.breakAccumulatedMs = Number(next.breakTargetMs || 0);
      if (!next.notifiedKeys.includes(brkKey)) {
        notifications.push({
          key: brkKey,
          title: 'Break Finished — Resume Studying',
          message: `Ready to resume "${next.videoTitle}".`,
        });
        next.notifiedKeys.push(brkKey);
      }
    }
  }

  return { nextState: next, sessionsToSave, notifications };
}

export function startBreakNow(state, nowMs = Date.now()) {
  if (!state) return state;
  const isLong = (Number(state.completedBlocks || 1) % Number(state.sessionsBeforeLongBreak || 4)) === 0;
  return {
    ...state,
    phase: isLong ? 'long_break' : 'short_break',
    breakTargetMs: isLong ? state.longBreakMs : state.shortBreakMs,
    breakStartedAtMs: nowMs,
    breakAccumulatedMs: 0,
    breakPausedAtMs: null,
  };
}

export function skipOrResumeFromBreak(state, settings = DEFAULT_YT_SETTINGS, nowMs = Date.now()) {
  if (!state) return state;
  const next = {
    ...state,
    phase: 'studying',
    accumulatedPlaybackMs: 0,
    breakStartedAtMs: null,
    breakAccumulatedMs: 0,
    breakPausedAtMs: null,
    lastEventAtMs: nowMs,
  };
  next.activeSegmentStartedAtMs = shouldCountPlayback(next, settings) ? nowMs : null;
  return next;
}
