/**
 * Module 5: Event Management (CRUD, multi-day events, categories, reminders).
 */
import { COLLECTIONS, EVENT_CATEGORIES, REMINDER_OPTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el, priorityBadgeClass } from '../utils/helpers.js';
import { formatDateDisplay, formatTimeDisplay, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

const state = {
  tab: 'upcoming', // upcoming | past | all
  category: 'all',
  search: '',
};

export async function openEventModal(existing = null, { defaultDate = '', onSaved = null } = {}) {
  const prefs = await storage.getPreferences();

  const titleInput = el('input', { className: 'form-control', id: 'evt-title', type: 'text', value: existing?.title || '', placeholder: 'e.g., AI Hackathon 2026' });
  const descInput = el('textarea', { className: 'form-textarea', id: 'evt-desc', placeholder: 'Event details, links, notes...' });
  descInput.value = existing?.description || '';
  const startDateInput = el('input', { className: 'form-control', id: 'evt-sdate', type: 'date', value: existing?.startDate || defaultDate || todayDateStr() });
  const endDateInput = el('input', { className: 'form-control', id: 'evt-edate', type: 'date', value: existing?.endDate || existing?.startDate || defaultDate || todayDateStr() });
  const startTimeInput = el('input', { className: 'form-control', id: 'evt-stime', type: 'time', value: existing?.startTime || '' });
  const endTimeInput = el('input', { className: 'form-control', id: 'evt-etime', type: 'time', value: existing?.endTime || '' });
  const catSelect = buildSelect('evt-cat', EVENT_CATEGORIES, existing?.category || 'College');
  const prioSelect = buildSelect('evt-prio', ['low', 'medium', 'high', 'urgent'], existing?.priority || 'medium');
  const locInput = el('input', { className: 'form-control', id: 'evt-loc', type: 'text', value: existing?.location || '', placeholder: 'Venue or online link' });
  const remSelect = buildSelect('evt-rem', REMINDER_OPTIONS, existing?.reminderMinutes ?? prefs.defaultReminderMinutes ?? '15');

  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Event Title *', id: 'evt-title', inputEl: titleInput, full: true }),
    formField({ label: 'Start Date *', id: 'evt-sdate', inputEl: startDateInput }),
    formField({ label: 'End Date *', id: 'evt-edate', inputEl: endDateInput }),
    formField({ label: 'Start Time (optional)', id: 'evt-stime', inputEl: startTimeInput }),
    formField({ label: 'End Time (optional)', id: 'evt-etime', inputEl: endTimeInput }),
    formField({ label: 'Event Type', id: 'evt-cat', inputEl: catSelect }),
    formField({ label: 'Priority', id: 'evt-prio', inputEl: prioSelect }),
    formField({ label: 'Location', id: 'evt-loc', inputEl: locInput }),
    formField({ label: 'Reminder', id: 'evt-rem', inputEl: remSelect }),
    formField({ label: 'Description', id: 'evt-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      const payload = {
        title: titleInput.value,
        description: descInput.value,
        startDate: startDateInput.value,
        endDate: endDateInput.value || startDateInput.value,
        startTime: startTimeInput.value,
        endTime: endTimeInput.value,
        category: catSelect.value,
        priority: prioSelect.value,
        location: locInput.value,
        reminderMinutes: remSelect.value,
      };
      if (existing) {
        await storage.update(COLLECTIONS.EVENTS, existing.id, payload);
        showToast({ title: 'Event updated', message: payload.title, type: 'success' });
      } else {
        await storage.create(COLLECTIONS.EVENTS, payload);
        showToast({ title: 'Event created', message: payload.title, type: 'success' });
      }
      closeDialog();
      if (onSaved) onSaved();
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSave();
  });

  openModal({
    title: existing ? 'Edit Event' : 'New Personal PA Event',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: existing ? 'Save Changes' : 'Create Event', onClick: handleSave }),
    ],
  });
}

export async function renderEventsModule(container) {
  const [events, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getPreferences(),
  ]);
  const today = todayDateStr();

  const filtered = events
    .filter((ev) => {
      const end = ev.endDate || ev.startDate;
      if (state.tab === 'upcoming' && end < today) return false;
      if (state.tab === 'past' && end >= today) return false;
      if (state.category !== 'all' && ev.category !== state.category) return false;
      if (state.search) {
        const q = state.search.toLowerCase();
        const hay = `${ev.title} ${ev.description} ${ev.location} ${ev.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));

  const rerender = () => renderEventsModule(container);

  const tabs = el('div', { className: 'segmented' },
    [
      { id: 'upcoming', label: 'Upcoming' },
      { id: 'past', label: 'Past' },
      { id: 'all', label: 'All Events' },
    ].map((t) =>
      el('button', {
        className: `segmented-btn ${state.tab === t.id ? 'active' : ''}`,
        type: 'button',
        textContent: t.label,
        onClick: () => {
          state.tab = t.id;
          rerender();
        },
      })
    )
  );

  const searchInput = el('input', {
    id: 'events-search-input',
    className: 'form-control',
    type: 'search',
    placeholder: 'Search events...',
    value: state.search,
    onInput: async (e) => {
      const pos = e.target.selectionStart;
      state.search = e.target.value;
      await rerender();
      const next = document.getElementById('events-search-input');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    },
  });

  const catFilter = buildSelect('filter-evt-cat', [{ value: 'all', label: 'All Types' }, ...EVENT_CATEGORIES], state.category);
  catFilter.addEventListener('change', (e) => {
    state.category = e.target.value;
    rerender();
  });

  const listEl = el('div', { className: 'record-list' });
  if (filtered.length === 0) {
    listEl.appendChild(
      emptyState({
        icon: 'calendarRange',
        title: 'No events found',
        description: 'Track hackathons, seminars, workshops, meetings, and personal milestones.',
        actionLabel: 'Add Event',
        onAction: () => openEventModal(null, { onSaved: rerender }),
      })
    );
  } else {
    for (const ev of filtered) {
      const isMulti = ev.endDate && ev.endDate !== ev.startDate;
      const dateStr = isMulti
        ? `${formatDateDisplay(ev.startDate, prefs.dateFormat)} – ${formatDateDisplay(ev.endDate, prefs.dateFormat)}`
        : formatDateDisplay(ev.startDate, prefs.dateFormat);

      listEl.appendChild(
        el('div', { className: 'record-row' }, [
          el('div', { className: 'record-main' }, [
            el('div', { className: 'record-content' }, [
              el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
                el('span', { className: 'record-title', textContent: ev.title }),
                el('span', { className: 'badge badge-info', textContent: ev.category }),
                el('span', { className: `badge ${priorityBadgeClass(ev.priority)}`, textContent: ev.priority }),
                isMulti ? el('span', { className: 'badge badge-accent', textContent: 'Multi-day' }) : null,
              ]),
              ev.description ? el('div', { className: 'record-desc', textContent: ev.description }) : null,
              el('div', { className: 'record-meta' }, [
                el('span', { textContent: dateStr }),
                ev.startTime ? el('span', { textContent: `• ${formatTimeDisplay(ev.startTime, prefs.timeFormat)}${ev.endTime ? ` – ${formatTimeDisplay(ev.endTime, prefs.timeFormat)}` : ''}` }) : null,
                ev.location ? el('span', { textContent: `• ${ev.location}` }) : null,
              ]),
            ]),
          ]),
          el('div', { className: 'record-actions' }, [
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Edit event',
              onClick: () => openEventModal(ev, { onSaved: rerender }),
            }, createIcon('edit', 15)),
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Delete event',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Delete Event',
                  message: `Delete event "${ev.title}"?`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (ok) {
                  await storage.remove(COLLECTIONS.EVENTS, ev.id);
                  showToast({ title: 'Event deleted', type: 'info' });
                  rerender();
                }
              },
            }, createIcon('trash', 15)),
          ]),
        ])
      );
    }
  }

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Events' }),
        el('p', { textContent: 'Personal PA events synchronized with your Google Sheets database (separate from Google Calendar).' }),
      ]),
      el('div', { className: 'module-actions' }, [
        tabs,
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openEventModal(null, { onSaved: rerender }),
        }, [createIcon('plus', 15), 'Add Event']),
      ]),
    ]),
    el('div', { className: 'filter-bar' }, [
      el('div', { className: 'filter-search' }, [
        el('span', { className: 'filter-search-icon' }, createIcon('search', 15)),
        searchInput,
      ]),
      catFilter,
    ]),
    listEl
  );
}
