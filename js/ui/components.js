/**
 * Shared UI Builders (Empty states, badges, form fields, banners).
 */
import { el } from '../utils/helpers.js';
import { createIcon } from './icons.js';

export function emptyState({ icon = 'fileText', title, description, actionLabel, onAction }) {
  return el('div', { className: 'empty-state' }, [
    el('div', { className: 'empty-state-icon' }, createIcon(icon, 20)),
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
