/**
 * Accessible Modal & Confirmation Dialog System.
 */
import { el } from '../utils/helpers.js';
import { createIcon } from './icons.js';

let activeCleanup = null;

export function closeDialog() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  root.replaceChildren();
  root.hidden = true;
}

export function openModal({ title, content, footerButtons = [], size = 'md', dismissible = true, onClose = null }) {
  closeDialog();
  const root = document.getElementById('modal-root');
  if (!root) return;

  const closeBtn = dismissible
    ? el('button', {
        className: 'icon-btn',
        type: 'button',
        'aria-label': 'Close dialog',
        onClick: () => {
          closeDialog();
          if (onClose) onClose();
        },
      }, createIcon('x', 16))
    : null;

  const dialog = el('div', {
    className: `modal-dialog ${size === 'lg' ? 'modal-lg' : ''}`,
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': title || 'Dialog',
  }, [
    el('div', { className: 'modal-header' }, [
      el('h2', { className: 'modal-title', textContent: title || '' }),
      closeBtn,
    ]),
    el('div', { className: 'modal-body' }, content),
    footerButtons.length > 0
      ? el('div', { className: 'modal-footer' }, footerButtons)
      : null,
  ]);

  const handleKeyDown = (e) => {
    if (dismissible && e.key === 'Escape') {
      closeDialog();
      if (onClose) onClose();
    }
  };

  const handleBackdrop = (e) => {
    if (dismissible && e.target === root) {
      closeDialog();
      if (onClose) onClose();
    }
  };

  document.addEventListener('keydown', handleKeyDown);
  root.addEventListener('click', handleBackdrop);
  activeCleanup = () => {
    document.removeEventListener('keydown', handleKeyDown);
    root.removeEventListener('click', handleBackdrop);
  };

  root.replaceChildren(dialog);
  root.hidden = false;

  const focusable = dialog.querySelector('input, select, textarea, button:not([aria-label="Close dialog"])');
  if (focusable) focusable.focus();
}

export function confirmDialog({
  title = 'Confirm Action',
  message = 'Are you sure you want to continue?',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      closeDialog();
      resolve(val);
    };

    const body = el('p', {
      style: 'color: var(--text-secondary); font-size: var(--text-sm); line-height: 1.6;',
      textContent: message,
    });

    openModal({
      title,
      content: body,
      onClose: () => finish(false),
      footerButtons: [
        el('button', {
          className: 'btn btn-secondary',
          type: 'button',
          textContent: cancelLabel,
          onClick: () => finish(false),
        }),
        el('button', {
          className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
          type: 'button',
          textContent: confirmLabel,
          onClick: () => finish(true),
        }),
      ],
    });
  });
}
