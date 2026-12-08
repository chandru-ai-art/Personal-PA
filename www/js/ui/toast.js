/**
 * Non-blocking Toast Notification System.
 */
import { el } from '../utils/helpers.js';
import { createIcon } from './icons.js';

export function showToast({ title, message = '', type = 'info', duration = 3600 } = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const iconMap = {
    success: 'check',
    warning: 'alertTriangle',
    error: 'alertTriangle',
    info: 'bell',
  };

  const closeBtn = el('button', {
    className: 'icon-btn',
    type: 'button',
    'aria-label': 'Dismiss notification',
    onClick: () => dismiss(),
  }, createIcon('x', 14));

  const toast = el('div', { className: `toast toast-${type}`, role: 'status' }, [
    el('span', { className: 'toast-icon' }, createIcon(iconMap[type] || 'bell', 16)),
    el('div', { className: 'toast-body' }, [
      el('div', { className: 'toast-title', textContent: title || 'Notice' }),
      message ? el('div', { className: 'toast-message', textContent: message }) : null,
    ]),
    closeBtn,
  ]);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.remove();
  };

  container.appendChild(toast);
  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
}
