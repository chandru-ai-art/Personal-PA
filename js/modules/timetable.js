/**
 * Advanced Timetable Module:
 * - Daily hourly timetable (click empty slot to create, drag/move time, completion, reminders, timer)
 * - Weekly timetable (Mon-Sun desktop grid with HTML5 drag-and-drop + Copy Previous Week + mobile agenda/touch Move dialog)
 * - Monthly timetable (interactive month grid + selected day activities inspector)
 * - Yearly timetable (Jan-Dec overview, monthly summaries, milestones/events, yearly goals)
 */
import { COLLECTIONS, SCHEDULE_CATEGORIES, getCategoryColor } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el, priorityBadgeClass } from '../utils/helpers.js';
import {
  addDays,
  formatDateDisplay,
  formatTimeDisplay,
  getMonthGridDates,
  getWeekDates,
  timeToMinutes,
  todayDateStr,
  toLocalDateStr,
} from '../utils/dates.js';
import {
  expandScheduleOccurrences,
  findScheduleConflicts,
  formatRecurrenceLabel,
  getScheduleDurationMinutes,
  isRecurringSchedule,
} from '../utils/recurrence.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';
import { router } from '../router.js';
import { deleteScheduleWithRecurrencePrompt, openScheduleModal } from './schedules.js';
import { openGoalModal } from './habits.js';
import { startActivityTimer } from './time-tracker.js';

const ttState = {
  view: 'week', // day | week | month | year
  cursorDate: todayDateStr(),
  selectedDate: todayDateStr(),
  category: 'all',
  fullDayHours: false,
};

function minutesToHhmm(totalMins) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMins));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getHourFromTime(timeStr) {
  if (!timeStr || !timeStr.includes(':')) return 9;
  const [h] = timeStr.split(':').map(Number);
  return Number.isFinite(h) ? h : 9;
}

async function moveScheduleToSlot(occ, targetDate, targetHour, allSchedules, onDone) {
  const duration = Math.max(30, getScheduleDurationMinutes(occ) || 60);
  const startMins = targetHour * 60;
  const endMins = Math.min(23 * 60 + 59, startMins + duration);
  if (endMins <= startMins) return;

  const newStart = minutesToHhmm(startMins);
  const newEnd = minutesToHhmm(endMins);

  if (occ.occurrenceDate === targetDate && occ.startTime === newStart) return;

  const master = allSchedules.find((s) => s.id === occ.id);
  if (!master) return;

  const recurring = isRecurringSchedule(master);
  const candidate = {
    ...master,
    date: targetDate,
    startTime: newStart,
    endTime: newEnd,
    recurrence: recurring ? 'none' : master.recurrence,
  };
  const conflicts = findScheduleConflicts(candidate, allSchedules, recurring ? null : master.id);

  if (conflicts.length > 0) {
    const first = conflicts[0];
    const ok = await confirmDialog({
      title: 'Schedule Conflict Warning',
      message: `Moving "${master.title}" to ${targetDate} (${newStart}–${newEnd}) overlaps with "${first.schedule.title}" (${first.schedule.startTime}–${first.schedule.endTime}). Move anyway?`,
      confirmLabel: 'Move Anyway',
      cancelLabel: 'Keep Original',
    });
    if (!ok) return;
  }

  if (recurring) {
    // Detach only this occurrence cleanly into a non-recurring block on targetDate and exclude the original occurrence date
    await storage.excludeScheduleOccurrence(master, occ.occurrenceDate);
    await storage.create(COLLECTIONS.SCHEDULES, {
      title: master.title,
      description: master.description,
      date: targetDate,
      startTime: newStart,
      endTime: newEnd,
      category: master.category,
      priority: master.priority,
      location: master.location,
      status: 'Scheduled',
      reminderMinutes: master.reminderMinutes,
      recurrence: 'none',
    });
    showToast({ title: 'Moved occurrence', message: `${master.title} → ${targetDate} ${newStart}`, type: 'success' });
  } else {
    await storage.update(COLLECTIONS.SCHEDULES, master.id, {
      date: targetDate,
      startTime: newStart,
      endTime: newEnd,
    });
    showToast({ title: 'Schedule moved', message: `${master.title} → ${targetDate} ${newStart}`, type: 'success' });
  }

  if (onDone) onDone();
}

function openTouchMoveModal(occ, allSchedules, onDone) {
  const dateInp = el('input', { className: 'form-control', id: 'move-sch-date', type: 'date', value: occ.occurrenceDate || occ.date });
  const startInp = el('input', { className: 'form-control', id: 'move-sch-start', type: 'time', value: occ.startTime });
  const endInp = el('input', { className: 'form-control', id: 'move-sch-end', type: 'time', value: occ.endTime });
  const warnEl = el('div', { className: 'system-banner banner-warning', hidden: true });
  const errEl = el('div', { className: 'form-error', hidden: true });

  const duration = Math.max(15, getScheduleDurationMinutes(occ) || 60);
  startInp.addEventListener('change', () => {
    const sm = timeToMinutes(startInp.value);
    if (sm !== null) {
      endInp.value = minutesToHhmm(Math.min(23 * 60 + 59, sm + duration));
    }
    refreshWarn();
  });

  const refreshWarn = () => {
    const recurring = isRecurringSchedule(occ);
    const conflicts = findScheduleConflicts(
      { ...occ, date: dateInp.value, startTime: startInp.value, endTime: endInp.value, recurrence: 'none' },
      allSchedules,
      recurring ? null : occ.id
    );
    if (conflicts.length > 0) {
      warnEl.textContent = `Overlaps with "${conflicts[0].schedule.title}" (${conflicts[0].schedule.startTime}–${conflicts[0].schedule.endTime}).`;
      warnEl.hidden = false;
    } else {
      warnEl.hidden = true;
    }
  };

  [dateInp, endInp].forEach((n) => n.addEventListener('change', refreshWarn));
  refreshWarn();

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Target Date', id: 'move-sch-date', inputEl: dateInp, full: true }),
    formField({ label: 'Start Time', id: 'move-sch-start', inputEl: startInp }),
    formField({ label: 'End Time', id: 'move-sch-end', inputEl: endInp }),
    el('div', { className: 'form-group full' }, [warnEl, errEl]),
  ]);

  openModal({
    title: `Reschedule "${occ.title}"`,
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', {
        className: 'btn btn-primary',
        type: 'button',
        textContent: 'Apply Move',
        onClick: async () => {
          try {
            const master = allSchedules.find((s) => s.id === occ.id);
            if (!master) return;
            if (isRecurringSchedule(master)) {
              await storage.excludeScheduleOccurrence(master, occ.occurrenceDate);
              await storage.create(COLLECTIONS.SCHEDULES, {
                title: master.title,
                description: master.description,
                date: dateInp.value,
                startTime: startInp.value,
                endTime: endInp.value,
                category: master.category,
                priority: master.priority,
                location: master.location,
                status: 'Scheduled',
                reminderMinutes: master.reminderMinutes,
                recurrence: 'none',
              });
            } else {
              await storage.update(COLLECTIONS.SCHEDULES, master.id, {
                date: dateInp.value,
                startTime: startInp.value,
                endTime: endInp.value,
              });
            }
            closeDialog();
            showToast({ title: 'Schedule rescheduled', type: 'success' });
            if (onDone) onDone();
          } catch (err) {
            errEl.textContent = err.message;
            errEl.hidden = false;
          }
        },
      }),
    ],
  });
}

async function copyPreviousWeekTimetable(currentWeekDates, allSchedules, onDone) {
  const prevStart = addDays(currentWeekDates[0], -7);
  const prevEnd = addDays(currentWeekDates[6], -7);
  const prevSchedules = allSchedules.filter(
    (s) => !isRecurringSchedule(s) && s.date >= prevStart && s.date <= prevEnd && s.status !== 'Cancelled'
  );

  if (prevSchedules.length === 0) {
    showToast({
      title: 'Nothing to copy',
      message: `No non-recurring schedules found in ${prevStart} to ${prevEnd}. (Recurring schedules already repeat automatically!)`,
      type: 'info',
    });
    return;
  }

  let conflictCount = 0;
  for (const s of prevSchedules) {
    const newDate = addDays(s.date, 7);
    if (findScheduleConflicts({ ...s, date: newDate }, allSchedules).length > 0) {
      conflictCount += 1;
    }
  }

  const ok = await confirmDialog({
    title: 'Copy Previous Week Timetable',
    message: `Copy ${prevSchedules.length} schedule block(s) from ${prevStart}–${prevEnd} into this week?${conflictCount ? ` (${conflictCount} may overlap existing blocks.)` : ''}`,
    confirmLabel: `Copy ${prevSchedules.length} Schedules`,
  });
  if (!ok) return;

  for (const s of prevSchedules) {
    const newDate = addDays(s.date, 7);
    await storage.create(COLLECTIONS.SCHEDULES, {
      title: s.title,
      description: s.description,
      date: newDate,
      startTime: s.startTime,
      endTime: s.endTime,
      category: s.category,
      priority: s.priority,
      location: s.location,
      status: 'Scheduled',
      reminderMinutes: s.reminderMinutes,
      recurrence: 'none',
    });
  }

  showToast({
    title: 'Previous week copied',
    message: `Added ${prevSchedules.length} schedule(s) to this week.`,
    type: 'success',
  });
  if (onDone) onDone();
}

export async function renderTimetableModule(container, params = {}) {
  if (params.view && ['day', 'week', 'month', 'year'].includes(params.view)) {
    ttState.view = params.view;
  }
  if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    ttState.cursorDate = params.date;
    ttState.selectedDate = params.date;
  }

  const [schedules, events, todos, goals, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.GOALS),
    storage.getPreferences(),
  ]);

  const rerender = () => renderTimetableModule(container);
  const today = todayDateStr();
  const categories = [...new Set([...SCHEDULE_CATEGORIES, ...(prefs.customScheduleCategories || []), ...schedules.map((s) => s.category)])];
  const filteredSchedules = ttState.category === 'all'
    ? schedules
    : schedules.filter((s) => s.category === ttState.category);

  const [cy, cm, cd] = ttState.cursorDate.split('-').map(Number);
  const cursorObj = new Date(cy, cm - 1, cd);

  const shiftPeriod = (dir) => {
    if (ttState.view === 'day') {
      ttState.cursorDate = addDays(ttState.cursorDate, dir);
      ttState.selectedDate = ttState.cursorDate;
    } else if (ttState.view === 'week') {
      ttState.cursorDate = addDays(ttState.cursorDate, dir * 7);
      ttState.selectedDate = ttState.cursorDate;
    } else if (ttState.view === 'month') {
      const next = new Date(cy, cm - 1 + dir, 1);
      ttState.cursorDate = toLocalDateStr(next);
      ttState.selectedDate = ttState.cursorDate;
    } else {
      const next = new Date(cy + dir, 0, 1);
      ttState.cursorDate = toLocalDateStr(next);
    }
    rerender();
  };

  let periodLabel = '';
  if (ttState.view === 'day') {
    periodLabel = cursorObj.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  } else if (ttState.view === 'week') {
    const wk = getWeekDates(ttState.cursorDate, prefs.weekStart || 'monday');
    periodLabel = `${formatDateDisplay(wk[0], 'MMM D, YYYY')} – ${formatDateDisplay(wk[6], 'MMM D, YYYY')}`;
  } else if (ttState.view === 'month') {
    periodLabel = cursorObj.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } else {
    periodLabel = `${cy} Yearly Timetable`;
  }

  const viewRouteMap = {
    day: 'daily-planner',
    week: 'weekly-planner',
    month: 'monthly-planner',
    year: 'yearly-goals',
  };

  const viewSeg = el('div', { className: 'segmented' },
    [
      { id: 'day', label: 'Daily' },
      { id: 'week', label: 'Weekly' },
      { id: 'month', label: 'Monthly' },
      { id: 'year', label: 'Yearly' },
    ].map((v) =>
      el('button', {
        className: `segmented-btn ${ttState.view === v.id ? 'active' : ''}`,
        type: 'button',
        textContent: v.label,
        onClick: () => {
          ttState.view = v.id;
          if (params.lockNavRoute && viewRouteMap[v.id]) {
            router.navigate(viewRouteMap[v.id]);
          } else {
            rerender();
          }
        },
      })
    )
  );

  const catFilter = buildSelect('tt-cat-filter', [{ value: 'all', label: 'All Categories' }, ...categories], ttState.category);
  catFilter.style.width = 'auto';
  catFilter.addEventListener('change', (e) => {
    ttState.category = e.target.value;
    rerender();
  });

  const hoursRange = ttState.fullDayHours
    ? Array.from({ length: 24 }, (_, i) => i)
    : Array.from({ length: 17 }, (_, i) => i + 6); // 06:00..22:00

  let draggedOccurrence = null;
  let bodyEl = null;

  // Helper to render one detailed activity block card (used in Daily, Mobile Weekly, and Monthly Selected Date)
  const renderBlockCard = (occ) => {
    const master = schedules.find((s) => s.id === occ.id) || occ;
    const conflicts = findScheduleConflicts({ ...master, date: occ.occurrenceDate, recurrence: 'none' }, schedules, master.id);
    const hasConflict = conflicts.length > 0;
    const catColor = getCategoryColor(occ.category);
    const recLabel = formatRecurrenceLabel(occ);

    return el('div', {
      className: `tt-block-card ${occ.completedOnDate ? 'is-completed' : ''} ${hasConflict ? 'is-overlap' : ''}`,
      style: `border-left-color:${hasConflict ? 'var(--status-warning)' : catColor};`,
      draggable: ttState.view === 'day',
      onDragstart: (e) => {
        draggedOccurrence = occ;
        e.dataTransfer?.setData('text/plain', occ.id);
      },
      onClick: (e) => e.stopPropagation(),
    }, [
      el('div', { style: 'display:flex;align-items:flex-start;gap:10px;flex:1;min-width:0;' }, [
        el('input', {
          type: 'checkbox',
          className: 'ppa-checkbox',
          checked: Boolean(occ.completedOnDate),
          title: 'Toggle completion',
          onChange: async () => {
            await storage.toggleScheduleCompletion(master, occ.occurrenceDate);
            rerender();
          },
        }),
        el('div', { style: 'min-width:0;flex:1;' }, [
          el('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' }, [
            el('span', { className: 'tt-block-title', style: 'font-weight:600;font-size:var(--text-sm);', textContent: occ.title }),
            el('span', { className: 'badge badge-neutral', textContent: occ.category }),
            el('span', { className: `badge ${priorityBadgeClass(occ.priority)}`, textContent: occ.priority }),
            recLabel ? el('span', { className: 'badge badge-info', textContent: `↻ ${recLabel}` }) : null,
            hasConflict ? el('span', { className: 'badge badge-warning', textContent: 'Conflict' }) : null,
          ]),
          occ.description ? el('div', { style: 'font-size:var(--text-xs);color:var(--text-secondary);margin-top:3px;', textContent: occ.description }) : null,
          el('div', { style: 'font-size:11px;color:var(--text-muted);margin-top:4px;display:flex;gap:8px;flex-wrap:wrap;' }, [
            el('span', { textContent: `${formatTimeDisplay(occ.startTime, prefs.timeFormat)} – ${formatTimeDisplay(occ.endTime, prefs.timeFormat)}` }),
            occ.location ? el('span', { textContent: `• ${occ.location}` }) : null,
            occ.reminderMinutes && occ.reminderMinutes !== 'none' ? el('span', { textContent: `• ⏰ ${occ.reminderMinutes}m` }) : null,
          ]),
        ]),
      ]),
      el('div', { className: 'record-actions' }, [
        el('button', {
          className: 'icon-btn',
          type: 'button',
          title: 'Start timer',
          onClick: () => startActivityTimer({ title: occ.title, category: occ.category, scheduleId: occ.id }),
        }, createIcon('play', 14)),
        el('button', {
          className: 'icon-btn',
          type: 'button',
          title: 'Move / Reschedule',
          onClick: () => openTouchMoveModal(occ, schedules, rerender),
        }, createIcon('move', 14)),
        el('button', {
          className: 'icon-btn',
          type: 'button',
          title: 'Duplicate',
          onClick: () => openScheduleModal(master, { duplicateMode: true, onSaved: rerender }),
        }, createIcon('copy', 14)),
        el('button', {
          className: 'icon-btn',
          type: 'button',
          title: 'Edit',
          onClick: () => openScheduleModal(master, { onSaved: rerender }),
        }, createIcon('edit', 14)),
        el('button', {
          className: 'icon-btn',
          type: 'button',
          title: 'Delete',
          onClick: () => deleteScheduleWithRecurrencePrompt(master, occ.occurrenceDate, rerender),
        }, createIcon('trash', 14)),
      ]),
    ]);
  };

  if (ttState.view === 'day') {
    const dayOccs = expandScheduleOccurrences(filteredSchedules, ttState.cursorDate, ttState.cursorDate);
    const byHour = new Map();
    for (const o of dayOccs) {
      const hr = getHourFromTime(o.startTime);
      if (!byHour.has(hr)) byHour.set(hr, []);
      byHour.get(hr).push(o);
    }

    const extraEarlyLate = dayOccs.filter((o) => {
      const hr = getHourFromTime(o.startTime);
      return !hoursRange.includes(hr);
    });

    const rows = hoursRange.map((hr) => {
      const hourStr = `${String(hr).padStart(2, '0')}:00`;
      const endHourStr = `${String(Math.min(23, hr + 1)).padStart(2, '0')}:${hr === 23 ? '59' : '00'}`;
      const blocks = byHour.get(hr) || [];

      const slot = el('div', {
        className: 'tt-hour-slot',
        title: `Click to schedule at ${formatTimeDisplay(hourStr, prefs.timeFormat)}`,
        onClick: () => openScheduleModal(null, {
          defaultDate: ttState.cursorDate,
          defaultStartTime: hourStr,
          defaultEndTime: endHourStr,
          onSaved: rerender,
        }),
        onDragover: (e) => {
          e.preventDefault();
          slot.classList.add('drag-over');
        },
        onDragleave: () => slot.classList.remove('drag-over'),
        onDrop: async (e) => {
          e.preventDefault();
          slot.classList.remove('drag-over');
          if (draggedOccurrence) {
            await moveScheduleToSlot(draggedOccurrence, ttState.cursorDate, hr, schedules, rerender);
            draggedOccurrence = null;
          }
        },
      }, blocks.length > 0
        ? blocks.map(renderBlockCard)
        : [el('span', { style: 'font-size:11px;color:var(--text-faint);padding-top:4px;', textContent: 'Available — click to add block' })]);

      return el('div', { className: 'tt-hour-row' }, [
        el('div', { className: 'tt-hour-label', textContent: formatTimeDisplay(hourStr, prefs.timeFormat) }),
        slot,
      ]);
    });

    bodyEl = el('div', { style: 'display:grid;gap:14px;' }, [
      extraEarlyLate.length > 0
        ? el('div', { className: 'card', style: 'padding:14px;' }, [
            el('div', { style: 'font-size:var(--text-xs);font-weight:600;margin-bottom:8px;', textContent: 'Early / Late Activities (Outside Focus Window)' }),
            el('div', { style: 'display:grid;gap:8px;' }, extraEarlyLate.map(renderBlockCard)),
          ])
        : null,
      el('div', { className: 'tt-daily-grid' }, rows),
    ]);
  } else if (ttState.view === 'week') {
    const weekDates = getWeekDates(ttState.cursorDate, prefs.weekStart || 'monday');
    const weekOccs = expandScheduleOccurrences(filteredSchedules, weekDates[0], weekDates[6]);
    if (!weekDates.includes(ttState.selectedDate)) {
      ttState.selectedDate = weekDates.includes(today) ? today : weekDates[0];
    }

    // Desktop 7-col hourly grid
    const gridCells = [
      el('div', { className: 'tt-week-corner', textContent: 'Time' }),
      ...weekDates.map((d) => {
        const [yy, mm, dd] = d.split('-').map(Number);
        const dt = new Date(yy, mm - 1, dd);
        return el('div', { className: `tt-week-day-head ${d === today ? 'is-today' : ''}` }, [
          el('span', { style: 'font-size:11px;font-weight:600;', textContent: dt.toLocaleDateString(undefined, { weekday: 'short' }) }),
          el('span', { style: 'font-size:var(--text-xs);font-weight:700;', textContent: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }),
        ]);
      }),
    ];

    for (const hr of hoursRange) {
      const hourStr = `${String(hr).padStart(2, '0')}:00`;
      const endHourStr = `${String(Math.min(23, hr + 1)).padStart(2, '0')}:${hr === 23 ? '59' : '00'}`;
      gridCells.push(el('div', { className: 'tt-week-time-cell', textContent: formatTimeDisplay(hourStr, prefs.timeFormat) }));

      for (const d of weekDates) {
        const cellOccs = weekOccs.filter((o) => o.occurrenceDate === d && getHourFromTime(o.startTime) === hr);
        const slot = el('div', {
          className: 'tt-week-slot',
          onClick: () => openScheduleModal(null, {
            defaultDate: d,
            defaultStartTime: hourStr,
            defaultEndTime: endHourStr,
            onSaved: rerender,
          }),
          onDragover: (e) => {
            e.preventDefault();
            slot.classList.add('drag-over');
          },
          onDragleave: () => slot.classList.remove('drag-over'),
          onDrop: async (e) => {
            e.preventDefault();
            slot.classList.remove('drag-over');
            if (draggedOccurrence) {
              await moveScheduleToSlot(draggedOccurrence, d, hr, schedules, rerender);
              draggedOccurrence = null;
            }
          },
        }, cellOccs.map((occ) => {
          const master = schedules.find((s) => s.id === occ.id) || occ;
          const hasConflict = findScheduleConflicts({ ...master, date: occ.occurrenceDate, recurrence: 'none' }, schedules, master.id).length > 0;
          const catColor = getCategoryColor(occ.category);
          return el('button', {
            type: 'button',
            className: `tt-week-pill ${occ.completedOnDate ? 'is-completed' : ''} ${hasConflict ? 'is-overlap' : ''}`,
            style: `border-left-color:${hasConflict ? 'var(--status-warning)' : catColor};`,
            draggable: true,
            title: `${occ.title} (${occ.startTime}–${occ.endTime}) • Drag to reschedule or click to edit`,
            onDragstart: (e) => {
              e.stopPropagation();
              draggedOccurrence = occ;
              e.dataTransfer?.setData('text/plain', occ.id);
            },
            onClick: (e) => {
              e.stopPropagation();
              openScheduleModal(master, { onSaved: rerender });
            },
          }, [
            el('div', { style: 'font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', textContent: occ.title }),
            el('div', { style: 'font-size:10px;color:var(--text-muted);', textContent: `${formatTimeDisplay(occ.startTime, prefs.timeFormat)}${isRecurringSchedule(occ) ? ' ↻' : ''}${hasConflict ? ' ⚠' : ''}` }),
          ]);
        }));
        gridCells.push(slot);
      }
    }

    const desktopWeekBoard = el('div', { className: 'tt-week-desktop' }, [
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:var(--text-xs);color:var(--text-muted);' }, [
        el('span', { textContent: 'Tip: Drag & drop schedule blocks across days or hours to reschedule, or click any empty slot to create.' }),
        el('span', { textContent: `${weekOccs.length} scheduled block(s) this week` }),
      ]),
      el('div', { className: 'tt-week-board-wrap' }, [
        el('div', { className: 'tt-week-board' }, gridCells),
      ]),
    ]);

    // Mobile/Touch Weekly Day Agenda Layout
    const selectedDayOccs = weekOccs.filter((o) => o.occurrenceDate === ttState.selectedDate);
    const mobileWeekView = el('div', { className: 'tt-mobile-week' }, [
      el('div', { className: 'tt-day-pills' },
        weekDates.map((d) => {
          const [yy, mm, dd] = d.split('-').map(Number);
          const dt = new Date(yy, mm - 1, dd);
          const count = weekOccs.filter((o) => o.occurrenceDate === d).length;
          return el('button', {
            type: 'button',
            className: `tt-day-pill ${d === ttState.selectedDate ? 'active' : ''} ${d === today ? 'is-today' : ''}`,
            'aria-pressed': String(d === ttState.selectedDate),
            onClick: () => {
              ttState.selectedDate = d;
              rerender();
            },
          }, [
            el('span', { textContent: dt.toLocaleDateString(undefined, { weekday: 'narrow' }) }),
            el('strong', { textContent: String(dd) }),
            el('span', { style: 'font-size:9px;opacity:0.85;', textContent: count ? `${count}•` : '—' }),
          ]);
        })
      ),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title', textContent: formatDateDisplay(ttState.selectedDate, 'MMM D, YYYY') }),
          el('button', {
            className: 'btn btn-primary btn-xs',
            type: 'button',
            onClick: () => openScheduleModal(null, { defaultDate: ttState.selectedDate, onSaved: rerender }),
          }, [createIcon('plus', 13), 'Add']),
        ]),
        el('div', { className: 'card-body', style: 'display:grid;gap:10px;' },
          selectedDayOccs.length === 0
            ? [emptyState({ icon: 'clock', title: 'No schedules on this day', description: 'Tap Add to schedule a block.' })]
            : selectedDayOccs.map(renderBlockCard)
        ),
      ]),
    ]);

    bodyEl = el('div', {}, [desktopWeekBoard, mobileWeekView]);
  } else if (ttState.view === 'month') {
    const headers = prefs.weekStart === 'sunday'
      ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const cells = getMonthGridDates(cy, cm - 1, prefs.weekStart || 'monday');
    const monthOccs = expandScheduleOccurrences(filteredSchedules, cells[0].dateStr, cells[cells.length - 1].dateStr);

    const selectedOccs = monthOccs.filter((o) => o.occurrenceDate === ttState.selectedDate);
    const selectedEvents = events.filter((ev) => ev.startDate <= ttState.selectedDate && (ev.endDate || ev.startDate) >= ttState.selectedDate);
    const selectedTodos = todos.filter((t) => t.dueDate === ttState.selectedDate);

    bodyEl = el('div', { className: 'tt-month-split' }, [
      el('div', { className: 'calendar-month-grid' }, [
        ...headers.map((h) => el('div', { className: 'calendar-weekday-head', textContent: h })),
        ...cells.map((c) => {
          const dayOccs = monthOccs.filter((o) => o.occurrenceDate === c.dateStr);
          const dayEvents = events.filter((ev) => ev.startDate <= c.dateStr && (ev.endDate || ev.startDate) >= c.dateStr);
          return el('div', {
            className: `calendar-cell ${c.isCurrentMonth ? '' : 'other-month'} ${c.dateStr === today ? 'is-today' : ''} ${c.dateStr === ttState.selectedDate ? 'is-selected' : ''}`,
            style: 'cursor:pointer;',
            onClick: () => {
              ttState.selectedDate = c.dateStr;
              rerender();
            },
          }, [
            el('div', { style: 'display:flex;justify-content:space-between;align-items:center;' }, [
              el('span', { className: 'calendar-day-num', textContent: String(c.dayNumber) }),
              dayOccs.length + dayEvents.length > 0
                ? el('span', { className: 'badge badge-accent', textContent: String(dayOccs.length + dayEvents.length) })
                : null,
            ]),
            ...dayOccs.slice(0, 2).map((o) =>
              el('div', {
                className: 'calendar-chip type-schedule',
                style: `border-left-color:${getCategoryColor(o.category)};`,
                textContent: `${formatTimeDisplay(o.startTime, prefs.timeFormat)} ${o.title}`,
              })
            ),
            dayEvents.slice(0, 1).map((ev) =>
              el('div', { className: 'calendar-chip type-event', textContent: ev.title })
            ),
            dayOccs.length > 2
              ? el('span', { style: 'font-size:10px;color:var(--text-muted);', textContent: `+${dayOccs.length - 2} more` })
              : null,
          ]);
        }),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title', textContent: formatDateDisplay(ttState.selectedDate, 'MMM D, YYYY') }),
          el('button', {
            className: 'btn btn-primary btn-xs',
            type: 'button',
            onClick: () => openScheduleModal(null, { defaultDate: ttState.selectedDate, onSaved: rerender }),
          }, [createIcon('plus', 13), 'Schedule']),
        ]),
        el('div', { className: 'card-body', style: 'display:grid;gap:12px;' }, [
          selectedOccs.length === 0 && selectedEvents.length === 0 && selectedTodos.length === 0
            ? emptyState({
                icon: 'calendarDays',
                title: 'Free day',
                description: `No activities scheduled on ${formatDateDisplay(ttState.selectedDate, prefs.dateFormat)}.`,
              })
            : null,
          ...selectedOccs.map(renderBlockCard),
          selectedEvents.length > 0
            ? el('div', { style: 'display:grid;gap:6px;' }, [
                el('div', { style: 'font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;', textContent: 'Events' }),
                ...selectedEvents.map((ev) =>
                  el('div', { className: 'compact-row' }, [
                    el('span', { className: 'compact-row-title', textContent: ev.title }),
                    el('span', { className: 'badge badge-info', textContent: ev.category }),
                  ])
                ),
              ])
            : null,
          selectedTodos.length > 0
            ? el('div', { style: 'display:grid;gap:6px;' }, [
                el('div', { style: 'font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;', textContent: 'Tasks Due' }),
                ...selectedTodos.map((t) =>
                  el('div', { className: 'compact-row' }, [
                    el('span', { className: `compact-row-title ${t.status === 'completed' ? 'done' : ''}`, textContent: t.title }),
                    el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority }),
                  ])
                ),
              ])
            : null,
        ]),
      ]),
    ]);
  } else {
    // Yearly Timetable (Jan-Dec overview + events/milestones + yearly goals)
    const yearStr = String(cy);
    const yearStart = `${yearStr}-01-01`;
    const yearEnd = `${yearStr}-12-31`;
    const yearOccs = expandScheduleOccurrences(filteredSchedules, yearStart, yearEnd);
    const yearGoals = goals.filter((g) => String(g.milestoneYear || (g.targetDate || '').slice(0, 4)) === yearStr);
    const curYm = today.slice(0, 7);

    const monthCards = Array.from({ length: 12 }, (_, mIdx) => {
      const ym = `${yearStr}-${String(mIdx + 1).padStart(2, '0')}`;
      const monthName = new Date(cy, mIdx, 1).toLocaleDateString(undefined, { month: 'long' });
      const mOccs = yearOccs.filter((o) => o.occurrenceDate.startsWith(ym));
      const mEvents = events.filter((ev) => {
        const sYm = (ev.startDate || '').slice(0, 7);
        const eYm = (ev.endDate || ev.startDate || '').slice(0, 7);
        return ym >= sYm && ym <= eYm;
      });
      const mGoals = yearGoals.filter((g) => (g.targetDate || '').startsWith(ym));
      const totalMins = mOccs.reduce((sum, o) => sum + getScheduleDurationMinutes(o), 0);
      const doneCount = mOccs.filter((o) => o.completedOnDate).length;

      return el('div', {
        className: `tt-year-card ${ym === curYm ? 'is-current-month' : ''}`,
        onClick: () => {
          ttState.view = 'month';
          ttState.cursorDate = `${ym}-01`;
          ttState.selectedDate = `${ym}-01`;
          rerender();
        },
      }, [
        el('div', { style: 'display:flex;justify-content:space-between;align-items:center;' }, [
          el('strong', { style: 'font-size:var(--text-base);', textContent: monthName }),
          el('span', { className: 'badge badge-accent', textContent: `${mOccs.length} blocks` }),
        ]),
        el('div', { style: 'font-size:var(--text-xs);color:var(--text-secondary);display:grid;gap:4px;' }, [
          el('div', { textContent: `Planned: ${Math.round((totalMins / 60) * 10) / 10} hrs • Completed: ${doneCount}` }),
          el('div', { textContent: `Events & Milestones: ${mEvents.length}` }),
          mGoals.length ? el('div', { style: 'color:var(--accent-text);font-weight:600;', textContent: `🎯 ${mGoals.length} goal target(s)` }) : null,
        ]),
        mEvents.length > 0
          ? el('div', { style: 'display:flex;flex-direction:column;gap:4px;' },
              mEvents.slice(0, 2).map((ev) =>
                el('div', { className: 'calendar-chip type-event', textContent: `${ev.startDate.slice(8)}: ${ev.title}` })
              )
            )
          : null,
      ]);
    });

    bodyEl = el('div', { style: 'display:grid;gap:20px;' }, [
      el('div', { className: 'tt-year-grid' }, monthCards),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('target', 16), `${yearStr} Yearly Goals & Milestones (${yearGoals.length})`]),
          el('button', {
            className: 'btn btn-primary btn-xs',
            type: 'button',
            onClick: () => openGoalModal(null, { onSaved: rerender }),
          }, [createIcon('plus', 13), 'New Goal']),
        ]),
        el('div', { className: 'card-body' },
          yearGoals.length === 0
            ? emptyState({
                icon: 'target',
                title: `No goals targeted for ${yearStr}`,
                description: 'Create measurable yearly goals to track milestones alongside your Jan–Dec timetable.',
                actionLabel: 'Add Yearly Goal',
                onAction: () => openGoalModal(null, { onSaved: rerender }),
              })
            : el('div', { className: 'goals-grid' },
                yearGoals.map((g) => {
                  const isDone = g.status === 'Completed' || g.progress >= 100;
                  const step = Math.max(1, Math.round((g.targetValue || 100) >= 100 ? 10 : 1));
                  return el('div', { className: 'goal-card' }, [
                    el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;' }, [
                      el('div', { style: 'min-width:0;' }, [
                        el('div', { style: 'font-weight:700;font-size:var(--text-sm);', textContent: g.title }),
                        el('div', { style: 'font-size:11px;color:var(--text-muted);margin-top:2px;', textContent: `${g.category}${g.targetDate ? ` • Target ${g.targetDate}` : ''}` }),
                      ]),
                      el('span', { className: `badge ${isDone ? 'badge-success' : 'badge-accent'}`, textContent: `${g.progress}%` }),
                    ]),
                    el('div', { className: 'progress-track' }, [
                      el('div', { className: 'progress-fill', style: `width:${g.progress}%;` }),
                    ]),
                    el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:6px;' }, [
                      el('span', { style: 'font-size:11px;color:var(--text-muted);', textContent: `${g.currentValue}/${g.targetValue} ${g.unit || '%'}` }),
                      el('div', { style: 'display:flex;gap:4px;' }, [
                        !isDone
                          ? el('button', {
                              className: 'btn btn-secondary btn-xs',
                              type: 'button',
                              textContent: `+${step}`,
                              onClick: async () => {
                                const nextVal = Math.min(g.targetValue || 100, (g.currentValue || 0) + step);
                                const pct = Math.min(100, Math.round((nextVal / (g.targetValue || 100)) * 100));
                                await storage.update(COLLECTIONS.GOALS, g.id, {
                                  currentValue: nextVal,
                                  progress: pct,
                                  status: pct >= 100 ? 'Completed' : 'In Progress',
                                });
                                rerender();
                              },
                            })
                          : null,
                        el('button', {
                          className: 'icon-btn',
                          type: 'button',
                          title: 'Edit goal',
                          onClick: () => openGoalModal(g, { onSaved: rerender }),
                        }, createIcon('edit', 14)),
                      ]),
                    ]),
                  ]);
                })
              )
        ),
      ]),
    ]);
  }

  const headingMap = {
    day: 'Daily Planner',
    week: 'Weekly Planner',
    month: 'Monthly Planner',
    year: 'Yearly Goals & Timetable',
  };

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: headingMap[ttState.view] || 'Timetable' }),
        el('p', { textContent: 'Interactive Daily, Weekly, Monthly & Yearly planner with drag-and-drop, recurrence & goals' }),
      ]),
      el('div', { className: 'module-actions' }, [
        ttState.view === 'week'
          ? el('button', {
              className: 'btn btn-secondary btn-sm',
              type: 'button',
              onClick: () => copyPreviousWeekTimetable(getWeekDates(ttState.cursorDate, prefs.weekStart || 'monday'), schedules, rerender),
            }, [createIcon('copy', 14), 'Copy Prev Week'])
          : null,
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openScheduleModal(null, { defaultDate: ttState.selectedDate || ttState.cursorDate, onSaved: rerender }),
        }, [createIcon('plus', 15), 'Add Schedule']),
      ]),
    ]),
    el('div', { className: 'calendar-toolbar' }, [
      el('div', { className: 'calendar-nav' }, [
        el('button', {
          className: 'btn btn-secondary btn-sm',
          type: 'button',
          textContent: 'Today',
          onClick: () => {
            ttState.cursorDate = today;
            ttState.selectedDate = today;
            rerender();
          },
        }),
        el('button', { className: 'icon-btn', type: 'button', 'aria-label': 'Previous period', onClick: () => shiftPeriod(-1) }, createIcon('chevronLeft', 16)),
        el('span', { className: 'calendar-period-label', textContent: periodLabel }),
        el('button', { className: 'icon-btn', type: 'button', 'aria-label': 'Next period', onClick: () => shiftPeriod(1) }, createIcon('chevronRight', 16)),
      ]),
      el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
        catFilter,
        (ttState.view === 'day' || ttState.view === 'week')
          ? el('button', {
              className: `btn btn-sm ${ttState.fullDayHours ? 'btn-primary' : 'btn-secondary'}`,
              type: 'button',
              textContent: ttState.fullDayHours ? '24h View' : '06:00–22:00',
              onClick: () => {
                ttState.fullDayHours = !ttState.fullDayHours;
                rerender();
              },
            })
          : null,
        viewSeg,
      ]),
    ]),
    bodyEl
  );
}
