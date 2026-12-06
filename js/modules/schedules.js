/**
 * Module 3: Schedule Management (CRUD, custom categories, overlap detection, filters).
 */
import { COLLECTIONS, REMINDER_OPTIONS, SCHEDULE_CATEGORIES, SCHEDULE_STATUSES } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { debounce, el, priorityBadgeClass } from '../utils/helpers.js';
import { formatDateDisplay, formatTimeDisplay, schedulesOverlap, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

const state = {
  search: '',
  category: 'all',
  priority: 'all',
  timeframe: 'upcoming', // all | today | upcoming | past
  limit: 60,
};

export async function openScheduleModal(existing = null, { defaultDate = '', onSaved = null } = {}) {
  const prefs = await storage.getPreferences();
  const categories = [...new Set([...SCHEDULE_CATEGORIES, ...(prefs.customScheduleCategories || [])])];

  const titleInput = el('input', { className: 'form-control', id: 'sch-title', type: 'text', value: existing?.title || '', placeholder: 'e.g., Deep Work Block' });
  const descInput = el('textarea', { className: 'form-textarea', id: 'sch-desc', placeholder: 'Notes, agenda, or goals...' });
  descInput.value = existing?.description || '';
  const dateInput = el('input', { className: 'form-control', id: 'sch-date', type: 'date', value: existing?.date || defaultDate || todayDateStr() });
  const startInput = el('input', { className: 'form-control', id: 'sch-start', type: 'time', value: existing?.startTime || '09:00' });
  const endInput = el('input', { className: 'form-control', id: 'sch-end', type: 'time', value: existing?.endTime || '10:00' });
  const catSelect = buildSelect('sch-cat', [...categories, '__custom__'], existing?.category || 'Study');
  const customCatInput = el('input', { className: 'form-control', id: 'sch-custom-cat', type: 'text', placeholder: 'Enter custom category name', hidden: true });
  const prioSelect = buildSelect('sch-prio', ['low', 'medium', 'high', 'urgent'], existing?.priority || 'medium');
  const statusSelect = buildSelect('sch-status', SCHEDULE_STATUSES, existing?.status || 'Scheduled');
  const locInput = el('input', { className: 'form-control', id: 'sch-loc', type: 'text', value: existing?.location || '', placeholder: 'Room, link, or address' });
  const remSelect = buildSelect('sch-rem', REMINDER_OPTIONS, existing?.reminderMinutes ?? prefs.defaultReminderMinutes ?? '15');

  const customOption = catSelect.querySelector('option[value="__custom__"]');
  if (customOption) customOption.textContent = '+ Add Custom Category...';

  catSelect.addEventListener('change', () => {
    customCatInput.hidden = catSelect.value !== '__custom__';
  });

  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', id: 'schedule-form' }, [
    formField({ label: 'Schedule Title *', id: 'sch-title', inputEl: titleInput, full: true }),
    formField({ label: 'Date *', id: 'sch-date', inputEl: dateInput }),
    formField({ label: 'Category', id: 'sch-cat', inputEl: el('div', { style: 'display:grid;gap:6px;' }, [catSelect, customCatInput]) }),
    formField({ label: 'Start Time *', id: 'sch-start', inputEl: startInput }),
    formField({ label: 'End Time *', id: 'sch-end', inputEl: endInput }),
    formField({ label: 'Priority', id: 'sch-prio', inputEl: prioSelect }),
    formField({ label: 'Status', id: 'sch-status', inputEl: statusSelect }),
    formField({ label: 'Location', id: 'sch-loc', inputEl: locInput }),
    formField({ label: 'Reminder', id: 'sch-rem', inputEl: remSelect }),
    formField({ label: 'Description', id: 'sch-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      let category = catSelect.value;
      if (category === '__custom__') {
        const customName = customCatInput.value.trim();
        if (!customName) {
          errorBox.textContent = 'Please enter a custom category name.';
          errorBox.hidden = false;
          return;
        }
        category = customName;
        const nextCustom = [...new Set([...(prefs.customScheduleCategories || []), customName])];
        await storage.updatePreferences({ customScheduleCategories: nextCustom });
      }

      const payload = {
        title: titleInput.value,
        description: descInput.value,
        date: dateInput.value,
        startTime: startInput.value,
        endTime: endInput.value,
        category,
        priority: prioSelect.value,
        status: statusSelect.value,
        location: locInput.value,
        reminderMinutes: remSelect.value,
      };

      const allExisting = await storage.getAll(COLLECTIONS.SCHEDULES);
      const overlaps = allExisting.filter((s) => schedulesOverlap({ ...payload, id: existing?.id || '__new__' }, s));

      if (existing) {
        await storage.update(COLLECTIONS.SCHEDULES, existing.id, payload);
        showToast({ title: 'Schedule updated', message: payload.title, type: 'success' });
      } else {
        await storage.create(COLLECTIONS.SCHEDULES, payload);
        showToast({ title: 'Schedule created', message: payload.title, type: 'success' });
      }

      if (overlaps.length > 0) {
        showToast({
          title: 'Schedule overlap detected',
          message: `Overlaps with "${overlaps[0].title}" (${overlaps[0].startTime}-${overlaps[0].endTime}).`,
          type: 'warning',
          duration: 5000,
        });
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
    title: existing ? 'Edit Schedule' : 'New Schedule',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: existing ? 'Save Changes' : 'Create Schedule', onClick: handleSave }),
    ],
  });
}

export async function renderSchedulesModule(container) {
  const [schedules, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getPreferences(),
  ]);
  const today = todayDateStr();
  const categories = [...new Set([...SCHEDULE_CATEGORIES, ...(prefs.customScheduleCategories || []), ...schedules.map((s) => s.category)])];

  const overlapIds = new Set();
  for (let i = 0; i < schedules.length; i++) {
    for (let j = i + 1; j < schedules.length; j++) {
      if (schedulesOverlap(schedules[i], schedules[j])) {
        overlapIds.add(schedules[i].id);
        overlapIds.add(schedules[j].id);
      }
    }
  }

  const filtered = schedules
    .filter((s) => {
      if (state.timeframe === 'today' && s.date !== today) return false;
      if (state.timeframe === 'upcoming' && s.date < today) return false;
      if (state.timeframe === 'past' && s.date >= today) return false;
      if (state.category !== 'all' && s.category !== state.category) return false;
      if (state.priority !== 'all' && s.priority !== state.priority) return false;
      if (state.search) {
        const q = state.search.toLowerCase();
        const hay = `${s.title} ${s.description} ${s.location} ${s.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  const rerender = () => renderSchedulesModule(container);

  const debouncedSearchRender = debounce(() => {
    rerender().then(() => {
      const inp = container.querySelector('#sch-search-input');
      if (inp) {
        inp.focus();
        const len = inp.value.length;
        inp.setSelectionRange(len, len);
      }
    });
  }, 180);

  const searchInput = el('input', {
    className: 'form-control',
    id: 'sch-search-input',
    type: 'search',
    placeholder: 'Search schedules...',
    value: state.search,
    onInput: (e) => {
      state.search = e.target.value;
      state.limit = 60;
      debouncedSearchRender();
    },
  });

  const catFilter = buildSelect('filter-sch-cat', [{ value: 'all', label: 'All Categories' }, ...categories], state.category);
  catFilter.addEventListener('change', (e) => {
    state.category = e.target.value;
    rerender();
  });

  const prioFilter = buildSelect('filter-sch-prio', [{ value: 'all', label: 'All Priorities' }, 'low', 'medium', 'high', 'urgent'], state.priority);
  prioFilter.addEventListener('change', (e) => {
    state.priority = e.target.value;
    rerender();
  });

  const seg = el('div', { className: 'segmented' },
    [
      { id: 'upcoming', label: 'Upcoming' },
      { id: 'today', label: 'Today' },
      { id: 'past', label: 'Past' },
      { id: 'all', label: 'All' },
    ].map((tab) =>
      el('button', {
        className: `segmented-btn ${state.timeframe === tab.id ? 'active' : ''}`,
        type: 'button',
        textContent: tab.label,
        onClick: () => {
          state.timeframe = tab.id;
          rerender();
        },
      })
    )
  );

  const listEl = el('div', { className: 'record-list' });
  if (filtered.length === 0) {
    listEl.appendChild(
      emptyState({
        icon: 'clock',
        title: 'No schedules match your filter',
        description: 'Time-block your study sessions, classes, meetings, and routines.',
        actionLabel: 'Add Schedule',
        onAction: () => openScheduleModal(null, { onSaved: rerender }),
      })
    );
  } else {
    const visible = filtered.slice(0, state.limit);
    for (const s of visible) {
      const isOverlap = overlapIds.has(s.id);
      const isToday = s.date === today;
      const row = el('div', { className: `record-row ${isOverlap ? 'is-overlap' : ''}` }, [
        el('div', { className: 'record-main' }, [
          el('div', { className: 'record-content' }, [
            el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
              el('span', { className: 'record-title', textContent: s.title }),
              isToday ? el('span', { className: 'badge badge-accent', textContent: 'Today' }) : null,
              isOverlap ? el('span', { className: 'badge badge-warning', textContent: 'Overlap' }) : null,
              el('span', { className: `badge ${priorityBadgeClass(s.priority)}`, textContent: s.priority }),
              el('span', { className: 'badge badge-neutral', textContent: s.category }),
              el('span', { className: `badge ${s.status === 'Completed' ? 'badge-success' : 'badge-neutral'}`, textContent: s.status }),
            ]),
            s.description ? el('div', { className: 'record-desc', textContent: s.description }) : null,
            el('div', { className: 'record-meta' }, [
              el('span', { textContent: `${formatDateDisplay(s.date, prefs.dateFormat)} • ${formatTimeDisplay(s.startTime, prefs.timeFormat)} – ${formatTimeDisplay(s.endTime, prefs.timeFormat)}` }),
              s.location ? el('span', { textContent: `• ${s.location}` }) : null,
            ]),
          ]),
        ]),
        el('div', { className: 'record-actions' }, [
          s.status !== 'Completed'
            ? el('button', {
                className: 'btn btn-ghost btn-xs',
                type: 'button',
                title: 'Mark Completed',
                onClick: async () => {
                  await storage.update(COLLECTIONS.SCHEDULES, s.id, { status: 'Completed' });
                  rerender();
                },
              }, [createIcon('check', 14), 'Done'])
            : null,
          el('button', {
            className: 'icon-btn',
            type: 'button',
            title: 'Edit schedule',
            onClick: () => openScheduleModal(s, { onSaved: rerender }),
          }, createIcon('edit', 15)),
          el('button', {
            className: 'icon-btn',
            type: 'button',
            title: 'Delete schedule',
            onClick: async () => {
              const ok = await confirmDialog({
                title: 'Delete Schedule',
                message: `Delete "${s.title}"? This action will sync to Google Sheets.`,
                confirmLabel: 'Delete',
                danger: true,
              });
              if (ok) {
                await storage.remove(COLLECTIONS.SCHEDULES, s.id);
                showToast({ title: 'Schedule deleted', type: 'info' });
                rerender();
              }
            },
          }, createIcon('trash', 15)),
        ]),
      ]);
      listEl.appendChild(row);
    }
    if (filtered.length > visible.length) {
      listEl.appendChild(
        el('div', { style: 'display:flex;justify-content:center;padding:12px;' }, [
          el('button', {
            className: 'btn btn-secondary btn-sm',
            type: 'button',
            textContent: `Show more (${filtered.length - visible.length} remaining)`,
            onClick: () => {
              state.limit += 60;
              rerender();
            },
          }),
        ])
      );
    }
  }

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Schedules' }),
        el('p', { textContent: `${schedules.length} total routines & time blocks • ${overlapIds.size ? `${overlapIds.size} overlapping` : 'No overlaps detected'}` }),
      ]),
      el('div', { className: 'module-actions' }, [
        seg,
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openScheduleModal(null, { onSaved: rerender }),
        }, [createIcon('plus', 15), 'Add Schedule']),
      ]),
    ]),
    el('div', { className: 'filter-bar' }, [
      el('div', { className: 'filter-search' }, [
        el('span', { className: 'filter-search-icon' }, createIcon('search', 15)),
        searchInput,
      ]),
      catFilter,
      prioFilter,
    ]),
    listEl
  );
}
