/**
 * Native Platform Bridge (Capacitor Android + Web fallback).
 * Uses window.Capacitor.Plugins when running inside Capacitor Android,
 * with zero bundler or npm import requirements for GitHub Pages web.
 */

export function isNativePlatform() {
  return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

export function getPlatform() {
  if (window.Capacitor && typeof window.Capacitor.getPlatform === 'function') {
    return window.Capacitor.getPlatform();
  }
  return 'web';
}

function getPlugin(name) {
  return window.Capacitor?.Plugins?.[name] || null;
}

export async function initNativeShell({ onBackButton, onAppResume } = {}) {
  if (!isNativePlatform()) return;

  const StatusBar = getPlugin('StatusBar');
  if (StatusBar) {
    const syncStatusBar = async () => {
      try {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        await StatusBar.setStyle({ style: isDark ? 'DARK' : 'LIGHT' });
        await StatusBar.setBackgroundColor({ color: isDark ? '#0B1120' : '#F6F7FB' });
      } catch {
        // ignore if unsupported
      }
    };
    await syncStatusBar();
    window.addEventListener('theme:changed', syncStatusBar);
  }

  const Keyboard = getPlugin('Keyboard');
  if (Keyboard && typeof Keyboard.addListener === 'function') {
    Keyboard.addListener('keyboardWillShow', () => document.body.classList.add('keyboard-open'));
    Keyboard.addListener('keyboardWillHide', () => document.body.classList.remove('keyboard-open'));
  }

  const App = getPlugin('App');
  if (App && typeof App.addListener === 'function') {
    App.addListener('backButton', ({ canGoBack }) => {
      if (typeof onBackButton === 'function' && onBackButton({ canGoBack })) {
        return;
      }
      if (canGoBack) {
        window.history.back();
      } else {
        App.exitApp();
      }
    });
    App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        window.dispatchEvent(new CustomEvent('app:resumed'));
        if (typeof onAppResume === 'function') {
          onAppResume();
        }
      }
    });
  }
}

export async function shareOrSaveFile({ filename, base64Data, textData, mimeType = 'application/octet-stream' }) {
  if (!isNativePlatform()) return false;
  const Filesystem = getPlugin('Filesystem');
  const Share = getPlugin('Share');
  if (!Filesystem || !Share) return false;

  const data = base64Data || btoa(unescape(encodeURIComponent(textData || '')));
  const result = await Filesystem.writeFile({
    path: filename,
    data,
    directory: 'CACHE',
  });

  await Share.share({
    title: filename,
    url: result.uri,
    dialogTitle: `Share ${filename}`,
  });
  return true;
}

export async function openExternalUrl(url) {
  const Browser = getPlugin('Browser');
  if (isNativePlatform() && Browser) {
    await Browser.open({ url });
    return true;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}

export async function triggerHaptic(style = 'LIGHT') {
  if (!isNativePlatform()) return false;
  const Haptics = getPlugin('Haptics');
  if (!Haptics) return false;
  try {
    if (style === 'SUCCESS' || style === 'WARNING' || style === 'ERROR') {
      if (typeof Haptics.notification === 'function') {
        await Haptics.notification({ type: style });
        return true;
      }
    } else if (typeof Haptics.impact === 'function') {
      await Haptics.impact({ style });
      return true;
    }
  } catch {
    // ignore unsupported haptic calls
  }
  return false;
}
