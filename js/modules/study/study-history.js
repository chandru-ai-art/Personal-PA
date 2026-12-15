/**
 * Study Companion — Study History & Manual Session Logger
 */
import { COLLECTIONS, STUDY_SESSION_MODES } from '../../utils/constants.js';
import { storage } from '../../database/storage-service.js';
import { studyService } from '../../services/study-service.js';
import { el } from '../../utils/helpers.js';
import { formatDateDisplay, todayDateStr } from '../../utils/dates.js';
import { isValidDateStr } from '../../utils/validation.js';
import { formatDurationShort } from '../time-tracker.js';
import { createIcon } from '../../ui/icons.js';
import { buildSelect, emptyState, formField } from '../../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../../ui/dialogs.js';
import { showToast } from '../../ui/toast.js';

const historyState = {
  search: '',
  subjectId: 'all',
  mode: 'all',
};

export function validateStudySessionFormInput({ title, date, durationMinutes }) {
  if (!String(title || '').trim()) {
    return { valid: false, error: 'Session title is required.' };
  }
  if (!isValidDateStr(date)) {
    return { valid: false, error: 'Valid date (YYYY-MM-DD) is required.' };
  }
  const mins = Number(durationMinutes);
  if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
    return { valid: false, error: 'Duration must be between 1 and 1,440 minutes.' };
  }
  return { valid: true, error: '' };
}

export async function openStudySessionModal(existing = null, { subjects = [], topics = [], onSaved = null } = {}) {
  const titleInput = el('input', {
    className: 'form-control',
    id: 'study-sess-title',
    type: 'text',
    value: existing?.title || '',
    placeholder: 'e.g., Chapter 4 Review & Practice',
    required: true,
  });
  const subjSelect = buildSelect(
    'study-sess-subj',
    [{ value: '', label: 'General / Unassigned' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    existing?.subjectId || ''
  );

  const topicSelect = el('select', { className: 'form-select', id: 'study-sess-topic' });
  const populateTopics = (subjId, selectedTopicId = '') => {
    const filtered = subjId ? topics.filter((t) => t.subjectId === subjId) : topics;
    topicSelect.replaceChildren(
      el('option', { value: '', textContent: 'None' }),
      ...filtered.map((t) => el('option', { value: t.id, textContent: t.title }))
    );
    topicSelect.value = selectedTopicId || '';
  };
  populateTopics(subjSelect.value, existing?.topicId || '');
  subjSelect.addEventListener('change', () => populateTopics(subjSelect.value, ''));

  const dateInput = el('input', {
    className: 'form-control',
    id: 'study-sess-date',
    type: 'date',
    value: existing?.date || todayDateStr(),
  });
  const minsInput = el('input', {
    className: 'form-control',
    id: 'study-sess-mins',
    type: 'number',
    min: '1',
    max: '1440',
    value: String(existing ? Math.max(1, Math.round((existing.durationSeconds || 60) / 60)) : 45),
  });
  const modeSelect = buildSelect('study-sess-mode', STUDY_SESSION_MODES, existing?.mode || 'manual');
  const notesInput = el('textarea', {
    className: 'form-textarea',
    id: 'study-sess-notes',
    placeholder: 'What did you cover or accomplish?',
  });
  notesInput.value = existing?.notes || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', novalidate: true }, [
    formField({ label: 'Session Title *', id: 'study-sess-title', inputEl: titleInput, full: true }),
    formField({ label: 'Subject', id: 'study-sess-subj', inputEl: subjSelect }),
    formField({ label: 'Topic (Optional)', id: 'study-sess-topic', inputEl: topicSelect }),
    formField({ label: 'Date *', id: 'study-sess-date', inputEl: dateInput }),
    formField({ label: 'Duration (minutes) *', id: 'study-sess-mins', inputEl: minsInput }),
    formField({ label: 'Mode', id: 'study-sess-mode', inputEl: modeSelect, full: true }),
    formField({ label: 'Notes', id: 'study-sess-notes', inputEl: notesInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const submitBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    textContent: existing ? 'Save Session' : 'Log Study Session',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        const rawMins = minsInput.value.trim();
        const mins = rawMins === '' ? NaN : Number(rawMins);
        const check = validateStudySessionFormInput({
          title: titleInput.value,
          date: dateInput.value,
          durationMinutes: mins,
        });
        if (!check.valid) {
          errorBox.textContent = check.error;
          errorBox.hidden = false;
          return;
        }
        const durSec = Math.round(mins * 60);
        const payload = {
          title: titleInput.value.trim(),
          subjectId: subjSelect.value,
          topicId: topicSelect.value,
          date: dateInput.value,
          durationSeconds: durSec,
          mode: modeSelect.value,
          notes: notesInput.value,
        };
        if (existing) {
          await storage.update(COLLECTIONS.STUDY_SESSIONS, existing.id, payload);
          showToast({ title: 'Study session updated', message: payload.title, type: 'success' });
        } else {
          await studyService.logStudySession(payload);
          showToast({ title: 'Study session logged', message: payload.title, type: 'success' });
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
    title: existing ? 'Edit Study Session' : 'Log Study Session',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel', onClick: closeDialog }),
      submitBtn,
    ],
  });
}

export function renderHistoryView(container, data, rerender) {
  const { sessions, subjects, topics } = data;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const topicMap = new Map(topics.map((t) => [t.id, t]));
  if (historyState.subjectId !== 'all' && !subjectMap.has(historyState.subjectId)) {
    historyState.subjectId = 'all';
  }

  const toolbar = el('div', { className: 'study-section-toolbar' }, [
    el('div', { className: 'study-section-heading' }, [
      el('h3', { textContent: 'Study History' }),
      el('p', { textContent: 'Review past study sessions, filter by subject, or log offline study time.' }),
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      onClick: () => openStudySessionModal(null, { subjects, topics, onSaved: rerender }),
    }, [createIcon('plus', 14), document.createTextNode(' Log Session')]),
  ]);

  const searchInput = el('input', {
    className: 'form-control',
    type: 'search',
    value: historyState.search,
    placeholder: 'Search study sessions...',
    'aria-label': 'Search study sessions',
  });
  searchInput.addEventListener('input', () => {
    historyState.search = searchInput.value;
    renderRows();
  });

  const subjFilter = buildSelect(
    'hist-subj-filter',
    [{ value: 'all', label: 'All Subjects' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    historyState.subjectId
  );
  subjFilter.addEventListener('change', () => {
    historyState.subjectId = subjFilter.value;
    renderRows();
  });

  const modeFilter = buildSelect(
    'hist-mode-filter',
    [{ value: 'all', label: 'All Modes' }, ...STUDY_SESSION_MODES.map((m) => ({ value: m, label: m }))],
    historyState.mode
  );
  modeFilter.addEventListener('change', () => {
    historyState.mode = modeFilter.value;
    renderRows();
  });

  const filterBar = el('div', { className: 'filter-bar' }, [
    el('div', { className: 'filter-search' }, [
      el('span', { className: 'filter-search-icon' }, [createIcon('search', 15)]),
      searchInput,
    ]),
    subjFilter,
    modeFilter,
  ]);

  const listWrap = el('div', { className: 'record-list' });

  const renderRows = () => {
    const q = historyState.search.trim().toLowerCase();
    const filtered = [...sessions]
      .filter((s) => {
        if (historyState.subjectId !== 'all' && s.subjectId !== historyState.subjectId) return false;
        if (historyState.mode !== 'all' && s.mode !== historyState.mode) return false;
        if (q) {
          const subjTitle = subjectMap.get(s.subjectId)?.title || '';
          const hay = `${s.title} ${s.notes || ''} ${subjTitle}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

    if (filtered.length === 0) {
      listWrap.replaceChildren(
        emptyState({
          icon: 'clock',
          title: 'No matching study sessions',
          description: 'Log a study session to build your study history.',
          actionLabel: 'Log Session',
          onAction: () => openStudySessionModal(null, { subjects, topics, onSaved: rerender }),
        })
      );
      return;
    }

    listWrap.replaceChildren(
      ...filtered.map((s) => {
        const subj = subjectMap.get(s.subjectId);
        const topic = topicMap.get(s.topicId);
        return el('div', { className: 'record-row' }, [
          el('div', { className: 'record-main' }, [
            el('div', { className: 'study-topic-title-line' }, [
              subj ? el('span', { className: 'study-color-dot', style: `background:${subj.color || 'var(--accent-primary)'}` }) : null,
              el('span', { className: 'record-title', textContent: s.title }),
              el('span', { className: 'badge badge-info', textContent: formatDurationShort(s.durationSeconds) }),
              el('span', { className: 'badge badge-neutral', textContent: s.mode || 'manual' }),
            ].filter(Boolean)),
            el('div', { className: 'record-meta' }, [
              el('span', { textContent: formatDateDisplay(s.date) }),
              subj ? el('span', { textContent: subj.title }) : null,
              topic ? el('span', { textContent: `Topic: ${topic.title}` }) : null,
              s.notes ? el('span', { textContent: s.notes }) : null,
            ].filter(Boolean)),
          ]),
          el('div', { className: 'record-actions' }, [
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Edit ${s.title}`,
              onClick: () => openStudySessionModal(s, { subjects, topics, onSaved: rerender }),
            }, [createIcon('edit', 14)]),
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Delete ${s.title}`,
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Delete Study Session?',
                  message: `Delete "${s.title}"?`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (!ok) return;
                try {
                  await storage.remove(COLLECTIONS.STUDY_SESSIONS, s.id);
                  showToast({ title: 'Study session deleted', message: s.title, type: 'info' });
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
