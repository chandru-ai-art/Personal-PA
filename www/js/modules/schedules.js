/**
 * My Schedules Module (CRUD, custom categories, recurrence patterns, duplicate, conflict detection, filters).
 */
import {
  COLLECTIONS,
  RECURRENCE_OPTIONS,
  REMINDER_OPTIONS,
  SCHEDULE_CATEGORIES,
  SCHEDULE_STATUSES,
  WEEKDAY_CODES,
  getCategoryColor,
} from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { debounce, el, priorityBadgeClass } from '../utils/helpers.js';
import { formatDateDisplay, formatTimeDisplay, todayDateStr } from '../utils/dates.js';
import {
  findScheduleConflicts,
  formatRecurrenceLabel,
  getScheduleDurationMinutes,
  isRecurringSchedule,
  isScheduleCompletedOnDate,
} from '../utils/recurrence.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';
import { startActivityTimer } from './time-tracker.js';

const state = {
  search: '',
  category: 'all',
  priority: 'all',
  timeframe: 'upcoming', // all | today | upcoming | recurring | past
  limit: 60,
};

export async function deleteScheduleWithRecurrencePrompt(schedule, occurrenceDate = null, onDeleted = null) {
  const recurring = isRecurringSchedule(schedule);
  if (recurring && occurrenceDate) {
    const body = el('div', { style: 'display:grid;gap:10px;' }, [
      el('p', {
        style: 'font-size:var(--text-sm);color:var(--text-secondary);line-height:1.5;',
        textContent: `"${schedule.title}" repeats (${formatRecurrenceLabel(schedule)}). Would you like to remove only the ${occurrenceDate} occurrence or delete the entire recurring series?`,
      }),
    ]);

    openModal({
      title: 'Delete Recurring Schedule',
      content: body,
      footerButtons: [
        el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
        el('button', {
          className: 'btn btn-secondary',
          type: 'button',
          textContent: `Skip Only ${occurrenceDate}`,
          onClick: async () => {
            await storage.excludeScheduleOccurrence(schedule, occurrenceDate);
            closeDialog();
            showToast({ title: 'Occurrence skipped', message: `Removed ${occurrenceDate} from series.`, type: 'info' });
            if (onDeleted) onDeleted();
          },
        }),
        el('button', {
          className: 'btn btn-danger',
          type: 'button',
          textContent: 'Delete Entire Series',
          onClick: async () => {
            await storage.remove(COLLECTIONS.SCHEDULES, schedule.id);
            closeDialog();
            showToast({ title: 'Recurring schedule deleted', type: 'info' });
            if (onDeleted) onDeleted();
          },
        }),
      ],
    });
    return;
  }

  const ok = await confirmDialog({
    title: 'Delete Schedule',
    message: `Delete "${schedule.title}"? This action will sync to Google Sheets.`,
    confirmLabel: 'Delete',
    danger: true,
  });
  if (ok) {
    await storage.remove(COLLECTIONS.SCHEDULES, schedule.id);
    showToast({ title: 'Schedule deleted', type: 'info' });
    if (onDeleted) onDeleted();
  }
}

export async function openScheduleModal(
  existing = null,
  { defaultDate = '', defaultStartTime = '', defaultEndTime = '', duplicateMode = false, onSaved = null } = {}
) {
  const [prefs, allExisting] = await Promise.all([
    storage.getPreferences(),
    storage.getAll(COLLECTIONS.SCHEDULES),
  ]);
  const categories = [...new Set([...SCHEDULE_CATEGORIES, ...(prefs.customScheduleCategories || [])])];

  const isEditing = Boolean(existing && !duplicateMode);
  const initialTitle = existing ? (duplicateMode ? `${existing.title} (Copy)` : existing.title) : '';

  const titleInput = el('input', { className: 'form-control', id: 'sch-title', type: 'text', value: initialTitle, placeholder: 'e.g., Deep Work Block or CS101 Lecture' });
  const descInput = el('textarea', { className: 'form-textarea', id: 'sch-desc', placeholder: 'Notes, agenda, or goals...' });
  descInput.value = existing?.description || '';
  const dateInput = el('input', { className: 'form-control', id: 'sch-date', type: 'date', value: existing?.date || defaultDate || todayDateStr() });
  const startInput = el('input', { className: 'form-control', id: 'sch-start', type: 'time', value: existing?.startTime || defaultStartTime || '09:00' });
  const endInput = el('input', { className: 'form-control', id: 'sch-end', type: 'time', value: existing?.endTime || defaultEndTime || '10:00' });
  const catSelect = buildSelect('sch-cat', [...categories, '__custom__'], existing?.category || 'Study');
  const customCatInput = el('input', { className: 'form-control', id: 'sch-custom-cat', type: 'text', placeholder: 'Enter custom category name', hidden: true });
  const prioSelect = buildSelect('sch-prio', ['low', 'medium', 'high', 'urgent'], existing?.priority || 'medium');
  const statusSelect = buildSelect('sch-status', SCHEDULE_STATUSES, duplicateMode ? 'Scheduled' : (existing?.status || 'Scheduled'));
  const locInput = el('input', { className: 'form-control', id: 'sch-loc', type: 'text', value: existing?.location || '', placeholder: 'Room, link, or address' });
  const remSelect = buildSelect('sch-rem', REMINDER_OPTIONS, existing?.reminderMinutes ?? prefs.defaultReminderMinutes ?? '15');

  // Recurrence controls
  const recSelect = buildSelect('sch-rec', RECURRENCE_OPTIONS, existing?.recurrence || 'none');
  const intervalInput = el('input', {
    className: 'form-control',
    id: 'sch-rec-interval',
    type: 'number',
    min: '1',
    max: '365',
    value: String(existing?.recurrenceInterval || 1),
  });
  const recEndInput = el('input', {
    className: 'form-control',
    id: 'sch-rec-end',
    type: 'date',
    value: existing?.recurrenceEndDate || '',
  });
  const selectedDays = new Set(Array.isArray(existing?.recurrenceDays) ? existing.recurrenceDays : []);

  const dayChipsWrap = el('div', { className: 'weekday-chip-row' });
  const renderDayChips = () => {
    dayChipsWrap.replaceChildren(
      ...WEEKDAY_CODES.map((d) =>
        el('button', {
          type: 'button',
          className: `weekday-chip ${selectedDays.has(d.code) ? 'active' : ''}`,
          textContent: d.short,
          onClick: () => {
            if (selectedDays.has(d.code)) selectedDays.delete(d.code);
            else selectedDays.add(d.code);
            renderDayChips();
            updateConflictPreview();
          },
        })
      )
    );
  };
  renderDayChips();

  const recOptionsWrap = el('div', { className: 'form-group full', style: 'display:grid;gap:10px;padding:12px;border-radius:var(--radius-md);background:var(--bg-surface-alt);border:1px solid var(--border-subtle);' }, [
    el('div', { className: 'form-grid' }, [
      formField({ label: 'Repeat Every (Interval)', id: 'sch-rec-interval', inputEl: intervalInput }),
      formField({ label: 'Repeat Until (optional)', id: 'sch-rec-end', inputEl: recEndInput }),
    ]),
    el('div', { id: 'sch-rec-days-wrap' }, [
      el('div', { className: 'form-label', style: 'margin-bottom:6px;', textContent: 'Repeat on Days (Weekly / Custom)' }),
      dayChipsWrap,
    ]),
  ]);

  const syncRecVisibility = () => {
    const val = recSelect.value;
    recOptionsWrap.hidden = val === 'none';
    const daysWrap = recOptionsWrap.querySelector('#sch-rec-days-wrap');
    if (daysWrap) {
      daysWrap.hidden = !['weekly', 'custom'].includes(val);
    }
  };
  syncRecVisibility();

  const customOption = catSelect.querySelector('option[value="__custom__"]');
  if (customOption) customOption.textContent = '+ Add Custom Category...';

  catSelect.addEventListener('change', () => {
    customCatInput.hidden = catSelect.value !== '__custom__';
  });

  const conflictBanner = el('div', { className: 'system-banner banner-warning', hidden: true });
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const buildCandidatePayload = (categoryVal) => ({
    title: titleInput.value,
    description: descInput.value,
    date: dateInput.value,
    startTime: startInput.value,
    endTime: endInput.value,
    category: categoryVal,
    priority: prioSelect.value,
    status: statusSelect.value,
    location: locInput.value,
    reminderMinutes: remSelect.value,
    recurrence: recSelect.value,
    recurrenceInterval: Number(intervalInput.value || 1),
    recurrenceDays: [...selectedDays],
    recurrenceEndDate: recEndInput.value,
    recurrenceExceptions: isEditing ? (existing?.recurrenceExceptions || []) : [],
    completedDates: isEditing ? (existing?.completedDates || []) : [],
  });

  const updateConflictPreview = () => {
    const candidate = buildCandidatePayload(catSelect.value);
    const conflicts = findScheduleConflicts(candidate, allExisting, isEditing ? existing.id : null);
    if (conflicts.length > 0) {
      const first = conflicts[0];
      const more = conflicts.length > 1 ? ` (+${conflicts.length - 1} more)` : '';
      conflictBanner.textContent = `Schedule Conflict: Overlaps with "${first.schedule.title}" (${first.schedule.startTime}–${first.schedule.endTime}) on ${first.conflictDate}${more}.`;
      conflictBanner.hidden = false;
    } else {
      conflictBanner.hidden = true;
    }
  };

  [dateInput, startInput, endInput, statusSelect, recSelect, intervalInput, recEndInput].forEach((node) => {
    node.addEventListener('change', () => {
      syncRecVisibility();
      updateConflictPreview();
    });
  });

  updateConflictPreview();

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
    formField({ label: 'Recurrence', id: 'sch-rec', inputEl: recSelect, full: true }),
    recOptionsWrap,
    formField({ label: 'Description', id: 'sch-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [conflictBanner, errorBox]),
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

      const payload = buildCandidatePayload(category);
      const conflicts = findScheduleConflicts(payload, allExisting, isEditing ? existing.id : null);

      if (isEditing) {
        await storage.update(COLLECTIONS.SCHEDULES, existing.id, payload);
        showToast({ title: 'Schedule updated', message: payload.title, type: 'success' });
      } else {
        await storage.create(COLLECTIONS.SCHEDULES, payload);
        showToast({ title: duplicateMode ? 'Schedule duplicated' : 'Schedule created', message: payload.title, type: 'success' });
      }

      if (conflicts.length > 0) {
        const first = conflicts[0];
        showToast({
          title: 'Schedule overlap warning',
          message: `Overlaps with "${first.schedule.title}" (${first.schedule.startTime}–${first.schedule.endTime}) on ${first.conflictDate}.`,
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
    title: isEditing ? 'Edit Schedule' : duplicateMode ? 'Duplicate Schedule' : 'New Schedule',
    size: 'lg',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', {
        className: 'btn btn-primary',
        type: 'button',
        textContent: isEditing ? 'Save Changes' : duplicateMode ? 'Save Duplicate' : 'Create Schedule',
        onClick: handleSave,
      }),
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
  for (const s of schedules) {
    if (findScheduleConflicts(s, schedules, s.id).length > 0) {
      overlapIds.add(s.id);
    }
  }

  const filtered = schedules
    .filter((s) => {
      const recurring = isRecurringSchedule(s);
      if (state.timeframe === 'today' && s.date !== today && !recurring) return false;
      if (state.timeframe === 'upcoming' && s.date < today && !recurring) return false;
      if (state.timeframe === 'recurring' && !recurring) return false;
      if (state.timeframe === 'past' && (s.date >= today || recurring)) return false;
      if (state.category !== 'all' && s.category !== state.category) return false;
      if (state.priority !== 'all' && s.priority !== state.priority) return false;
      if (state.search) {
        const q = state.search.toLowerCase();
        const hay = `${s.title} ${s.description} ${s.location} ${s.category} ${formatRecurrenceLabel(s)}`.toLowerCase();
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
      { id: 'recurring', label: 'Recurring' },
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
        description: 'Time-block your study sessions, classes, meetings, and recurring routines.',
        actionLabel: 'Add Schedule',
        onAction: () => openScheduleModal(null, { onSaved: rerender }),
      })
    );
  } else {
    const visible = filtered.slice(0, state.limit);
    for (const s of visible) {
      const isOverlap = overlapIds.has(s.id);
      const isToday = s.date === today;
      const recurringLabel = formatRecurrenceLabel(s);
      const isDone = isScheduleCompletedOnDate(s, today);
      const durMins = getScheduleDurationMinutes(s);
      const catColor = getCategoryColor(s.category);

      const row = el('div', {
        className: `record-row ${isOverlap ? 'is-overlap' : ''}`,
        style: `border-left:4px solid ${isOverlap ? 'var(--status-warning)' : catColor};`,
      }, [
        el('div', { className: 'record-main' }, [
          el('div', { className: 'record-content' }, [
            el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
              el('span', { className: `record-title ${isDone ? 'completed' : ''}`, textContent: s.title }),
              isToday ? el('span', { className: 'badge badge-accent', textContent: 'Today' }) : null,
              recurringLabel ? el('span', { className: 'badge badge-info', textContent: `↻ ${recurringLabel}` }) : null,
              isOverlap ? el('span', { className: 'badge badge-warning', textContent: 'Conflict' }) : null,
              el('span', { className: `badge ${priorityBadgeClass(s.priority)}`, textContent: s.priority }),
              el('span', { className: 'badge badge-neutral', textContent: s.category }),
              el('span', { className: `badge ${isDone ? 'badge-success' : 'badge-neutral'}`, textContent: isDone ? 'Completed' : s.status }),
            ]),
            s.description ? el('div', { className: 'record-desc', textContent: s.description }) : null,
            el('div', { className: 'record-meta' }, [
              el('span', { textContent: `${formatDateDisplay(s.date, prefs.dateFormat)} • ${formatTimeDisplay(s.startTime, prefs.timeFormat)} – ${formatTimeDisplay(s.endTime, prefs.timeFormat)}${durMins ? ` (${durMins}m)` : ''}` }),
              s.location ? el('span', { textContent: `• ${s.location}` }) : null,
              s.reminderMinutes && s.reminderMinutes !== 'none' ? el('span', { textContent: `• Reminder ${s.reminderMinutes}m` }) : null,
            ]),
          ]),
        ]),
        el('div', { className: 'record-actions' }, [
          el('button', {
            className: 'btn btn-ghost btn-xs',
            type: 'button',
            title: isDone ? 'Mark Incomplete' : 'Mark Completed',
            onClick: async () => {
              await storage.toggleScheduleCompletion(s, today);
              rerender();
            },
          }, [createIcon('check', 14), isDone ? 'Undo' : 'Done']),
          el('button', {
            className: 'icon-btn',
            type: 'button',
            title: 'Start focus timer',
            onClick: () => startActivityTimer({ title: s.title, category: s.category, scheduleId: s.id }),
          }, createIcon('play', 15)),
          el('button', {
            className: 'icon-btn',
            type: 'button',
            title: 'Duplicate schedule',
            onClick: () => openScheduleModal(s, { duplicateMode: true, onSaved: rerender }),
          }, createIcon('copy', 15)),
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
            onClick: () => deleteScheduleWithRecurrencePrompt(s, null, rerender),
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
        el('h2', { textContent: 'My Schedules' }),
        el('p', { textContent: `${schedules.length} routines & time blocks • ${overlapIds.size ? `${overlapIds.size} with conflicts` : 'No conflicts detected'}` }),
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
