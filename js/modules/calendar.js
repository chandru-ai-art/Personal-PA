/**
 * Unified Calendar View (Daily, Weekly, Monthly, Agenda) combining Schedules, Events, and Tasks.
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el } from '../utils/helpers.js';
import { addDays, formatDateDisplay, formatTimeDisplay, getMonthGridDates, getWeekDates, todayDateStr, toLocalDateStr } from '../utils/dates.js';
import { expandScheduleOccurrences } from '../utils/recurrence.js';
import { createIcon } from '../ui/icons.js';
import { emptyState } from '../ui/components.js';
import { openScheduleModal } from './schedules.js';
import { openEventModal } from './events.js';
import { openTodoModal } from './todos.js';

const calState = {
  view: null, // initialized from preferences
  cursorDate: todayDateStr(),
  selectedDate: todayDateStr(),
};

function getItemsForDate(dateStr, scheduleOccs, events, todos, schedulesRaw) {
  const items = [];
  for (const s of scheduleOccs) {
    if ((s.occurrenceDate || s.date) === dateStr) {
      const master = schedulesRaw.find((m) => m.id === s.id) || s;
      items.push({ kind: 'schedule', time: s.startTime || '', title: s.title, data: master });
    }
  }
  for (const ev of events) {
    const start = ev.startDate;
    const end = ev.endDate || ev.startDate;
    if (dateStr >= start && dateStr <= end) {
      items.push({ kind: 'event', time: ev.startTime || '', title: ev.title, data: ev });
    }
  }
  for (const t of todos) {
    if (t.dueDate === dateStr) {
      items.push({ kind: 'task', time: t.dueTime || '', title: t.title, data: t });
    }
  }
  return items.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
}

export async function renderCalendarModule(container) {
  const [schedules, events, todos, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getPreferences(),
  ]);

  if (!calState.view) calState.view = prefs.defaultCalendarView || 'month';
  const rerender = () => renderCalendarModule(container);
  const today = todayDateStr();

  const [cy, cm, cd] = calState.cursorDate.split('-').map(Number);
  const cursorObj = new Date(cy, cm - 1, cd);

  const shiftPeriod = (dir) => {
    if (calState.view === 'month') {
      const next = new Date(cy, cm - 1 + dir, 1);
      calState.cursorDate = toLocalDateStr(next);
    } else if (calState.view === 'week') {
      calState.cursorDate = addDays(calState.cursorDate, dir * 7);
    } else {
      calState.cursorDate = addDays(calState.cursorDate, dir);
    }
    rerender();
  };

  const openItemEditor = (item) => {
    if (item.kind === 'schedule') openScheduleModal(item.data, { onSaved: rerender });
    else if (item.kind === 'event') openEventModal(item.data, { onSaved: rerender });
    else openTodoModal(item.data, { onSaved: rerender });
  };

  let periodLabel = '';
  if (calState.view === 'month') {
    periodLabel = cursorObj.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } else if (calState.view === 'week') {
    const wk = getWeekDates(calState.cursorDate, prefs.weekStart);
    periodLabel = `${formatDateDisplay(wk[0], 'MMM D, YYYY')} – ${formatDateDisplay(wk[6], 'MMM D, YYYY')}`;
  } else if (calState.view === 'day') {
    periodLabel = cursorObj.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  } else {
    periodLabel = 'Upcoming Agenda (30 days)';
  }

  const viewSeg = el('div', { className: 'segmented' },
    [
      { id: 'day', label: 'Daily' },
      { id: 'week', label: 'Weekly' },
      { id: 'month', label: 'Monthly' },
      { id: 'agenda', label: 'Agenda' },
    ].map((v) =>
      el('button', {
        className: `segmented-btn ${calState.view === v.id ? 'active' : ''}`,
        type: 'button',
        textContent: v.label,
        onClick: () => {
          calState.view = v.id;
          rerender();
        },
      })
    )
  );

  let bodyEl;
  if (calState.view === 'month') {
    const headers = prefs.weekStart === 'sunday'
      ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const cells = getMonthGridDates(cy, cm - 1, prefs.weekStart);
    const monthOccs = expandScheduleOccurrences(schedules, cells[0].dateStr, cells[cells.length - 1].dateStr);

    const selectedDate = calState.selectedDate || today;
    const selectedItems = getItemsForDate(selectedDate, monthOccs, events, todos, schedules);

    const monthGridEl = el('div', { className: 'calendar-month-grid' }, [
      ...headers.map((h) => el('div', { className: 'calendar-weekday-head', textContent: h })),
      ...cells.map((c) => {
        const items = getItemsForDate(c.dateStr, monthOccs, events, todos, schedules);
        return el('div', {
          className: `calendar-cell ${c.isCurrentMonth ? '' : 'other-month'} ${c.dateStr === today ? 'is-today' : ''} ${c.dateStr === selectedDate ? 'is-selected' : ''}`,
          role: 'button',
          tabIndex: 0,
          'aria-label': `${c.dateStr}, ${items.length} item${items.length === 1 ? '' : 's'}`,
          'aria-pressed': String(c.dateStr === selectedDate),
          onKeyDown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              calState.selectedDate = c.dateStr;
              rerender();
            }
          },
          onClick: (e) => {
            if (e.target.closest('button')) return;
            calState.selectedDate = c.dateStr;
            rerender();
          },
        }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:center;' }, [
            el('span', { className: 'calendar-day-num', textContent: String(c.dayNumber) }),
            el('button', {
              className: 'icon-btn',
              style: 'width:20px;height:20px;opacity:0.65;',
              type: 'button',
              title: `Add schedule on ${c.dateStr}`,
              onClick: () => openScheduleModal(null, { defaultDate: c.dateStr, onSaved: rerender }),
            }, createIcon('plus', 12)),
          ]),
          items.length > 0
            ? el('div', { className: 'calendar-dot-row', 'aria-hidden': 'true' },
                items.slice(0, 3).map((item) => el('span', { className: `calendar-dot type-${item.kind}` }))
              )
            : null,
          ...items.slice(0, 3).map((item) =>
            el('button', {
              type: 'button',
              className: `calendar-chip type-${item.kind}`,
              title: item.title,
              textContent: `${item.time ? `${formatTimeDisplay(item.time, prefs.timeFormat)} ` : ''}${item.title}`,
              onClick: () => openItemEditor(item),
            })
          ),
          items.length > 3
            ? el('span', { style: 'font-size:10px;color:var(--text-muted);padding-left:4px;', textContent: `+${items.length - 3} more` })
            : null,
        ]);
      }),
    ]);

    const selectedLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    const mobileAgendaEl = el('div', { className: 'calendar-mobile-agenda' }, [
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;' }, [
        el('strong', { style: 'font-size:15px;color:var(--text-primary);', textContent: selectedLabel }),
        el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
          el('button', { className: 'btn btn-secondary btn-xs', type: 'button', textContent: '+ Block', onClick: () => openScheduleModal(null, { defaultDate: selectedDate, onSaved: rerender }) }),
          el('button', { className: 'btn btn-secondary btn-xs', type: 'button', textContent: '+ Event', onClick: () => openEventModal(null, { defaultDate: selectedDate, onSaved: rerender }) }),
          el('button', { className: 'btn btn-secondary btn-xs', type: 'button', textContent: '+ Task', onClick: () => openTodoModal(null, { defaultDate: selectedDate, onSaved: rerender }) }),
        ]),
      ]),
      selectedItems.length === 0
        ? el('p', { style: 'font-size:13px;color:var(--text-muted);padding:6px 0;', textContent: 'No items scheduled on this day.' })
        : el('div', { className: 'compact-list' },
            selectedItems.map((item) =>
              el('div', { className: 'compact-row', style: 'cursor:pointer;', onClick: () => openItemEditor(item) }, [
                el('div', { className: 'compact-row-main' }, [
                  el('span', { className: `badge ${item.kind === 'schedule' ? 'badge-accent' : item.kind === 'event' ? 'badge-info' : 'badge-warning'}`, textContent: item.kind }),
                  el('span', { className: 'compact-row-title', textContent: item.title }),
                ]),
                el('span', { style: 'font-size:12px;color:var(--text-muted);', textContent: item.time ? formatTimeDisplay(item.time, prefs.timeFormat) : 'All day' }),
              ])
            )
          ),
    ]);

    bodyEl = el('div', {}, [monthGridEl, mobileAgendaEl]);
  } else if (calState.view === 'week') {
    const wk = getWeekDates(calState.cursorDate, prefs.weekStart);
    const weekOccs = expandScheduleOccurrences(schedules, wk[0], wk[6]);
    bodyEl = el('div', { className: 'calendar-week-grid' },
      wk.map((d) => {
        const [yy, mm, dd] = d.split('-').map(Number);
        const label = new Date(yy, mm - 1, dd).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
        const items = getItemsForDate(d, weekOccs, events, todos, schedules);
        return el('div', { className: `calendar-day-col ${d === today ? 'is-today' : ''}` }, [
          el('div', { className: 'calendar-day-col-head' }, [
            el('span', { textContent: label }),
            el('button', {
              className: 'icon-btn',
              style: 'width:24px;height:24px;',
              type: 'button',
              title: 'Add schedule',
              onClick: () => openScheduleModal(null, { defaultDate: d, onSaved: rerender }),
            }, createIcon('plus', 13)),
          ]),
          el('div', { className: 'calendar-day-col-body' },
            items.length === 0
              ? [el('span', { style: 'font-size:11px;color:var(--text-faint);', textContent: 'Free day' })]
              : items.map((item) =>
                  el('button', {
                    type: 'button',
                    className: `calendar-chip type-${item.kind}`,
                    textContent: `${item.time ? `${formatTimeDisplay(item.time, prefs.timeFormat)} ` : ''}${item.title}`,
                    onClick: () => openItemEditor(item),
                  })
                )
          ),
        ]);
      })
    );
  } else if (calState.view === 'day') {
    const dayOccs = expandScheduleOccurrences(schedules, calState.cursorDate, calState.cursorDate);
    const items = getItemsForDate(calState.cursorDate, dayOccs, events, todos, schedules);
    bodyEl = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('h3', { className: 'card-title', textContent: periodLabel }),
        el('div', { style: 'display:flex;gap:8px;' }, [
          el('button', { className: 'btn btn-secondary btn-xs', type: 'button', textContent: '+ Schedule', onClick: () => openScheduleModal(null, { defaultDate: calState.cursorDate, onSaved: rerender }) }),
          el('button', { className: 'btn btn-secondary btn-xs', type: 'button', textContent: '+ Event', onClick: () => openEventModal(null, { defaultDate: calState.cursorDate, onSaved: rerender }) }),
          el('button', { className: 'btn btn-secondary btn-xs', type: 'button', textContent: '+ Task', onClick: () => openTodoModal(null, { defaultDate: calState.cursorDate, onSaved: rerender }) }),
        ]),
      ]),
      el('div', { className: 'card-body' },
        items.length === 0
          ? emptyState({ icon: 'calendarDays', title: 'Nothing scheduled for this day', description: 'Use the quick buttons above to schedule time blocks, events, or tasks.' })
          : el('div', { className: 'record-list' },
              items.map((item) =>
                el('div', { className: 'compact-row', style: 'cursor:pointer;', onClick: () => openItemEditor(item) }, [
                  el('div', { className: 'compact-row-main' }, [
                    el('span', { className: `badge ${item.kind === 'schedule' ? 'badge-accent' : item.kind === 'event' ? 'badge-info' : 'badge-warning'}`, textContent: item.kind }),
                    el('span', { className: 'compact-row-title', textContent: item.title }),
                  ]),
                  el('span', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: item.time ? formatTimeDisplay(item.time, prefs.timeFormat) : 'All day' }),
                ])
              )
            )
      ),
    ]);
  } else {
    // Agenda (next 30 days)
    const rows = [];
    const agendaOccs = expandScheduleOccurrences(schedules, calState.cursorDate, addDays(calState.cursorDate, 29));
    for (let i = 0; i < 30; i++) {
      const d = addDays(calState.cursorDate, i);
      const items = getItemsForDate(d, agendaOccs, events, todos, schedules);
      if (items.length > 0) {
        rows.push(
          el('div', { className: 'card', style: 'padding:14px;' }, [
            el('div', { style: 'font-size:var(--text-xs);font-weight:700;color:var(--text-secondary);margin-bottom:8px;', textContent: `${formatDateDisplay(d, 'MMM D, YYYY')}${d === today ? ' (Today)' : ''}` }),
            el('div', { className: 'compact-list' },
              items.map((item) =>
                el('div', { className: 'compact-row', style: 'cursor:pointer;', onClick: () => openItemEditor(item) }, [
                  el('div', { className: 'compact-row-main' }, [
                    el('span', { className: `badge ${item.kind === 'schedule' ? 'badge-accent' : item.kind === 'event' ? 'badge-info' : 'badge-warning'}`, textContent: item.kind }),
                    el('span', { className: 'compact-row-title', textContent: item.title }),
                  ]),
                  el('span', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: item.time ? formatTimeDisplay(item.time, prefs.timeFormat) : 'All day' }),
                ])
              )
            ),
          ])
        );
      }
    }
    bodyEl = rows.length
      ? el('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, rows)
      : emptyState({ icon: 'calendarDays', title: 'No upcoming items in next 30 days', description: 'Schedules, events, and dated tasks appear here automatically.' });
  }

  container.replaceChildren(
    el('div', { className: 'calendar-toolbar' }, [
      el('div', { className: 'calendar-nav' }, [
        el('button', { className: 'btn btn-secondary btn-sm', type: 'button', textContent: 'Today', onClick: () => { calState.cursorDate = today; rerender(); } }),
        el('button', { className: 'icon-btn', type: 'button', 'aria-label': 'Previous period', onClick: () => shiftPeriod(-1) }, createIcon('chevronLeft', 16)),
        el('span', { className: 'calendar-period-label', textContent: periodLabel }),
        el('button', { className: 'icon-btn', type: 'button', 'aria-label': 'Next period', onClick: () => shiftPeriod(1) }, createIcon('chevronRight', 16)),
      ]),
      el('div', { className: 'calendar-legend' }, [
        el('span', {}, [el('span', { className: 'legend-dot', style: 'background:var(--accent-primary);' }), 'Schedules']),
        el('span', {}, [el('span', { className: 'legend-dot', style: 'background:var(--status-info);' }), 'Events']),
        el('span', {}, [el('span', { className: 'legend-dot', style: 'background:var(--status-warning);' }), 'Tasks']),
      ]),
      viewSeg,
    ]),
    bodyEl
  );
}
