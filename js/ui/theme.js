/**
 * Theme & Accent Color Management (Light / Dark / System).
 */
import { createIcon } from './icons.js';

const THEME_KEY = 'ppa_theme';
const ACCENT_KEY = 'ppa_accent';

class ThemeManager {
  constructor() {
    this.preference = this.getStoredTheme();
    this.accent = this.getStoredAccent();
    this.mediaQuery = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  }

  getStoredTheme() {
    try {
      const val = localStorage.getItem(THEME_KEY);
      return ['light', 'dark', 'system'].includes(val) ? val : 'system';
    } catch {
      return 'system';
    }
  }

  getStoredAccent() {
    try {
      return localStorage.getItem(ACCENT_KEY) || 'indigo';
    } catch {
      return 'indigo';
    }
  }

  resolveTheme(pref = this.preference) {
    if (pref === 'system') {
      return this.mediaQuery && this.mediaQuery.matches ? 'dark' : 'light';
    }
    return pref;
  }

  applyTheme(pref = this.preference) {
    this.preference = ['light', 'dark', 'system'].includes(pref) ? pref : 'system';
    const resolved = this.resolveTheme(this.preference);
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.setAttribute('data-theme-pref', this.preference);
    document.querySelectorAll('meta[name="theme-color"]').forEach((metaTheme) => {
      metaTheme.setAttribute('content', resolved === 'dark' ? '#0B1120' : '#F6F7FB');
    });
    const appleStatus = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatus) {
      appleStatus.setAttribute('content', resolved === 'dark' ? 'black-translucent' : 'default');
    }
    try {
      localStorage.setItem(THEME_KEY, this.preference);
    } catch {
      // ignore
    }
    this.updateThemeUI();
    window.dispatchEvent(new CustomEvent('theme:changed', { detail: { preference: this.preference, resolved } }));
  }

  applyAccent(accent = this.accent) {
    this.accent = accent || 'indigo';
    document.documentElement.setAttribute('data-accent', this.accent);
    try {
      localStorage.setItem(ACCENT_KEY, this.accent);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('theme:changed', { detail: { accent: this.accent, resolved: this.resolveTheme() } }));
  }

  updateThemeUI() {
    const iconHolder = document.getElementById('theme-toggle-icon');
    if (iconHolder) {
      const iconName = this.preference === 'dark' ? 'moon' : this.preference === 'light' ? 'sun' : 'monitor';
      iconHolder.replaceChildren(createIcon(iconName, 16));
    }
    document.querySelectorAll('[data-theme-option]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeOption === this.preference);
    });
  }

  init() {
    this.applyTheme(this.preference);
    this.applyAccent(this.accent);
    if (this.mediaQuery) {
      const handler = () => {
        if (this.preference === 'system') {
          this.applyTheme('system');
        }
      };
      if (typeof this.mediaQuery.addEventListener === 'function') {
        this.mediaQuery.addEventListener('change', handler);
      }
    }
  }
}

export const themeManager = new ThemeManager();
