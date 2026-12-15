/**
 * Study Companion — Study Activity Logs View & CRUD
 * Displays and manages learning website / YouTube / manual activity logs
 * stored in COLLECTIONS.STUDY_ACTIVITY_LOGS (synced with Chrome extension & Google Sheets).
 */
import { COLLECTIONS } from '../../utils/constants.js';
import { storage } from '../../database/storage-service.js';
import { extensionBridge } from '../../services/extension-bridge.js';
import { isNativePlatform } from '../../platform/native-bridge.js';
import { el } from '../../utils/helpers.js';
import { formatDateDisplay, todayDateStr } from '../../utils/dates.js';
import { isValidDateStr, isValidTimeStr } from '../../utils/validation.js';
import { formatDurationShort } from '../time-tracker.js';
import { createIcon } from '../../ui/icons.js';
import { buildSelect, emptyState, formField } from '../../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../../ui/dialogs.js';
import { showToast } from '../../ui/toast.js';

const activityState = {
  search: '',
  source: 'all',
  subjectId: 'all',
};

const ACTIVITY_SOURCES = ['manual', 'web', 'youtube'];

export function validateStudyActivityInput({ title, date, startTime, durationMinutes, source }) {
  if (!String(title || '').trim()) {
    return { valid: false, error: 'Activity title is required.' };
  }
  if (!isValidDateStr(date)) {
    return { valid: false, error: 'Valid date (YYYY-MM-DD) is required.' };
  }
  if (startTime && !isValidTimeStr(startTime)) {
    return { valid: false, error: 'Start time must be in HH:MM format.' };
  }
  const mins = Number(durationMinutes);
  if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
    return { valid: false, error: 'Duration must be between 1 and 1,440 minutes.' };
  }
  if (source && !ACTIVITY_SOURCES.includes(source)) {
    return { valid: false, error: 'Invalid activity source.' };
  }
  return { valid: true, error: '' };
}

export async function openStudyActivityModal(existing = null, { subjects = [], onSaved = null } = {}) {
  const titleInput = el('input', {
    className: 'form-control',
    id: 'study-act-title',
    type: 'text',
    value: existing?.title || '',
    placeholder: 'e.g., MDN Async/Await Guide or MIT OCW Lecture 5',
    required: true,
  });
  const sourceSelect = buildSelect(
    'study-act-source',
    [
      { value: 'manual', label: 'Manual Entry' },
      { value: 'web', label: 'Learning Website' },
      { value: 'youtube', label: 'YouTube Study' },
    ],
    existing?.source || 'manual'
  );
  const subjSelect = buildSelect(
    'study-act-subj',
    [{ value: '', label: 'General / Unassigned' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    existing?.subjectId || ''
  );
  const domainInput = el('input', {
    className: 'form-control',
    id: 'study-act-domain',
    type: 'text',
    value: existing?.domain || '',
    placeholder: 'e.g., developer.mozilla.org or youtube.com',
  });
  const categoryInput = el('input', {
    className: 'form-control',
    id: 'study-act-category',
    type: 'text',
    value: existing?.channelOrCategory || '',
    placeholder: 'e.g., Documentation, MIT OCW, Course',
  });
  const urlInput = el('input', {
    className: 'form-control',
    id: 'study-act-url',
    type: 'text',
    value: existing?.urlOrVideoId || '',
    placeholder: 'Optional URL or YouTube video ID',
  });
  const dateInput = el('input', {
    className: 'form-control',
    id: 'study-act-date',
    type: 'date',
    value: existing?.date || todayDateStr(),
  });
  const startTimeInput = el('input', {
    className: 'form-control',
    id: 'study-act-time',
    type: 'time',
    value: existing?.startTime || '',
  });
  const minsInput = el('input', {
    className: 'form-control',
    id: 'study-act-mins',
    type: 'number',
    min: '1',
    max: '1440',
    value: String(existing ? Math.max(1, Math.round((existing.durationSeconds || 60) / 60)) : 30),
  });
  const productiveCheck = el('input', {
    id: 'study-act-productive',
    type: 'checkbox',
    className: 'ppa-checkbox',
    checked: existing ? existing.productive !== false : true,
  });
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', novalidate: true }, [
    formField({ label: 'Activity Title *', id: 'study-act-title', inputEl: titleInput, full: true }),
    formField({ label: 'Source', id: 'study-act-source', inputEl: sourceSelect }),
    formField({ label: 'Subject', id: 'study-act-subj', inputEl: subjSelect }),
    formField({ label: 'Domain / Platform', id: 'study-act-domain', inputEl: domainInput }),
    formField({ label: 'Category / Channel', id: 'study-act-category', inputEl: categoryInput }),
    formField({ label: 'Date *', id: 'study-act-date', inputEl: dateInput }),
    formField({ label: 'Start Time (Optional)', id: 'study-act-time', inputEl: startTimeInput }),
    formField({ label: 'Duration (minutes) *', id: 'study-act-mins', inputEl: minsInput }),
    formField({ label: 'URL or Video ID', id: 'study-act-url', inputEl: urlInput }),
    el('div', { className: 'form-group full' }, [
      el('label', { className: 'checkbox-wrap', for: 'study-act-productive' }, [
        productiveCheck,
        document.createTextNode('Count as productive learning activity'),
      ]),
    ]),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const submitBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    textContent: existing ? 'Save Activity' : 'Log Activity',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        const rawMins = minsInput.value.trim();
        const mins = rawMins === '' ? NaN : Number(rawMins);
        const check = validateStudyActivityInput({
          title: titleInput.value,
          date: dateInput.value,
          startTime: startTimeInput.value,
          durationMinutes: mins,
          source: sourceSelect.value,
        });
        if (!check.valid) {
          errorBox.textContent = check.error;
          errorBox.hidden = false;
          return;
        }
        const payload = {
          title: titleInput.value.trim(),
          source: sourceSelect.value,
          subjectId: subjSelect.value,
          domain: domainInput.value.trim() || (sourceSelect.value === 'youtube' ? 'youtube.com' : ''),
          channelOrCategory: categoryInput.value.trim() || 'Custom Learning',
          urlOrVideoId: urlInput.value.trim(),
          date: dateInput.value,
          startTime: startTimeInput.value,
          durationSeconds: Math.round(mins * 60),
          productive: productiveCheck.checked,
          status: 'logged',
        };
        if (existing) {
          await storage.update(COLLECTIONS.STUDY_ACTIVITY_LOGS, existing.id, payload);
          showToast({ title: 'Study activity updated', message: payload.title, type: 'success' });
        } else {
          await storage.create(COLLECTIONS.STUDY_ACTIVITY_LOGS, payload);
          showToast({ title: 'Study activity logged', message: payload.title, type: 'success' });
        }
        closeDialog();
        if (onSaved) onSaved();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    },
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitBtn.click();
  });

  openModal({
    title: existing ? 'Edit Study Activity' : 'Log Study Activity',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel', onClick: closeDialog }),
      submitBtn,
    ],
  });
}

export async function renderStudyActivityView(container, data, rerender) {
  const { subjects = [] } = data;
  const activityLogs = await storage.getAll(COLLECTIONS.STUDY_ACTIVITY_LOGS);
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  if (activityState.subjectId !== 'all' && !subjectMap.has(activityState.subjectId)) {
    activityState.subjectId = 'all';
  }

  const totalSec = activityLogs.reduce((sum, a) => sum + Number(a.durationSeconds || 0), 0);
  const productiveCount = activityLogs.filter((a) => a.productive !== false).length;

  const toolbar = el('div', { className: 'study-section-toolbar' }, [
    el('div', { className: 'study-section-heading' }, [
      el('h3', { textContent: 'Study Activity Logs' }),
      el('p', {
        textContent: `${activityLogs.length} entries (${productiveCount} productive · ${formatDurationShort(totalSec)} total) from Chrome extension & manual logs.`,
      }),
    ]),
    el('div', { className: 'module-actions' }, [
      !isNativePlatform()
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            onClick: async () => {
              try {
                extensionBridge.requestSync();
                await extensionBridge.pushSubjectsToExtension();
                if (extensionBridge.connected) {
                  showToast({ title: 'Extension sync requested', type: 'success' });
                } else {
                  showToast({
                    title: 'Extension not detected',
                    message: 'Load the unpacked /extension in Chrome to auto-sync learning websites.',
                    type: 'warning',
                  });
                }
              } catch (err) {
                showToast({ title: 'Extension sync failed', message: err.message, type: 'error' });
              }
            },
          }, [createIcon('refresh', 14), document.createTextNode(' Sync Extension')])
        : null,
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: () => openStudyActivityModal(null, { subjects, onSaved: rerender }),
      }, [createIcon('plus', 14), document.createTextNode(' Log Activity')]),
    ].filter(Boolean)),
  ]);

  const searchInput = el('input', {
    className: 'form-control',
    type: 'search',
    value: activityState.search,
    placeholder: 'Search domains, videos, categories...',
    'aria-label': 'Search study activity',
  });
  searchInput.addEventListener('input', () => {
    activityState.search = searchInput.value;
    renderRows();
  });

  const sourceFilter = buildSelect(
    'act-source-filter',
    [
      { value: 'all', label: 'All Sources' },
      { value: 'web', label: 'Web' },
      { value: 'youtube', label: 'YouTube' },
      { value: 'manual', label: 'Manual' },
    ],
    activityState.source
  );
  sourceFilter.addEventListener('change', () => {
    activityState.source = sourceFilter.value;
    renderRows();
  });

  const subjFilter = buildSelect(
    'act-subj-filter',
    [{ value: 'all', label: 'All Subjects' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    activityState.subjectId
  );
  subjFilter.addEventListener('change', () => {
    activityState.subjectId = subjFilter.value;
    renderRows();
  });

  const filterBar = el('div', { className: 'filter-bar' }, [
    el('div', { className: 'filter-search' }, [
      el('span', { className: 'filter-search-icon' }, [createIcon('search', 15)]),
      searchInput,
    ]),
    sourceFilter,
    subjFilter,
  ]);

  const listWrap = el('div', { className: 'record-list' });

  const renderRows = () => {
    const q = activityState.search.trim().toLowerCase();
    const filtered = [...activityLogs]
      .filter((a) => {
        if (activityState.source !== 'all' && a.source !== activityState.source) return false;
        if (activityState.subjectId !== 'all' && a.subjectId !== activityState.subjectId) return false;
        if (q) {
          const subjTitle = subjectMap.get(a.subjectId)?.title || '';
          const hay = `${a.title} ${a.domain || ''} ${a.channelOrCategory || ''} ${a.urlOrVideoId || ''} ${subjTitle}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        (b.date || '').localeCompare(a.date || '') ||
        (b.startTime || '').localeCompare(a.startTime || '') ||
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );

    if (filtered.length === 0) {
      listWrap.replaceChildren(
        emptyState({
          icon: 'cloud',
          title: 'No study activity logs yet',
          description: 'Log learning sessions manually or sync permitted study sites from the Chrome extension.',
          actionLabel: 'Log Activity',
          onAction: () => openStudyActivityModal(null, { subjects, onSaved: rerender }),
        })
      );
      return;
    }

    listWrap.replaceChildren(
      ...filtered.map((a) => {
        const subj = subjectMap.get(a.subjectId);
        return el('div', { className: 'record-row' }, [
          el('div', { className: 'record-main' }, [
            el('div', { className: 'study-topic-title-line' }, [
              subj ? el('span', { className: 'study-color-dot', style: `background:${subj.color || 'var(--accent-primary)'}` }) : null,
              el('span', { className: 'record-title', textContent: a.title || a.domain || 'Study Activity' }),
              el('span', { className: 'badge badge-info', textContent: formatDurationShort(a.durationSeconds) }),
              el('span', { className: 'badge badge-neutral', textContent: a.source || 'web' }),
              a.productive === false ? el('span', { className: 'badge badge-warning', textContent: 'Non-productive' }) : null,
            ].filter(Boolean)),
            el('div', { className: 'record-meta' }, [
              el('span', { textContent: formatDateDisplay(a.date) }),
              a.startTime ? el('span', { textContent: a.startTime }) : null,
              a.domain ? el('span', { textContent: a.domain }) : null,
              a.channelOrCategory ? el('span', { textContent: a.channelOrCategory }) : null,
              subj ? el('span', { textContent: subj.title }) : null,
            ].filter(Boolean)),
          ]),
          el('div', { className: 'record-actions' }, [
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Edit ${a.title}`,
              onClick: () => openStudyActivityModal(a, { subjects, onSaved: rerender }),
            }, [createIcon('edit', 14)]),
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Delete ${a.title}`,
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Delete Activity Log?',
                  message: `Delete "${a.title || a.domain}"?`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (!ok) return;
                try {
                  await storage.remove(COLLECTIONS.STUDY_ACTIVITY_LOGS, a.id);
                  showToast({ title: 'Study activity deleted', message: a.title || a.domain, type: 'info' });
                  rerender();
                } catch (err) {
                  showToast({ title: 'Delete failed', message: err.message, type: 'error' });
                }
              },
            }, [createIcon('trash', 14)]),
          ]),
        ]);
      })
    );
  };

  renderRows();
  container.replaceChildren(toolbar, filterBar, listWrap);
}
