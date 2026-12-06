/**
 * Module 8: Habit Tracker (CRUD, daily completion toggle, streaks, weekly & monthly stats).
 */
import { COLLECTIONS, HABIT_FREQUENCIES } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el } from '../utils/helpers.js';
import { addDays, getWeekDates, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

export function computeHabitStats(habit) {
  const set = new Set(habit.completions || []);
  const today = todayDateStr();
  let currentStreak = 0;
  let cursor = set.has(today) ? today : addDays(today, -1);

  while (set.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  // Best streak across sorted dates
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

  // Last 30 days consistency
  let last30Done = 0;
  for (let i = 0; i < 30; i++) {
    if (set.has(addDays(today, -i))) last30Done += 1;
  }
  const monthlyPct = Math.round((last30Done / 30) * 100);

  return { currentStreak, bestStreak, monthlyPct, completedToday: set.has(today) };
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

export async function renderHabitsModule(container) {
  const [habits, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.HABITS),
    storage.getPreferences(),
  ]);
  const today = todayDateStr();
  const weekDates = getWeekDates(today, prefs.weekStart);
  const rerender = () => renderHabitsModule(container);

  const dayShort = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'narrow' });
  };

  const listEl = el('div', { className: 'record-list' });
  if (habits.length === 0) {
    listEl.appendChild(
      emptyState({
        icon: 'flame',
        title: 'No habits tracked yet',
        description: 'Define your own daily or weekly routines to track streaks and consistency.',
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

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Habit Tracker' }),
        el('p', { textContent: `${habits.filter((h) => (h.completions || []).includes(today)).length} of ${habits.length} completed today` }),
      ]),
      el('div', { className: 'module-actions' }, [
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openHabitModal(null, { onSaved: rerender }),
        }, [createIcon('plus', 15), 'New Habit']),
      ]),
    ]),
    listEl
  );
}
