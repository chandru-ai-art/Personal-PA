/**
 * Module 2: My Day Workspace (Today's schedules, tasks, events, overdue rescheduling, daily progress).
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el, priorityBadgeClass, priorityWeight } from '../utils/helpers.js';
import { formatDateDisplay, formatTimeDisplay, todayDateStr } from '../utils/dates.js';
import { expandScheduleOccurrences } from '../utils/recurrence.js';
import { createIcon } from '../ui/icons.js';
import { emptyState } from '../ui/components.js';
import { closeDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';
import { openScheduleModal } from './schedules.js';
import { openTodoModal, toggleTodoComplete } from './todos.js';

function openMoveDateModal(task, onSaved) {
  const dateInput = el('input', { className: 'form-control', type: 'date', value: todayDateStr() });
  openModal({
    title: `Reschedule "${task.title}"`,
    content: el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', textContent: 'Move task to date' }),
      dateInput,
    ]),
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', {
        className: 'btn btn-primary',
        type: 'button',
        textContent: 'Move Task',
        onClick: async () => {
          await storage.update(COLLECTIONS.TODOS, task.id, { dueDate: dateInput.value, myDay: dateInput.value === todayDateStr() });
          closeDialog();
          showToast({ title: 'Task rescheduled', message: `Moved to ${dateInput.value}`, type: 'success' });
          if (onSaved) onSaved();
        },
      }),
    ],
  });
}

export async function renderMyDayModule(container) {
  const [schedules, todos, events, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getPreferences(),
  ]);

  const today = todayDateStr();
  const rerender = () => renderMyDayModule(container);

  const todaySchedules = expandScheduleOccurrences(schedules, today, today);

  const myDayTasks = todos
    .filter((t) => t.myDay || t.dueDate === today)
    .sort((a, b) => priorityWeight(b.priority) - priorityWeight(a.priority));

  const overdueTasks = todos.filter((t) => t.dueDate && t.dueDate < today && t.status !== 'completed');
  const todayEvents = events.filter((e) => e.startDate <= today && (e.endDate || e.startDate) >= today);

  const pendingToday = myDayTasks.filter((t) => t.status !== 'completed');
  const completedTodayTasks = myDayTasks.filter((t) => t.status === 'completed');
  const completedTodaySchedules = todaySchedules.filter((s) => s.completedOnDate || s.effectiveStatus === 'Completed');

  const totalItems = todaySchedules.length + myDayTasks.length;
  const doneItems = completedTodaySchedules.length + completedTodayTasks.length;
  const progressPct = totalItems ? Math.round((doneItems / totalItems) * 100) : 0;

  const dailyPriorities = pendingToday.filter((t) => t.important || t.priority === 'urgent' || t.priority === 'high');

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'My Day' }),
        el('p', { textContent: `${formatDateDisplay(today, 'MMM D, YYYY')} • ${doneItems}/${totalItems} planned items completed (${progressPct}%)` }),
      ]),
      el('div', { className: 'module-actions' }, [
        el('button', {
          className: 'btn btn-secondary btn-sm',
          type: 'button',
          onClick: () => openScheduleModal(null, { defaultDate: today, onSaved: rerender }),
        }, [createIcon('plus', 15), 'Add Schedule']),
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openTodoModal(null, { defaultDate: today, defaultMyDay: true, onSaved: rerender }),
        }, [createIcon('plus', 15), 'Add My Day Task']),
      ]),
    ]),
    el('div', { className: 'card', style: 'padding:16px;margin-bottom:20px;' }, [
      el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);margin-bottom:8px;' }, [
        el('span', { style: 'font-weight:600;', textContent: 'Daily Progress' }),
        el('strong', { textContent: `${progressPct}%` }),
      ]),
      el('div', { className: 'progress-track' }, [
        el('div', { className: 'progress-fill', style: `width:${progressPct}%;` }),
      ]),
    ]),
    el('div', { className: 'dashboard-grid' }, [
      // Today's Schedules
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('clock', 16), `Today's Schedules (${todaySchedules.length})`]),
        ]),
        el('div', { className: 'card-body' },
          todaySchedules.length === 0
            ? emptyState({ icon: 'clock', title: 'No schedules today', description: 'Plan your time blocks for today.' })
            : el('div', { className: 'compact-list' },
                todaySchedules.map((s) => {
                  const master = schedules.find((x) => x.id === s.id) || s;
                  const isDone = Boolean(s.completedOnDate || s.effectiveStatus === 'Completed');
                  return el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('input', {
                        type: 'checkbox',
                        className: 'ppa-checkbox',
                        checked: isDone,
                        onChange: async () => {
                          await storage.toggleScheduleCompletion(master, today);
                          rerender();
                        },
                      }),
                      el('div', { style: 'min-width:0;' }, [
                        el('div', { className: `compact-row-title ${isDone ? 'done' : ''}`, textContent: s.title }),
                        el('div', { style: 'font-size:11px;color:var(--text-muted);', textContent: `${formatTimeDisplay(s.startTime, prefs.timeFormat)} – ${formatTimeDisplay(s.endTime, prefs.timeFormat)} • ${s.category}` }),
                      ]),
                    ]),
                    el('span', { className: `badge ${priorityBadgeClass(s.priority)}`, textContent: s.priority }),
                  ]);
                })
              )
        ),
      ]),

      // Daily Priorities & Today's Tasks
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('checkSquare', 16), `Today's Tasks (${pendingToday.length} pending)`]),
        ]),
        el('div', { className: 'card-body' },
          pendingToday.length === 0
            ? emptyState({ icon: 'checkSquare', title: 'All tasks for today complete!', description: 'Great job staying on top of your daily plan.' })
            : el('div', { className: 'compact-list' },
                pendingToday.map((t) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('input', {
                        type: 'checkbox',
                        className: 'ppa-checkbox',
                        checked: false,
                        onChange: async () => {
                          await toggleTodoComplete(t);
                          rerender();
                        },
                      }),
                      el('span', { className: 'compact-row-title', textContent: t.title }),
                    ]),
                    el('div', { style: 'display:flex;align-items:center;gap:6px;' }, [
                      el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority }),
                      el('button', {
                        className: 'btn btn-ghost btn-xs',
                        type: 'button',
                        textContent: 'Move',
                        title: 'Move to another date',
                        onClick: () => openMoveDateModal(t, rerender),
                      }),
                    ]),
                  ])
                )
              )
        ),
      ]),

      // Daily Priorities Highlight + Today Events
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('star', 16), `Daily Priorities (${dailyPriorities.length}) & Events (${todayEvents.length})`]),
        ]),
        el('div', { className: 'card-body', style: 'display:grid;gap:10px;' }, [
          ...dailyPriorities.map((t) =>
            el('div', { className: 'compact-row' }, [
              el('span', { className: 'compact-row-title', textContent: t.title }),
              el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority }),
            ])
          ),
          ...todayEvents.map((ev) =>
            el('div', { className: 'compact-row' }, [
              el('span', { className: 'compact-row-title', textContent: ev.title }),
              el('span', { className: 'badge badge-info', textContent: `Event • ${ev.category}` }),
            ])
          ),
          dailyPriorities.length === 0 && todayEvents.length === 0
            ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'No high-priority tasks or events today.' })
            : null,
        ]),
      ]),

      // Overdue + Completed Today
      el('div', { className: 'card col-span-6' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('alertTriangle', 16), `Overdue (${overdueTasks.length}) & Completed (${completedTodayTasks.length})`]),
        ]),
        el('div', { className: 'card-body', style: 'display:grid;gap:12px;' }, [
          overdueTasks.length > 0
            ? el('div', { className: 'compact-list' },
                overdueTasks.map((t) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', { className: 'compact-row-main' }, [
                      el('input', {
                        type: 'checkbox',
                        className: 'ppa-checkbox',
                        checked: false,
                        onChange: async () => {
                          await toggleTodoComplete(t);
                          rerender();
                        },
                      }),
                      el('div', { style: 'min-width:0;' }, [
                        el('div', { className: 'compact-row-title', textContent: t.title }),
                        el('div', { style: 'font-size:11px;color:var(--status-danger);', textContent: `Was due ${t.dueDate}` }),
                      ]),
                    ]),
                    el('div', { style: 'display:flex;gap:4px;' }, [
                      el('button', {
                        className: 'btn btn-secondary btn-xs',
                        type: 'button',
                        textContent: 'Today',
                        onClick: async () => {
                          await storage.update(COLLECTIONS.TODOS, t.id, { dueDate: today, myDay: true });
                          rerender();
                        },
                      }),
                      el('button', {
                        className: 'btn btn-ghost btn-xs',
                        type: 'button',
                        textContent: 'Reschedule',
                        onClick: () => openMoveDateModal(t, rerender),
                      }),
                    ]),
                  ])
                )
              )
            : el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'No overdue tasks!' }),

          completedTodayTasks.length > 0
            ? el('div', {}, [
                el('div', { style: 'font-size:11px;font-weight:600;color:var(--text-muted);margin-bottom:6px;text-transform:uppercase;', textContent: 'Completed Today' }),
                el('div', { className: 'compact-list' },
                  completedTodayTasks.map((t) =>
                    el('div', { className: 'compact-row' }, [
                      el('div', { className: 'compact-row-main' }, [
                        el('input', {
                          type: 'checkbox',
                          className: 'ppa-checkbox',
                          checked: true,
                          onChange: async () => {
                            await toggleTodoComplete(t);
                            rerender();
                          },
                        }),
                        el('span', { className: 'compact-row-title done', textContent: t.title }),
                      ]),
                    ])
                  )
                ),
              ])
            : null,
        ]),
      ]),
    ])
  );
}
