/**
 * Lightweight SVG & WebP Illustration Library for Personal PA 3.0.
 * Theme-aware via CSS custom properties (--accent-primary, --bg-surface-alt, --border-default).
 */

export const ILLUSTRATION_KEYS = [
  'empty-tasks',
  'empty-study',
  'empty-calendar',
  'empty-notifications',
  'project-roadmap',
  'goal-milestone',
  'achievement',
];

export const WEBP_ILLUSTRATIONS = {
  studyFocus: './assets/illustrations/study-focus.webp',
  productivityOverview: './assets/illustrations/productivity-overview.webp',
  achievementTrophy: './assets/illustrations/achievement-trophy.webp',
};

const SVG_TEMPLATES = {
  'empty-tasks': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96" fill="none" aria-hidden="true">
      <rect x="16" y="14" width="96" height="68" rx="14" fill="var(--bg-surface-alt)" stroke="var(--border-default)" stroke-width="1.5"/>
      <rect x="28" y="28" width="22" height="22" rx="7" fill="var(--accent-soft)" stroke="var(--accent-primary)" stroke-width="1.5"/>
      <path d="M34 39l3.5 3.5L45 35" stroke="var(--accent-primary)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="58" y="31" width="42" height="6" rx="3" fill="var(--border-strong)"/>
      <rect x="58" y="42" width="28" height="5" rx="2.5" fill="var(--border-subtle)"/>
      <rect x="28" y="58" width="72" height="10" rx="5" fill="var(--bg-surface)" stroke="var(--border-subtle)"/>
    </svg>`,
  'empty-study': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96" fill="none" aria-hidden="true">
      <rect x="18" y="16" width="92" height="64" rx="14" fill="var(--bg-surface-alt)" stroke="var(--border-default)" stroke-width="1.5"/>
      <path d="M64 30v36" stroke="var(--border-strong)" stroke-width="1.5"/>
      <path d="M34 31c10 0 22 2 30 7v30c-8-4-20-6-30-6V31z" fill="var(--bg-surface)" stroke="var(--accent-primary)" stroke-width="1.5"/>
      <path d="M94 31c-10 0-22 2-30 7v30c8-4 20-6 30-6V31z" fill="var(--bg-surface)" stroke="var(--secondary-brand)" stroke-width="1.5"/>
      <circle cx="96" cy="24" r="6" fill="var(--status-info-bg)" stroke="var(--chart-sky)" stroke-width="1.5"/>
    </svg>`,
  'empty-calendar': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96" fill="none" aria-hidden="true">
      <rect x="20" y="18" width="88" height="62" rx="12" fill="var(--bg-surface-alt)" stroke="var(--border-default)" stroke-width="1.5"/>
      <path d="M20 34h88" stroke="var(--border-default)" stroke-width="1.5"/>
      <rect x="38" y="12" width="6" height="12" rx="3" fill="var(--accent-primary)"/>
      <rect x="84" y="12" width="6" height="12" rx="3" fill="var(--accent-primary)"/>
      <rect x="34" y="44" width="16" height="12" rx="4" fill="var(--accent-soft)" stroke="var(--accent-primary)" stroke-width="1.2"/>
      <rect x="56" y="44" width="16" height="12" rx="4" fill="var(--bg-surface)"/>
      <rect x="78" y="44" width="16" height="12" rx="4" fill="var(--bg-surface)"/>
      <rect x="34" y="61" width="60" height="8" rx="4" fill="var(--border-subtle)"/>
    </svg>`,
  'empty-notifications': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96" fill="none" aria-hidden="true">
      <circle cx="64" cy="48" r="32" fill="var(--bg-surface-alt)" stroke="var(--border-default)" stroke-width="1.5"/>
      <path d="M77 54H51l3-14a10 10 0 0 1 20 0l3 14Z" fill="var(--bg-surface)" stroke="var(--accent-primary)" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M60 58a4 4 0 0 0 8 0" stroke="var(--secondary-brand)" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`,
  'project-roadmap': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96" fill="none" aria-hidden="true">
      <rect x="16" y="16" width="96" height="64" rx="14" fill="var(--bg-surface-alt)" stroke="var(--border-default)" stroke-width="1.5"/>
      <path d="M34 58L54 42L74 52L94 32" stroke="var(--accent-primary)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="34" cy="58" r="4.5" fill="var(--bg-surface)" stroke="var(--accent-primary)" stroke-width="2"/>
      <circle cx="54" cy="42" r="4.5" fill="var(--bg-surface)" stroke="var(--chart-sky)" stroke-width="2"/>
      <circle cx="74" cy="52" r="4.5" fill="var(--bg-surface)" stroke="var(--secondary-brand)" stroke-width="2"/>
      <circle cx="94" cy="32" r="5" fill="var(--accent-primary)"/>
    </svg>`,
  'goal-milestone': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96" fill="none" aria-hidden="true">
      <circle cx="64" cy="48" r="28" fill="var(--bg-surface-alt)" stroke="var(--border-default)" stroke-width="1.5"/>
      <circle cx="64" cy="48" r="18" stroke="var(--accent-primary)" stroke-width="2" stroke-dasharray="5 4"/>
      <circle cx="64" cy="48" r="8" fill="var(--secondary-brand)"/>
    </svg>`,
  achievement: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96" fill="none" aria-hidden="true">
      <circle cx="64" cy="42" r="24" fill="var(--status-warning-bg)" stroke="var(--chart-amber)" stroke-width="1.8"/>
      <path d="M64 28l4.2 8.5 9.4 1.4-6.8 6.6 1.6 9.3L64 49.4l-8.4 4.4 1.6-9.3-6.8-6.6 9.4-1.4L64 28Z" fill="var(--chart-amber)"/>
      <path d="M52 64l-4 18 16-8 16 8-4-18" stroke="var(--accent-primary)" stroke-width="2" stroke-linejoin="round"/>
    </svg>`,
};

export function createIllustrationNode(key, { width = 116, height = 84, className = '' } = {}) {
  const wrap = document.createElement('span');
  wrap.className = `illustration-slot ${className}`.trim();
  wrap.innerHTML = (SVG_TEMPLATES[key] || SVG_TEMPLATES['empty-tasks']).trim();
  const svg = wrap.firstElementChild;
  if (svg) {
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    return svg;
  }
  return wrap;
}

export function createIllustrationImage(type = 'studyFocus', alt = '') {
  const src = WEBP_ILLUSTRATIONS[type] || WEBP_ILLUSTRATIONS.studyFocus;
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.width = 360;
  img.height = 240;
  return img;
}
