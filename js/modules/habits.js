/**
 * Goals & Habits Module:
 * - Goals: Create, edit, delete goals with target dates, numeric progress/units, milestones & completion tracking
 * - Habits: Preserved full habit CRUD, daily completion toggle, streaks, weekly dots & 30-day stats
 */
import { COLLECTIONS, GOAL_CATEGORIES, GOAL_STATUSES, HABIT_FREQUENCIES } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el, priorityBadgeClass } from '../utils/helpers.js';
import { addDays, formatDateDisplay, getWeekDates, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

const viewState = {
  tab: 'all', // all | goals | habits
};

export function computeHabitStats(habit) {
  const set = new Set(habit.completions || []);
  const today = todayDateStr();
  let currentStreak = 0;
  let cursor = set.has(today) ? today : addDays(today, -1);

  while (set.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  const sorted = [...set].sort();
  let bestStreak = 0;
  let run = 0;
  let prev = null;
  for (const d of sorted) {
    if (prev && addDays(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prev = d;
  }

  let last30Done = 0;
  for (let i = 0; i < 30; i++) {
    if (set.has(addDays(today, -i))) last30Done += 1;
  }
  const monthlyPct = Math.round((last30Done / 30) * 100);

  return { currentStreak, bestStreak, monthlyPct, completedToday: set.has(today) };
}

export async function openGoalModal(existing = null, { onSaved = null } = {}) {
  const titleInput = el('input', {
    className: 'form-control',
    id: 'goal-title',
    type: 'text',
    value: existing?.title || '',
    placeholder: 'e.g., Complete Semester Coursework or Read 24 Books',
  });
  const catSelect = buildSelect('goal-cat', GOAL_CATEGORIES, existing?.category || 'Academic');
  const statusSelect = buildSelect('goal-status', GOAL_STATUSES, existing?.status || 'In Progress');
  const prioSelect = buildSelect('goal-prio', ['low', 'medium', 'high', 'urgent'], existing?.priority || 'medium');
  const targetDateInput = el('input', {
    className: 'form-control',
    id: 'goal-date',
    type: 'date',
    value: existing?.targetDate || '',
  });
  const targetValInput = el('input', {
    className: 'form-control',
    id: 'goal-tval',
    type: 'number',
    min: '1',
    value: String(existing?.targetValue ?? 100),
  });
  const curValInput = el('input', {
    className: 'form-control',
    id: 'goal-cval',
    type: 'number',
    min: '0',
    value: String(existing?.currentValue ?? 0),
  });
  const unitInput = el('input', {
    className: 'form-control',
    id: 'goal-unit',
    type: 'text',
    value: existing?.unit || '%',
    placeholder: '%, hrs, chapters, tasks...',
  });
  const yearInput = el('input', {
    className: 'form-control',
    id: 'goal-year',
    type: 'number',
    min: '2020',
    max: '2100',
    value: String(existing?.milestoneYear || new Date().getFullYear()),
  });
  const descInput = el('textarea', {
    className: 'form-textarea',
    id: 'goal-desc',
    placeholder: 'Milestones, action plan, and success criteria...',
  });
  descInput.value = existing?.description || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Goal Title *', id: 'goal-title', inputEl: titleInput, full: true }),
    formField({ label: 'Category', id: 'goal-cat', inputEl: catSelect }),
    formField({ label: 'Status', id: 'goal-status', inputEl: statusSelect }),
    formField({ label: 'Priority', id: 'goal-prio', inputEl: prioSelect }),
    formField({ label: 'Target Date', id: 'goal-date', inputEl: targetDateInput }),
    formField({ label: 'Current Value', id: 'goal-cval', inputEl: curValInput }),
    formField({ label: 'Target Value', id: 'goal-tval', inputEl: targetValInput }),
    formField({ label: 'Unit', id: 'goal-unit', inputEl: unitInput }),
    formField({ label: 'Milestone Year', id: 'goal-year', inputEl: yearInput }),
    formField({ label: 'Description', id: 'goal-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      const tVal = Math.max(1, Number(targetValInput.value || 100));
      const cVal = Math.max(0, Number(curValInput.value || 0));
      const status = statusSelect.value;
      const pct = status === 'Completed' ? 100 : Math.min(100, Math.round((cVal / tVal) * 100));

      const payload = {
        title: titleInput.value,
        description: descInput.value,
        category: catSelect.value,
        status,
        priority: prioSelect.value,
        targetDate: targetDateInput.value,
        targetValue: tVal,
        currentValue: status === 'Completed' ? Math.max(cVal, tVal) : cVal,
        unit: unitInput.value || '%',
        progress: pct,
        milestoneYear: yearInput.value || String(new Date().getFullYear()),
      };

      if (existing) {
        await storage.update(COLLECTIONS.GOALS, existing.id, payload);
        showToast({ title: 'Goal updated', message: payload.title, type: 'success' });
      } else {
        await storage.create(COLLECTIONS.GOALS, payload);
        showToast({ title: 'Goal created', message: payload.title, type: 'success' });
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
    title: existing ? 'Edit Goal' : 'New Goal',
    size: 'lg',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: existing ? 'Save Changes' : 'Create Goal', onClick: handleSave }),
    ],
  });
}

export async function openHabitModal(existing = null, { onSaved = null } = {}) {
  const titleInput = el('input', { className: 'form-control', id: 'hab-title', type: 'text', value: existing?.title || '', placeholder: 'e.g., Deep Study Session' });
  const descInput = el('textarea', { className: 'form-textarea', id: 'hab-desc', placeholder: 'Why this habit matters...' });
  descInput.value = existing?.description || '';
  const freqSelect = buildSelect('hab-freq', HABIT_FREQUENCIES, existing?.frequency || 'Daily');
  const targetInput = el('input', { className: 'form-control', id: 'hab-target', type: 'number', min: '1', max: '31', value: String(existing?.target ?? 7) });
  const startInput = el('input', { className: 'form-control', id: 'hab-start', type: 'date', value: existing?.startDate || todayDateStr() });
  const remTimeInput = el('input', { className: 'form-control', id: 'hab-rem', type: 'time', value: existing?.reminderTime || '' });

  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Habit Name *', id: 'hab-title', inputEl: titleInput, full: true }),
    formField({ label: 'Frequency', id: 'hab-freq', inputEl: freqSelect }),
    formField({ label: 'Weekly Target (days)', id: 'hab-target', inputEl: targetInput }),
    formField({ label: 'Start Date', id: 'hab-start', inputEl: startInput }),
    formField({ label: 'Daily Reminder Time (optional)', id: 'hab-rem', inputEl: remTimeInput }),
    formField({ label: 'Description', id: 'hab-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      const payload = {
        title: titleInput.value,
        description: descInput.value,
        frequency: freqSelect.value,
        target: Number(targetInput.value || 1),
        startDate: startInput.value,
        reminderTime: remTimeInput.value,
        completions: existing?.completions || [],
      };
      if (existing) {
        await storage.update(COLLECTIONS.HABITS, existing.id, payload);
        showToast({ title: 'Habit updated', type: 'success' });
      } else {
        await storage.create(COLLECTIONS.HABITS, payload);
        showToast({ title: 'Habit created', type: 'success' });
      }
      closeDialog();
      if (onSaved) onSaved();
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    }
  };

  openModal({
    title: existing ? 'Edit Habit' : 'New Habit',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: existing ? 'Save Changes' : 'Create Habit', onClick: handleSave }),
    ],
  });
}

export async function toggleHabitDate(habit, dateStr) {
  return storage.toggleHabitCompletion(habit, dateStr);
}

export async function renderHabitsModule(container, params = {}) {
  if (params.tab && ['all', 'goals', 'habits'].includes(params.tab)) {
    viewState.tab = params.tab;
  }

  const [habits, goals, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.HABITS),
    storage.getAll(COLLECTIONS.GOALS),
    storage.getPreferences(),
  ]);
  const today = todayDateStr();
  const weekDates = getWeekDates(today, prefs.weekStart);
  const rerender = () => renderHabitsModule(container);

  const dayShort = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'narrow' });
  };

  const tabs = el('div', { className: 'segmented' },
    [
      { id: 'all', label: 'All' },
      { id: 'goals', label: `Goals (${goals.length})` },
      { id: 'habits', label: `Habits (${habits.length})` },
    ].map((t) =>
      el('button', {
        className: `segmented-btn ${viewState.tab === t.id ? 'active' : ''}`,
        type: 'button',
        textContent: t.label,
        onClick: () => {
          viewState.tab = t.id;
          rerender();
        },
      })
    )
  );

  // Goals Section
  const avgGoalPct = goals.length
    ? Math.round(goals.reduce((s, g) => s + Number(g.progress || 0), 0) / goals.length)
    : 0;

  const goalsSection = viewState.tab === 'habits'
    ? null
    : el('section', { style: 'margin-bottom:24px;' }, [
        el('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:10px;flex-wrap:wrap;' }, [
          el('h3', { style: 'font-size:var(--text-md);font-weight:700;display:flex;align-items:center;gap:8px;' }, [
            createIcon('target', 16),
            `Goals (${goals.length})`,
            goals.length ? el('span', { className: 'badge badge-accent', textContent: `Avg ${avgGoalPct}%` }) : null,
          ]),
          el('button', {
            className: 'btn btn-secondary btn-xs',
            type: 'button',
            onClick: () => openGoalModal(null, { onSaved: rerender }),
          }, [createIcon('plus', 13), 'Add Goal']),
        ]),
        goals.length === 0
          ? el('div', { className: 'card' }, [
              emptyState({
                icon: 'target',
                title: 'No goals set yet',
                description: 'Create measurable academic, career, or personal goals with target dates.',
                actionLabel: 'Create Goal',
                onAction: () => openGoalModal(null, { onSaved: rerender }),
              }),
            ])
          : el('div', { className: 'goals-grid' },
              goals
                .slice()
                .sort((a, b) => (a.targetDate || '9999-99-99').localeCompare(b.targetDate || '9999-99-99'))
                .map((g) => {
                  const isDone = g.status === 'Completed' || g.progress >= 100;
                  const step = Math.max(1, Math.round((g.targetValue || 100) >= 100 ? 10 : 1));
                  return el('div', { className: 'goal-card' }, [
                    el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;' }, [
                      el('div', { style: 'min-width:0;' }, [
                        el('div', { style: 'font-size:var(--text-base);font-weight:700;', textContent: g.title }),
                        el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;' }, [
                          el('span', { className: `badge ${isDone ? 'badge-success' : 'badge-accent'}`, textContent: g.status }),
                          el('span', { className: 'badge badge-neutral', textContent: g.category }),
                          el('span', { className: `badge ${priorityBadgeClass(g.priority)}`, textContent: g.priority }),
                        ]),
                      ]),
                      el('div', { className: 'record-actions' }, [
                        el('button', {
                          className: 'icon-btn',
                          type: 'button',
                          title: 'Edit goal',
                          onClick: () => openGoalModal(g, { onSaved: rerender }),
                        }, createIcon('edit', 14)),
                        el('button', {
                          className: 'icon-btn',
                          type: 'button',
                          title: 'Delete goal',
                          onClick: async () => {
                            const ok = await confirmDialog({
                              title: 'Delete Goal',
                              message: `Delete goal "${g.title}"?`,
                              confirmLabel: 'Delete',
                              danger: true,
                            });
                            if (ok) {
                              await storage.remove(COLLECTIONS.GOALS, g.id);
                              showToast({ title: 'Goal deleted', type: 'info' });
                              rerender();
                            }
                          },
                        }, createIcon('trash', 14)),
                      ]),
                    ]),
                    g.description ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-secondary);', textContent: g.description }) : null,
                    el('div', {}, [
                      el('div', { style: 'display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);margin-bottom:5px;' }, [
                        el('span', { textContent: `${g.currentValue} / ${g.targetValue} ${g.unit || '%'}` }),
                        el('strong', { textContent: `${g.progress}%` }),
                      ]),
                      el('div', { className: 'progress-track' }, [
                        el('div', { className: 'progress-fill', style: `width:${g.progress}%;background:${isDone ? 'var(--status-success)' : 'var(--accent-primary)'};` }),
                      ]),
                    ]),
                    el('div', { className: 'project-card-foot' }, [
                      el('span', { textContent: g.targetDate ? `Target ${formatDateDisplay(g.targetDate, prefs.dateFormat)}` : `Year ${g.milestoneYear || new Date().getFullYear()}` }),
                      el('div', { style: 'display:flex;gap:6px;' }, [
                        !isDone
                          ? el('button', {
                              className: 'btn btn-secondary btn-xs',
                              type: 'button',
                              textContent: `+${step} ${g.unit || '%'}`,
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
                      ]),
                    ]),
                  ]);
                })
            ),
      ]);

  // Habits Section (Preserved)
  const listEl = el('div', { className: 'record-list' });
  if (habits.length === 0) {
    listEl.appendChild(
      emptyState({
        icon: 'flame',
        title: 'No habits tracked yet',
        description: 'Define daily or weekly routines to track streaks and consistency.',
        actionLabel: 'Create Habit',
        onAction: () => openHabitModal(null, { onSaved: rerender }),
      })
    );
  } else {
    for (const h of habits) {
      const stats = computeHabitStats(h);
      const set = new Set(h.completions || []);
      const weekDoneCount = weekDates.filter((d) => set.has(d)).length;
      const target = Math.max(1, Number(h.target || 7));
      const weekPct = Math.min(100, Math.round((weekDoneCount / target) * 100));

      const weekDots = el(
        'div',
        { className: 'habit-week-dots' },
        weekDates.map((d) =>
          el('button', {
            type: 'button',
            className: `habit-day-btn ${set.has(d) ? 'done' : ''}`,
            title: d,
            onClick: async () => {
              await toggleHabitDate(h, d);
              rerender();
            },
          }, [
            el('span', { textContent: dayShort(d) }),
          ])
        )
      );

      listEl.appendChild(
        el('div', { className: 'record-row' }, [
          el('div', { className: 'record-main' }, [
            el('div', { className: 'record-content' }, [
              el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
                el('span', { className: 'record-title', textContent: h.title }),
                el('span', { className: 'badge badge-accent', textContent: `${stats.currentStreak}d streak` }),
                el('span', { className: 'badge badge-neutral', textContent: `Best: ${stats.bestStreak}d` }),
                el('span', { className: 'badge badge-success', textContent: `30d: ${stats.monthlyPct}%` }),
                el('span', { className: 'badge badge-neutral', textContent: `${h.frequency} (${weekDoneCount}/${target} wk)` }),
              ]),
              h.description ? el('div', { className: 'record-desc', textContent: h.description }) : null,
              el('div', { style: 'margin-top:10px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;' }, [
                weekDots,
                el('div', { style: 'flex:1;min-width:120px;max-width:200px;' }, [
                  el('div', { className: 'progress-track' }, [
                    el('div', { className: 'progress-fill', style: `width:${weekPct}%;` }),
                  ]),
                ]),
              ]),
            ]),
          ]),
          el('div', { className: 'record-actions' }, [
            el('button', {
              className: `btn btn-xs ${stats.completedToday ? 'btn-primary' : 'btn-secondary'}`,
              type: 'button',
              onClick: async () => {
                await toggleHabitDate(h, today);
                rerender();
              },
            }, [createIcon('check', 13), stats.completedToday ? 'Done Today' : 'Mark Today']),
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Edit habit',
              onClick: () => openHabitModal(h, { onSaved: rerender }),
            }, createIcon('edit', 15)),
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Delete habit',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Delete Habit',
                  message: `Delete habit "${h.title}" and its completion history?`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (ok) {
                  await storage.remove(COLLECTIONS.HABITS, h.id);
                  showToast({ title: 'Habit deleted', type: 'info' });
                  rerender();
                }
              },
            }, createIcon('trash', 15)),
          ]),
        ])
      );
    }
  }

  const habitsSection = viewState.tab === 'goals'
    ? null
    : el('section', {}, [
        el('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:10px;flex-wrap:wrap;' }, [
          el('h3', { style: 'font-size:var(--text-md);font-weight:700;display:flex;align-items:center;gap:8px;' }, [
            createIcon('flame', 16),
            `Daily Habits (${habits.filter((h) => (h.completions || []).includes(today)).length}/${habits.length} done today)`,
          ]),
          el('button', {
            className: 'btn btn-secondary btn-xs',
            type: 'button',
            onClick: () => openHabitModal(null, { onSaved: rerender }),
          }, [createIcon('plus', 13), 'Add Habit']),
        ]),
        listEl,
      ]);

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Goals & Habits' }),
        el('p', { textContent: `${goals.filter((g) => g.status === 'Completed').length}/${goals.length} goals achieved • ${habits.filter((h) => (h.completions || []).includes(today)).length}/${habits.length} habits checked today` }),
      ]),
      el('div', { className: 'module-actions' }, [
        tabs,
        el('button', {
          className: 'btn btn-secondary btn-sm',
          type: 'button',
          onClick: () => openHabitModal(null, { onSaved: rerender }),
        }, [createIcon('flame', 14), 'New Habit']),
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openGoalModal(null, { onSaved: rerender }),
        }, [createIcon('target', 14), 'New Goal']),
      ]),
    ]),
    ...[goalsSection, habitsSection].filter(Boolean)
  );
}
