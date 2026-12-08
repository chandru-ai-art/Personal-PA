/**
 * Time Tracker Module:
 * - Persistent live stopwatch timer stored in IndexedDB (sync_meta/active_timer)
 * - Quick start from any Schedule or Task, or custom activity
 * - Manual time entry logging
 * - Daily & Weekly summaries + category distribution chart synced to Google Sheets (Time_Logs)
 */
import { COLLECTIONS, SCHEDULE_CATEGORIES, getCategoryColor } from '../utils/constants.js';
import { idb } from '../database/indexeddb.js';
import { storage } from '../database/storage-service.js';
import { el } from '../utils/helpers.js';
import { addDays, formatDateDisplay, formatTimeDisplay, getWeekDates, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { renderBarChart, renderDonutChart } from '../ui/charts.js';
import { showToast } from '../ui/toast.js';

const ACTIVE_TIMER_META_ID = 'active_timer';
let liveTickInterval = null;

export function formatDurationHms(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationShort(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h === 0 && m === 0) return `${sec}s`;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export async function getActiveTimer() {
  const rec = await idb.get('sync_meta', ACTIVE_TIMER_META_ID);
  if (!rec || !rec.running && !rec.accumulatedSeconds) return null;
  return rec;
}

export function getElapsedSeconds(timer) {
  if (!timer) return 0;
  const base = Number(timer.accumulatedSeconds || 0);
  if (timer.running && timer.startedAtMs) {
    return base + Math.max(0, Math.floor((Date.now() - timer.startedAtMs) / 1000));
  }
  return base;
}

export async function startActivityTimer({ title, category = 'Work', scheduleId = '', taskId = '' }) {
  const existing = await getActiveTimer();
  if (existing && (existing.running || getElapsedSeconds(existing) > 0)) {
    const ok = await confirmDialog({
      title: 'Replace Active Timer?',
      message: `A timer for "${existing.title}" (${formatDurationHms(getElapsedSeconds(existing))}) is already active. Save it before starting "${title}"?`,
      confirmLabel: 'Save & Switch',
      cancelLabel: 'Cancel',
    });
    if (!ok) return false;
    await stopAndSaveTimer();
  }

  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const state = {
    id: ACTIVE_TIMER_META_ID,
    title: String(title || 'Focus Session').trim() || 'Focus Session',
    category: category || 'Work',
    scheduleId: scheduleId || '',
    taskId: taskId || '',
    date: todayDateStr(),
    initialStartTime: hhmm,
    startedAtMs: Date.now(),
    accumulatedSeconds: 0,
    running: true,
    notes: '',
  };
  await idb.put('sync_meta', state);
  showToast({ title: 'Timer started', message: state.title, type: 'success' });
  window.dispatchEvent(new CustomEvent('timer:changed', { detail: state }));
  return true;
}

export async function pauseOrResumeTimer() {
  const timer = await getActiveTimer();
  if (!timer) return null;
  if (timer.running) {
    const elapsed = getElapsedSeconds(timer);
    const updated = {
      ...timer,
      accumulatedSeconds: elapsed,
      startedAtMs: null,
      running: false,
    };
    await idb.put('sync_meta', updated);
    window.dispatchEvent(new CustomEvent('timer:changed', { detail: updated }));
    return updated;
  }
  const updated = {
    ...timer,
    startedAtMs: Date.now(),
    running: true,
  };
  await idb.put('sync_meta', updated);
  window.dispatchEvent(new CustomEvent('timer:changed', { detail: updated }));
  return updated;
}

export async function discardActiveTimer() {
  await idb.delete('sync_meta', ACTIVE_TIMER_META_ID);
  window.dispatchEvent(new CustomEvent('timer:changed', { detail: null }));
}

export async function stopAndSaveTimer(notesOverride = '') {
  const timer = await getActiveTimer();
  if (!timer) return null;
  const durationSeconds = Math.max(1, getElapsedSeconds(timer));
  const now = new Date();
  const endHhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const created = await storage.create(COLLECTIONS.TIME_LOGS, {
    title: timer.title,
    category: timer.category || 'Other',
    scheduleId: timer.scheduleId || '',
    taskId: timer.taskId || '',
    date: timer.date || todayDateStr(),
    startTime: timer.initialStartTime || '',
    endTime: endHhmm,
    durationSeconds,
    notes: notesOverride || timer.notes || '',
    status: 'completed',
  });

  await idb.delete('sync_meta', ACTIVE_TIMER_META_ID);
  window.dispatchEvent(new CustomEvent('timer:changed', { detail: null }));
  showToast({
    title: 'Time session logged',
    message: `${timer.title} (${formatDurationShort(durationSeconds)})`,
    type: 'success',
  });
  return created;
}

export async function openManualTimeLogModal(existing = null, { onSaved = null } = {}) {
  const prefs = await storage.getPreferences();
  const categories = [...new Set([...SCHEDULE_CATEGORIES, ...(prefs.customScheduleCategories || [])])];

  const titleInput = el('input', {
    className: 'form-control',
    id: 'tlog-title',
    type: 'text',
    value: existing?.title || '',
    placeholder: 'What did you work on?',
  });
  const catSelect = buildSelect('tlog-cat', categories, existing?.category || 'Study');
  const dateInput = el('input', {
    className: 'form-control',
    id: 'tlog-date',
    type: 'date',
    value: existing?.date || todayDateStr(),
  });
  const minsDefault = existing ? Math.max(1, Math.round((existing.durationSeconds || 0) / 60)) : 30;
  const minsInput = el('input', {
    className: 'form-control',
    id: 'tlog-mins',
    type: 'number',
    min: '1',
    max: '1440',
    value: String(minsDefault),
  });
  const startInput = el('input', { className: 'form-control', id: 'tlog-start', type: 'time', value: existing?.startTime || '' });
  const endInput = el('input', { className: 'form-control', id: 'tlog-end', type: 'time', value: existing?.endTime || '' });
  const notesInput = el('textarea', { className: 'form-textarea', id: 'tlog-notes', placeholder: 'Session notes or output...' });
  notesInput.value = existing?.notes || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Activity Title *', id: 'tlog-title', inputEl: titleInput, full: true }),
    formField({ label: 'Category', id: 'tlog-cat', inputEl: catSelect }),
    formField({ label: 'Date *', id: 'tlog-date', inputEl: dateInput }),
    formField({ label: 'Duration (minutes) *', id: 'tlog-mins', inputEl: minsInput }),
    formField({ label: 'Start Time (optional)', id: 'tlog-start', inputEl: startInput }),
    formField({ label: 'End Time (optional)', id: 'tlog-end', inputEl: endInput }),
    formField({ label: 'Notes', id: 'tlog-notes', inputEl: notesInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      const mins = Number(minsInput.value || 0);
      const payload = {
        title: titleInput.value,
        category: catSelect.value,
        date: dateInput.value,
        startTime: startInput.value,
        endTime: endInput.value,
        durationSeconds: Math.round(mins * 60),
        notes: notesInput.value,
        scheduleId: existing?.scheduleId || '',
        taskId: existing?.taskId || '',
        status: 'completed',
      };
      if (existing) {
        await storage.update(COLLECTIONS.TIME_LOGS, existing.id, payload);
        showToast({ title: 'Time log updated', type: 'success' });
      } else {
        await storage.create(COLLECTIONS.TIME_LOGS, payload);
        showToast({ title: 'Time logged', type: 'success' });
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
    title: existing ? 'Edit Time Entry' : 'Log Time Manually',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: existing ? 'Save Changes' : 'Save Entry', onClick: handleSave }),
    ],
  });
}

export async function renderTimeTrackerModule(container) {
  if (liveTickInterval) {
    clearInterval(liveTickInterval);
    liveTickInterval = null;
  }

  const [timeLogs, schedules, todos, prefs, activeTimer] = await Promise.all([
    storage.getAll(COLLECTIONS.TIME_LOGS),
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getPreferences(),
    getActiveTimer(),
  ]);

  const categories = [...new Set([...SCHEDULE_CATEGORIES, ...(prefs.customScheduleCategories || [])])];
  const today = todayDateStr();
  const weekDates = getWeekDates(today, prefs.weekStart);
  const weekSet = new Set(weekDates);
  const rerender = () => renderTimeTrackerModule(container);

  const todayLogs = timeLogs.filter((l) => l.date === today);
  const weekLogs = timeLogs.filter((l) => weekSet.has(l.date));
  const todaySeconds = todayLogs.reduce((s, l) => s + Number(l.durationSeconds || 0), 0);
  const weekSeconds = weekLogs.reduce((s, l) => s + Number(l.durationSeconds || 0), 0);

  // Active timer controls
  const readoutEl = el('div', {
    className: 'timer-clock-readout',
    id: 'tt-live-readout',
    textContent: formatDurationHms(getElapsedSeconds(activeTimer)),
  });

  if (activeTimer?.running) {
    liveTickInterval = setInterval(() => {
      const node = document.getElementById('tt-live-readout');
      if (!node) {
        clearInterval(liveTickInterval);
        liveTickInterval = null;
        return;
      }
      node.textContent = formatDurationHms(getElapsedSeconds(activeTimer));
    }, 1000);
  }

  const activityTitleInput = el('input', {
    className: 'form-control',
    id: 'timer-activity-title',
    type: 'text',
    placeholder: 'What are you focusing on?',
    value: activeTimer?.title || '',
  });
  const activityCatSelect = buildSelect('timer-activity-cat', categories, activeTimer?.category || 'Study');
  activityCatSelect.style.width = 'auto';

  const linkChoices = [
    { value: '', label: 'Quick link to Schedule / Task (optional)' },
    ...schedules
      .filter((s) => s.date >= today && s.status !== 'Completed')
      .slice(0, 15)
      .map((s) => ({ value: `sch::${s.id}`, label: `Schedule: ${s.title} (${s.date})` })),
    ...todos
      .filter((t) => t.status !== 'completed')
      .slice(0, 15)
      .map((t) => ({ value: `tsk::${t.id}`, label: `Task: ${t.title}` })),
  ];
  const linkSelect = buildSelect('timer-link-select', linkChoices, '');
  linkSelect.addEventListener('change', () => {
    const val = linkSelect.value;
    if (!val) return;
    const [kind, id] = val.split('::');
    if (kind === 'sch') {
      const s = schedules.find((x) => x.id === id);
      if (s) {
        activityTitleInput.value = s.title;
        activityCatSelect.value = categories.includes(s.category) ? s.category : categories[0];
      }
    } else if (kind === 'tsk') {
      const t = todos.find((x) => x.id === id);
      if (t) {
        activityTitleInput.value = t.title;
        activityCatSelect.value = categories.includes(t.category) ? t.category : categories[0];
      }
    }
  });

  const timerHero = el('section', { className: 'timer-hero-card' }, [
    el('div', { style: 'flex:1;min-width:250px;display:grid;gap:10px;' }, [
      el('div', { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;' }, [
        activeTimer
          ? el('span', { className: 'timer-live-pill' }, [
              el('span', { className: 'timer-live-dot' }),
              activeTimer.running ? 'Tracking Live' : 'Paused',
            ])
          : el('span', { className: 'badge badge-accent', textContent: 'Ready to Track' }),
        el('span', {
          style: 'font-size:var(--text-xs);color:var(--text-muted);',
          textContent: `Today: ${formatDurationShort(todaySeconds)} • This Week: ${formatDurationShort(weekSeconds)}`,
        }),
      ]),
      activeTimer
        ? el('div', {}, [
            el('div', { style: 'font-size:var(--text-lg);font-weight:700;', textContent: activeTimer.title }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: `Category: ${activeTimer.category}` }),
          ])
        : el('div', { style: 'display:grid;gap:8px;' }, [
            el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
              el('div', { style: 'flex:1;min-width:200px;' }, [activityTitleInput]),
              activityCatSelect,
            ]),
            linkSelect,
          ]),
    ]),
    el('div', { style: 'display:flex;flex-direction:column;align-items:flex-end;gap:12px;' }, [
      readoutEl,
      el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' },
        activeTimer
          ? [
              el('button', {
                className: 'btn btn-secondary btn-sm',
                type: 'button',
                onClick: async () => {
                  await pauseOrResumeTimer();
                  rerender();
                },
              }, [createIcon(activeTimer.running ? 'pause' : 'play', 14), activeTimer.running ? 'Pause' : 'Resume']),
              el('button', {
                className: 'btn btn-primary btn-sm',
                type: 'button',
                onClick: async () => {
                  await stopAndSaveTimer();
                  rerender();
                },
              }, [createIcon('square', 14), 'Stop & Save']),
              el('button', {
                className: 'btn btn-danger-soft btn-sm',
                type: 'button',
                textContent: 'Discard',
                onClick: async () => {
                  await discardActiveTimer();
                  rerender();
                },
              }),
            ]
          : [
              el('button', {
                className: 'btn btn-primary btn-sm',
                type: 'button',
                onClick: async () => {
                  const rawLink = linkSelect.value;
                  const [kind, id] = rawLink ? rawLink.split('::') : ['', ''];
                  await startActivityTimer({
                    title: activityTitleInput.value.trim() || 'Focus Session',
                    category: activityCatSelect.value,
                    scheduleId: kind === 'sch' ? id : '',
                    taskId: kind === 'tsk' ? id : '',
                  });
                  rerender();
                },
              }, [createIcon('play', 14), 'Start Timer']),
              el('button', {
                className: 'btn btn-secondary btn-sm',
                type: 'button',
                onClick: () => openManualTimeLogModal(null, { onSaved: rerender }),
              }, [createIcon('plus', 14), 'Manual Log']),
            ]
      ),
    ]),
  ]);

  // Weekly 7-day chart (minutes per day)
  const dayLabels = weekDates.map((d) => {
    const [yy, mm, dd] = d.split('-').map(Number);
    return new Date(yy, mm - 1, dd).toLocaleDateString(undefined, { weekday: 'short' });
  });
  const dayMinutes = weekDates.map((d) => {
    const sec = timeLogs.filter((l) => l.date === d).reduce((sum, l) => sum + Number(l.durationSeconds || 0), 0);
    return Math.round(sec / 60);
  });

  const weeklyBarWrap = el('div', { className: 'chart-canvas-wrap', style: 'height:210px;' });
  renderBarChart(weeklyBarWrap, { labels: dayLabels, values: dayMinutes, color: 'var(--aurora-indigo)', height: 210 });

  // Weekly category breakdown
  const catSecMap = new Map();
  for (const l of weekLogs) {
    const cat = l.category || 'Other';
    catSecMap.set(cat, (catSecMap.get(cat) || 0) + Number(l.durationSeconds || 0));
  }
  const catSegments = [...catSecMap.entries()].map(([label, sec]) => ({
    label: `${label} (${formatDurationShort(sec)})`,
    value: Math.max(1, Math.round(sec / 60)),
    color: getCategoryColor(label),
  }));
  const catDonutWrap = el('div', { style: 'padding:6px 0;' });
  renderDonutChart(catDonutWrap, catSegments);

  // Recent time log entries
  const sortedLogs = [...timeLogs].sort((a, b) =>
    `${b.date} ${b.endTime || b.updatedAt || ''}`.localeCompare(`${a.date} ${a.endTime || a.updatedAt || ''}`)
  );

  const listEl = el('div', { className: 'record-list' });
  if (sortedLogs.length === 0) {
    listEl.appendChild(
      emptyState({
        icon: 'timer',
        title: 'No tracked time sessions yet',
        description: 'Start the live focus timer above or log a completed session manually.',
        actionLabel: 'Log Time',
        onAction: () => openManualTimeLogModal(null, { onSaved: rerender }),
      })
    );
  } else {
    for (const log of sortedLogs.slice(0, 40)) {
      listEl.appendChild(
        el('div', { className: 'record-row', style: `border-left:4px solid ${getCategoryColor(log.category)};` }, [
          el('div', { className: 'record-main' }, [
            el('div', { className: 'record-content' }, [
              el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
                el('span', { className: 'record-title', textContent: log.title }),
                el('span', { className: 'badge badge-accent', textContent: formatDurationShort(log.durationSeconds) }),
                el('span', { className: 'badge badge-neutral', textContent: log.category }),
              ]),
              log.notes ? el('div', { className: 'record-desc', textContent: log.notes }) : null,
              el('div', { className: 'record-meta' }, [
                el('span', { textContent: formatDateDisplay(log.date, prefs.dateFormat) }),
                log.startTime
                  ? el('span', { textContent: `• ${formatTimeDisplay(log.startTime, prefs.timeFormat)}${log.endTime ? ` – ${formatTimeDisplay(log.endTime, prefs.timeFormat)}` : ''}` })
                  : null,
              ]),
            ]),
          ]),
          el('div', { className: 'record-actions' }, [
            el('button', {
              className: 'btn btn-ghost btn-xs',
              type: 'button',
              title: 'Start new timer for this activity',
              onClick: async () => {
                await startActivityTimer({ title: log.title, category: log.category, scheduleId: log.scheduleId, taskId: log.taskId });
                rerender();
              },
            }, [createIcon('play', 13), 'Repeat']),
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Edit time log',
              onClick: () => openManualTimeLogModal(log, { onSaved: rerender }),
            }, createIcon('edit', 15)),
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Delete time log',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Delete Time Entry',
                  message: `Delete tracked entry "${log.title}"?`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (ok) {
                  await storage.remove(COLLECTIONS.TIME_LOGS, log.id);
                  showToast({ title: 'Time entry deleted', type: 'info' });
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
        el('h2', { textContent: 'Time Tracker' }),
        el('p', { textContent: `Today: ${formatDurationShort(todaySeconds)} (${todayLogs.length} sessions) • Week: ${formatDurationShort(weekSeconds)}` }),
      ]),
      el('div', { className: 'module-actions' }, [
        el('button', {
          className: 'btn btn-secondary btn-sm',
          type: 'button',
          onClick: () => openManualTimeLogModal(null, { onSaved: rerender }),
        }, [createIcon('plus', 14), 'Log Manual Time']),
      ]),
    ]),
    timerHero,
    el('div', { className: 'analytics-grid', style: 'margin-bottom:20px;' }, [
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('barChart3', 16), 'Weekly Focus Minutes']),
          el('span', { className: 'badge badge-accent', textContent: formatDurationShort(weekSeconds) }),
        ]),
        el('div', { className: 'card-body' }, weeklyBarWrap),
      ]),
      el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('clock', 16), 'Weekly Time by Category']),
        ]),
        el('div', { className: 'card-body' }, catDonutWrap),
      ]),
    ]),
    el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('h3', { className: 'card-title' }, [createIcon('timer', 16), `Recent Time Sessions (${sortedLogs.length})`]),
      ]),
      el('div', { className: 'card-body' }, listEl),
    ])
  );
}
