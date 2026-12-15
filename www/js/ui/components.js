/**
 * Shared UI Builders (Empty states, badges, form fields, banners).
 */
import { el } from '../utils/helpers.js';
import { createIcon } from './icons.js';

export function emptyState({ icon = 'fileText', illustration = null, title, description, actionLabel, onAction }) {
  return el('div', { className: 'empty-state' }, [
    illustration
      ? el('div', { className: 'empty-state-illustration' }, illustration)
      : el('div', { className: 'empty-state-icon' }, createIcon(icon, 20)),
    el('div', { className: 'empty-state-title', textContent: title }),
    description ? el('div', { className: 'empty-state-desc', textContent: description }) : null,
    actionLabel && onAction
      ? el('button', { className: 'btn btn-primary btn-sm', type: 'button', onClick: onAction }, [
          createIcon('plus', 15),
          actionLabel,
        ])
      : null,
  ]);
}

export function loadingSkeleton({ variant = 'list', count = 3 } = {}) {
  const safeCount = Math.max(1, Math.min(8, Number(count) || 3));
  if (variant === 'dashboard') {
    return el('div', { className: 'loading-skeleton-shell', 'aria-busy': 'true', 'aria-label': 'Loading dashboard' }, [
      el('div', { className: 'skeleton skeleton-hero' }),
      el('div', { className: 'skeleton-grid' }, Array.from({ length: 4 }, () => el('div', { className: 'skeleton skeleton-card' }))),
      el('div', { className: 'skeleton-cols' }, [
        el('div', { className: 'skeleton skeleton-panel' }),
        el('div', { className: 'skeleton skeleton-panel' }),
      ]),
    ]);
  }
  if (variant === 'cards') {
    return el('div', { className: 'skeleton-grid', 'aria-busy': 'true', 'aria-label': 'Loading content' },
      Array.from({ length: safeCount }, () => el('div', { className: 'skeleton skeleton-card' }))
    );
  }
  return el('div', { className: 'skeleton-stack', 'aria-busy': 'true', 'aria-label': 'Loading items' }, [
    el('div', { className: 'skeleton skeleton-title' }),
    ...Array.from({ length: safeCount }, () => el('div', { className: 'skeleton skeleton-row' })),
  ]);
}

export function formField({ label, id, inputEl, hint = '', full = false, error = '' }) {
  return el('div', { className: `form-group ${full ? 'full' : ''}` }, [
    label ? el('label', { className: 'form-label', for: id, textContent: label }) : null,
    inputEl,
    hint ? el('span', { className: 'form-hint', textContent: hint }) : null,
    error ? el('span', { className: 'form-error', textContent: error }) : null,
  ]);
}

export function buildSelect(id, options, selectedValue) {
  const select = el('select', { className: 'form-select', id, name: id });
  for (const opt of options) {
    const val = typeof opt === 'object' ? opt.value : opt;
    const label = typeof opt === 'object' ? opt.label : opt;
    const optionEl = el('option', { value: val, textContent: label });
    if (String(val) === String(selectedValue)) optionEl.selected = true;
    select.appendChild(optionEl);
  }
  return select;
}

export function renderSystemBanner({ id, variant = 'info', text, actionLabel, onAction, dismissible = false, onDismiss = null }) {
  const slot = document.getElementById('system-banner-slot');
  if (!slot) return;
  const existing = document.getElementById(id);
  if (existing) existing.remove();

  const banner = el('div', { id, className: `system-banner banner-${variant}` }, [
    el('span', { textContent: text }),
    el('div', { style: 'display:flex;align-items:center;gap:8px;flex-shrink:0;' }, [
      actionLabel && onAction
        ? el('button', { className: 'btn btn-secondary btn-xs', type: 'button', textContent: actionLabel, onClick: onAction })
        : null,
      dismissible
        ? el('button', {
            className: 'icon-btn',
            type: 'button',
            'aria-label': 'Dismiss banner',
            onClick: () => {
              banner.remove();
              if (onDismiss) onDismiss();
            },
          }, createIcon('x', 14))
        : null,
    ]),
  ]);
  slot.appendChild(banner);
}

export function clearSystemBanner(id) {
  const node = document.getElementById(id);
  if (node) node.remove();
}
