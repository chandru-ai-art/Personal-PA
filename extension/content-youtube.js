/**
 * YouTube Study Mode Content Script
 * - Handles YouTube SPA navigation (yt-navigate-finish / popstate) and <video> element replacement
 * - Tracks play, pause, buffering (waiting/stalled), seeking/seeked, ended, ratechange & visibility
 * - Never collects passwords, comments, or unrelated browsing data
 */
(() => {
  let boundVideo = null;
  let lastVideoId = '';
  let isBuffering = false;
  let observer = null;
  let rebindTimer = null;

  function getWatchVideoId() {
    try {
      const u = new URL(window.location.href);
      if (u.pathname.startsWith('/watch')) {
        const v = u.searchParams.get('v') || '';
        return /^[a-zA-Z0-9_-]{6,20}$/.test(v) ? v : '';
      }
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] === 'shorts' || parts[0] === 'live') {
        return /^[a-zA-Z0-9_-]{6,20}$/.test(parts[1] || '') ? parts[1] : '';
      }
    } catch {
      // ignore
    }
    return '';
  }

  function extractVideoMeta() {
    const titleEl = document.querySelector('ytd-watch-metadata h1 yt-formatted-string, h1.ytd-video-primary-info-renderer');
    const channelEl = document.querySelector('ytd-watch-metadata #channel-name a, #owner #channel-name a, ytd-channel-name a');
    const rawTitle = titleEl?.textContent?.trim() || document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/i, '').trim();
    const channelName = channelEl?.textContent?.trim() || 'YouTube';
    return {
      videoId: getWatchVideoId(),
      videoTitle: rawTitle || 'YouTube Video',
      channelName,
    };
  }

  function sendYtEvent(type, extra = {}) {
    const meta = extractVideoMeta();
    if (!meta.videoId) return;
    chrome.runtime.sendMessage({
      type: 'YT_PLAYBACK_EVENT',
      event: {
        type,
        videoId: meta.videoId,
        videoTitle: meta.videoTitle,
        channelName: meta.channelName,
        isTabVisible: document.visibilityState === 'visible',
        isPlaying: boundVideo ? (!boundVideo.paused && !boundVideo.ended) : false,
        isBuffering,
        isEnded: boundVideo ? boundVideo.ended : false,
        playbackRate: boundVideo ? boundVideo.playbackRate : 1,
        currentTime: boundVideo ? boundVideo.currentTime : 0,
        ...extra,
      },
    }).catch(() => {});
  }

  const onPlay = () => { isBuffering = false; sendYtEvent('play', { isPlaying: true, isBuffering: false }); };
  const onPlaying = () => { isBuffering = false; sendYtEvent('playing', { isPlaying: true, isBuffering: false }); };
  const onPause = () => { isBuffering = false; sendYtEvent('pause', { isPlaying: false, isBuffering: false }); };
  const onWaiting = () => { isBuffering = true; sendYtEvent('waiting', { isBuffering: true }); };
  const onStalled = () => { isBuffering = true; sendYtEvent('stalled', { isBuffering: true }); };
  const onSeeking = () => { sendYtEvent('seeking'); };
  const onSeeked = () => { sendYtEvent('seeked'); };
  const onEnded = () => { isBuffering = false; sendYtEvent('ended', { isPlaying: false, isEnded: true }); };
  const onRateChange = () => { sendYtEvent('ratechange'); };

  function detachVideo() {
    if (!boundVideo) return;
    boundVideo.removeEventListener('play', onPlay);
    boundVideo.removeEventListener('playing', onPlaying);
    boundVideo.removeEventListener('pause', onPause);
    boundVideo.removeEventListener('waiting', onWaiting);
    boundVideo.removeEventListener('stalled', onStalled);
    boundVideo.removeEventListener('seeking', onSeeking);
    boundVideo.removeEventListener('seeked', onSeeked);
    boundVideo.removeEventListener('ended', onEnded);
    boundVideo.removeEventListener('ratechange', onRateChange);
    boundVideo = null;
  }

  function bindVideoElement() {
    const videoId = getWatchVideoId();
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');

    if (!videoId || !video) {
      if (lastVideoId && !videoId) {
        lastVideoId = '';
        detachVideo();
        chrome.runtime.sendMessage({ type: 'YT_LEFT_VIDEO' }).catch(() => {});
      }
      return;
    }

    if (video === boundVideo && videoId === lastVideoId) return;

    detachVideo();
    boundVideo = video;
    lastVideoId = videoId;
    isBuffering = video.readyState < 3 && !video.paused;

    video.addEventListener('play', onPlay);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('stalled', onStalled);
    video.addEventListener('seeking', onSeeking);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('ended', onEnded);
    video.addEventListener('ratechange', onRateChange);

    sendYtEvent('video_bound');
  }

  function scheduleRebind() {
    if (rebindTimer) clearTimeout(rebindTimer);
    rebindTimer = setTimeout(bindVideoElement, 250);
  }

  document.addEventListener('visibilitychange', () => {
    if (boundVideo && getWatchVideoId()) {
      sendYtEvent('visibility');
    }
  });

  window.addEventListener('yt-navigate-finish', scheduleRebind);
  window.addEventListener('yt-page-data-updated', scheduleRebind);
  window.addEventListener('popstate', scheduleRebind);

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'YT_RESUME_PLAYBACK' && boundVideo && boundVideo.paused) {
      boundVideo.play().catch(() => {});
    } else if (msg?.type === 'YT_PAUSE_PLAYBACK' && boundVideo && !boundVideo.paused) {
      boundVideo.pause();
    }
  });

  if (document.body) {
    observer = new MutationObserver(() => {
      const currentVideo = document.querySelector('video.html5-main-video') || document.querySelector('video');
      if (currentVideo !== boundVideo || getWatchVideoId() !== lastVideoId) {
        scheduleRebind();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  bindVideoElement();
})();
