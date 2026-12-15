/**
 * Accessible Modal & Confirmation Dialog System.
 */
import { el } from '../utils/helpers.js';
import { createIcon } from './icons.js';

let activeCleanup = null;
let lastFocusedElement = null;

function getFocusableElements(container) {
  return Array.from(
    container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((node) => node.offsetParent !== null || node === document.activeElement);
}

function inferModalVariant({ size, variant, content, footerButtons }) {
  if (['compact', 'sheet', 'fullscreen'].includes(variant)) return variant;
  if (size === 'sm') return 'compact';
  if (content && typeof content.querySelector === 'function') {
    const isFormEl = content.tagName === 'FORM' || Boolean(content.querySelector('form'));
    const fieldCount = content.querySelectorAll('input:not([type="hidden"]), select, textarea').length;
    if (isFormEl || fieldCount >= 2) return 'fullscreen';
  }
  if (size === 'lg') return 'fullscreen';
  if (footerButtons.length > 0 && content?.querySelector?.('.form-group, .form-stack')) {
    return 'fullscreen';
  }
  return 'sheet';
}

export function closeDialog() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  root.replaceChildren();
  root.classList.remove('variant-compact', 'variant-sheet', 'variant-fullscreen');
  root.hidden = true;
  document.body.classList.remove('modal-open');
  document.body.style.overflow = '';
  const shell = document.getElementById('app-shell');
  if (shell) shell.inert = false;
  if (lastFocusedElement && typeof lastFocusedElement.focus === 'function' && document.contains(lastFocusedElement)) {
    lastFocusedElement.focus();
  }
  lastFocusedElement = null;
}

export function openModal({ title, content, footerButtons = [], size = 'md', variant = 'auto', dismissible = true, onClose = null }) {
  const prevFocus = document.activeElement;
  closeDialog();
  lastFocusedElement = prevFocus;
  const root = document.getElementById('modal-root');
  if (!root) return;

  const resolvedVariant = inferModalVariant({ size, variant, content, footerButtons });
  const dragHandle = dismissible && resolvedVariant === 'sheet'
    ? el('div', { className: 'sheet-drag-handle', 'aria-hidden': 'true' })
    : null;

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

  root.classList.add(`variant-${resolvedVariant}`);

  const dialog = el('div', {
    className: `modal-dialog modal-${resolvedVariant} ${size === 'lg' ? 'modal-lg' : ''}`.trim(),
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': title || 'Dialog',
    tabIndex: -1,
  }, [
    dragHandle,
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
      return;
    }
    if (e.key === 'Tab') {
      const focusables = getFocusableElements(dialog);
      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const handleBackdrop = (e) => {
    if (dismissible && e.target === root) {
      closeDialog();
      if (onClose) onClose();
    }
  };

  let touchStartY = 0;
  let touchDeltaY = 0;
  const handleTouchStart = (e) => {
    if (!dismissible || window.innerWidth >= 768) return;
    if (e.touches.length !== 1) return;
    touchStartY = e.touches[0].clientY;
    touchDeltaY = 0;
  };
  const handleTouchMove = (e) => {
    if (!touchStartY || window.innerWidth >= 768) return;
    const dy = e.touches[0].clientY - touchStartY;
    if (dy > 0) {
      touchDeltaY = dy;
      dialog.style.transform = `translateY(${Math.min(dy, 180)}px)`;
    }
  };
  const handleTouchEnd = () => {
    if (!touchStartY) return;
    touchStartY = 0;
    if (touchDeltaY > 90) {
      dialog.style.transform = '';
      closeDialog();
      if (onClose) onClose();
    } else {
      dialog.style.transform = '';
    }
    touchDeltaY = 0;
  };

  document.addEventListener('keydown', handleKeyDown);
  root.addEventListener('click', handleBackdrop);
  if (dragHandle) {
    dragHandle.addEventListener('touchstart', handleTouchStart, { passive: true });
    dragHandle.addEventListener('touchmove', handleTouchMove, { passive: true });
    dragHandle.addEventListener('touchend', handleTouchEnd);
  }
  activeCleanup = () => {
    document.removeEventListener('keydown', handleKeyDown);
    root.removeEventListener('click', handleBackdrop);
    if (dragHandle) {
      dragHandle.removeEventListener('touchstart', handleTouchStart);
      dragHandle.removeEventListener('touchmove', handleTouchMove);
      dragHandle.removeEventListener('touchend', handleTouchEnd);
    }
  };

  const shell = document.getElementById('app-shell');
  if (shell) shell.inert = true;
  document.body.classList.add('modal-open');
  document.body.style.overflow = 'hidden';

  root.replaceChildren(dialog);
  root.hidden = false;

  const focusable = dialog.querySelector('input, select, textarea, button:not([aria-label="Close dialog"])');
  if (focusable) focusable.focus();
  else dialog.focus();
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
      variant: 'compact',
      size: 'sm',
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
