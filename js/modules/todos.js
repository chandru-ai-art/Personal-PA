/**
 * Module 4: To-Do Management (CRUD, views, priorities, project link, bulk actions).
 */
import { COLLECTIONS, TASK_CATEGORIES, TASK_PRIORITIES } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { debounce, el, priorityBadgeClass, priorityWeight } from '../utils/helpers.js';
import { formatDateDisplay, formatTimeDisplay, todayDateStr } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';
import { triggerHaptic } from '../platform/native-bridge.js';

const state = {
  view: 'all', // all | my-day | today | upcoming | overdue | completed | important
  search: '',
  category: 'all',
  priority: 'all',
  sort: 'due', // due | priority | created
  limit: 60,
  selectionMode: false,
  selectedIds: new Set(),
};

function attachTaskSwipe(row, todo, onToggle) {
  let startX = 0;
  let startY = 0;
  let deltaX = 0;
  let swiping = false;

  row.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest('button, input, a')) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    deltaX = 0;
    swiping = false;
  }, { passive: true });

  row.addEventListener('touchmove', (e) => {
    if (!startX || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (!swiping && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      swiping = true;
    }
    if (swiping) {
      deltaX = Math.max(-96, Math.min(96, dx));
      row.style.transform = `translateX(${deltaX}px)`;
    }
  }, { passive: true });

  row.addEventListener('touchend', async () => {
    if (!startX) return;
    startX = 0;
    row.style.transform = '';
    if (swiping && Math.abs(deltaX) >= 64) {
      await onToggle(todo);
    }
    swiping = false;
    deltaX = 0;
  });
}

export async function openTodoModal(existing = null, { defaultDate = '', defaultProjectId = '', defaultMyDay = false, onSaved = null } = {}) {
  const projects = await storage.getAll(COLLECTIONS.PROJECTS);

  const titleInput = el('input', { className: 'form-control', id: 'todo-title', type: 'text', value: existing?.title || '', placeholder: 'What needs to be done?' });
  const descInput = el('textarea', { className: 'form-textarea', id: 'todo-desc', placeholder: 'Details or checklist context...' });
  descInput.value = existing?.description || '';
  const dueDateInput = el('input', { className: 'form-control', id: 'todo-date', type: 'date', value: existing?.dueDate ?? defaultDate });
  const dueTimeInput = el('input', { className: 'form-control', id: 'todo-time', type: 'time', value: existing?.dueTime || '' });
  const prioSelect = buildSelect('todo-prio', TASK_PRIORITIES.map((p) => ({ value: p.value, label: p.label })), existing?.priority || 'medium');
  const catSelect = buildSelect('todo-cat', TASK_CATEGORIES, existing?.category || 'Personal');
  const projSelect = buildSelect(
    'todo-proj',
    [{ value: '', label: 'No Project' }, ...projects.filter((p) => p.status !== 'Archived').map((p) => ({ value: p.id, label: p.title }))],
    existing?.projectId ?? defaultProjectId
  );

  const myDayCheck = el('input', { type: 'checkbox', className: 'ppa-checkbox', id: 'todo-myday', checked: existing ? existing.myDay : defaultMyDay });
  const impCheck = el('input', { type: 'checkbox', className: 'ppa-checkbox', id: 'todo-imp', checked: existing ? existing.important : false });
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Task Title *', id: 'todo-title', inputEl: titleInput, full: true }),
    formField({ label: 'Due Date', id: 'todo-date', inputEl: dueDateInput }),
    formField({ label: 'Due Time', id: 'todo-time', inputEl: dueTimeInput }),
    formField({ label: 'Priority', id: 'todo-prio', inputEl: prioSelect }),
    formField({ label: 'Category', id: 'todo-cat', inputEl: catSelect }),
    formField({ label: 'Associated Project', id: 'todo-proj', inputEl: projSelect, full: true }),
    formField({ label: 'Description', id: 'todo-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full', style: 'flex-direction:row;gap:20px;align-items:center;' }, [
      el('label', { className: 'checkbox-wrap' }, [myDayCheck, 'Add to My Day']),
      el('label', { className: 'checkbox-wrap' }, [impCheck, 'Mark Important']),
    ]),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      const payload = {
        title: titleInput.value,
        description: descInput.value,
        dueDate: dueDateInput.value,
        dueTime: dueTimeInput.value,
        priority: prioSelect.value,
        category: catSelect.value,
        projectId: projSelect.value,
        myDay: myDayCheck.checked,
        important: impCheck.checked,
        status: existing?.status || 'pending',
        completedAt: existing?.completedAt || null,
      };
      if (existing) {
        await storage.update(COLLECTIONS.TODOS, existing.id, payload);
        showToast({ title: 'Task updated', message: payload.title, type: 'success' });
      } else {
        await storage.create(COLLECTIONS.TODOS, payload);
        showToast({ title: 'Task added', message: payload.title, type: 'success' });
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
    title: existing ? 'Edit Task' : 'New Task',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: existing ? 'Save Changes' : 'Create Task', onClick: handleSave }),
    ],
  });
}

export async function toggleTodoComplete(todo) {
  const isCompleting = todo.status !== 'completed';
  return storage.update(COLLECTIONS.TODOS, todo.id, {
    status: isCompleting ? 'completed' : 'pending',
    completedAt: isCompleting ? new Date().toISOString() : null,
  });
}

export async function renderTodosModule(container) {
  const [todos, projects, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.PROJECTS),
    storage.getPreferences(),
  ]);
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const today = todayDateStr();

  const filtered = todos
    .filter((t) => {
      if (state.view === 'my-day' && !(t.myDay || t.dueDate === today)) return false;
      if (state.view === 'today' && t.dueDate !== today) return false;
      if (state.view === 'upcoming' && !(t.dueDate && t.dueDate > today && t.status !== 'completed')) return false;
      if (state.view === 'overdue' && !(t.dueDate && t.dueDate < today && t.status !== 'completed')) return false;
      if (state.view === 'completed' && t.status !== 'completed') return false;
      if (state.view === 'important' && !t.important) return false;

      if (state.category !== 'all' && t.category !== state.category) return false;
      if (state.priority !== 'all' && t.priority !== state.priority) return false;
      if (state.search) {
        const q = state.search.toLowerCase();
        const hay = `${t.title} ${t.description} ${t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'completed' ? 1 : -1;
      if (state.sort === 'priority') return priorityWeight(b.priority) - priorityWeight(a.priority);
      if (state.sort === 'created') return (b.createdAt || '').localeCompare(a.createdAt || '');
      return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    });

  const rerender = () => renderTodosModule(container);
  const completedCount = todos.filter((t) => t.status === 'completed').length;
  const pct = todos.length ? Math.round((completedCount / todos.length) * 100) : 0;

  const views = [
    { id: 'all', label: 'All' },
    { id: 'my-day', label: 'My Day' },
    { id: 'today', label: 'Today' },
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'important', label: 'Important' },
    { id: 'completed', label: 'Completed' },
  ];

  const viewTabs = el('div', { className: 'segmented' },
    views.map((v) =>
      el('button', {
        className: `segmented-btn ${state.view === v.id ? 'active' : ''}`,
        type: 'button',
        textContent: v.label,
        onClick: () => {
          state.view = v.id;
          state.selectedIds.clear();
          rerender();
        },
      })
    )
  );

  const debouncedSearchRender = debounce(() => {
    rerender().then(() => {
      const inp = container.querySelector('#todo-search-input');
      if (inp) {
        inp.focus();
        const len = inp.value.length;
        inp.setSelectionRange(len, len);
      }
    });
  }, 180);

  const searchInput = el('input', {
    className: 'form-control',
    id: 'todo-search-input',
    type: 'search',
    placeholder: 'Search tasks...',
    value: state.search,
    onInput: (e) => {
      state.search = e.target.value;
      state.limit = 60;
      debouncedSearchRender();
    },
  });

  const catSelect = buildSelect('filter-todo-cat', [{ value: 'all', label: 'All Categories' }, ...TASK_CATEGORIES], state.category);
  catSelect.addEventListener('change', (e) => {
    state.category = e.target.value;
    rerender();
  });

  const prioSelect = buildSelect('filter-todo-prio', [{ value: 'all', label: 'All Priorities' }, 'low', 'medium', 'high', 'urgent'], state.priority);
  prioSelect.addEventListener('change', (e) => {
    state.priority = e.target.value;
    rerender();
  });

  const sortSelect = buildSelect('filter-todo-sort', [
    { value: 'due', label: 'Sort: Due Date' },
    { value: 'priority', label: 'Sort: Priority' },
    { value: 'created', label: 'Sort: Recently Added' },
  ], state.sort);
  sortSelect.addEventListener('change', (e) => {
    state.sort = e.target.value;
    rerender();
  });

  const bulkBar = state.selectedIds.size > 0
    ? el('div', { className: 'system-banner banner-info', style: 'margin-bottom:12px;' }, [
        el('span', { textContent: `${state.selectedIds.size} task(s) selected` }),
        el('div', { style: 'display:flex;gap:8px;' }, [
          el('button', {
            className: 'btn btn-secondary btn-xs',
            type: 'button',
            textContent: 'Mark Completed',
            onClick: async () => {
              const ids = [...state.selectedIds];
              await storage.bulkUpdate(COLLECTIONS.TODOS, ids, { status: 'completed', completedAt: new Date().toISOString() });
              state.selectedIds.clear();
              showToast({ title: 'Bulk updated', message: `${ids.length} tasks completed.`, type: 'success' });
              rerender();
            },
          }),
          el('button', {
            className: 'btn btn-danger-soft btn-xs',
            type: 'button',
            textContent: 'Delete Selected',
            onClick: async () => {
              const ids = [...state.selectedIds];
              const ok = await confirmDialog({
                title: 'Delete Selected Tasks',
                message: `Permanently delete ${ids.length} selected task(s)?`,
                confirmLabel: 'Delete',
                danger: true,
              });
              if (ok) {
                await storage.bulkRemove(COLLECTIONS.TODOS, ids);
                state.selectedIds.clear();
                showToast({ title: 'Deleted tasks', type: 'info' });
                rerender();
              }
            },
          }),
          el('button', {
            className: 'btn btn-ghost btn-xs',
            type: 'button',
            textContent: 'Clear',
            onClick: () => {
              state.selectedIds.clear();
              rerender();
            },
          }),
        ]),
      ])
    : null;

  const listEl = el('div', { className: 'record-list' });

  const handleToggleWithUndo = async (todo) => {
    const updated = await toggleTodoComplete(todo);
    triggerHaptic('LIGHT');
    showToast({
      title: updated?.status === 'completed' ? 'Task completed' : 'Task reopened',
      message: todo.title,
      type: updated?.status === 'completed' ? 'success' : 'info',
      actionLabel: 'Undo',
      onAction: async () => {
        await toggleTodoComplete(updated || { ...todo, status: 'completed' });
        rerender();
      },
    });
    rerender();
  };

  const renderTaskRow = (t) => {
    const isDone = t.status === 'completed';
    const isOverdue = Boolean(t.dueDate && t.dueDate < today && !isDone);
    const proj = t.projectId ? projectMap.get(t.projectId) : null;

    const selectBox = state.selectionMode
      ? el('input', {
          type: 'checkbox',
          className: 'ppa-checkbox',
          'aria-label': `Select ${t.title}`,
          checked: state.selectedIds.has(t.id),
          onChange: (e) => {
            if (e.target.checked) state.selectedIds.add(t.id);
            else state.selectedIds.delete(t.id);
            rerender();
          },
        })
      : null;

    const checkBtn = el('button', {
      type: 'button',
      className: `task-check-btn ${isDone ? 'is-done' : ''}`,
      'aria-label': isDone ? `Reopen "${t.title}"` : `Complete "${t.title}"`,
      'aria-pressed': String(isDone),
      onClick: () => handleToggleWithUndo(t),
    }, [
      el('span', { className: 'task-check-ring' }, isDone ? createIcon('check', 13) : null),
    ]);

    const dueLabel = t.dueDate
      ? `${t.dueDate === today ? 'Today' : formatDateDisplay(t.dueDate, prefs.dateFormat)}${t.dueTime ? ` · ${formatTimeDisplay(t.dueTime, prefs.timeFormat)}` : ''}`
      : '';

    const metaParts = [
      t.priority ? el('span', { className: `task-priority-dot prio-${t.priority}`, title: `${t.priority} priority` }) : null,
      dueLabel ? el('span', { className: `task-due-tag ${isOverdue ? 'overdue' : ''}`, textContent: isOverdue ? `Overdue · ${dueLabel}` : dueLabel }) : null,
      el('span', { textContent: t.category }),
      proj ? el('span', { textContent: `• ${proj.title}` }) : null,
      t.myDay ? el('span', { textContent: '• My Day' }) : null,
    ].filter(Boolean);

    const row = el('div', { className: `task-row ${isOverdue ? 'is-overdue' : ''}` }, [
      el('div', { className: 'task-row-main' }, [
        selectBox,
        checkBtn,
        el('div', { className: 'record-content' }, [
          el('button', {
            type: 'button',
            className: `task-title-btn ${isDone ? 'completed' : ''}`,
            textContent: t.title,
            onClick: () => openTodoModal(t, { onSaved: rerender }),
          }),
          t.description ? el('div', { className: 'record-desc', textContent: t.description }) : null,
          el('div', { className: 'task-meta-line' }, metaParts),
        ]),
      ]),
      el('div', { className: 'task-row-actions' }, [
        el('button', {
          className: `icon-btn task-star-btn ${t.important ? 'is-important' : ''}`,
          type: 'button',
          title: t.important ? 'Remove Important' : 'Mark Important',
          'aria-label': t.important ? `Unmark "${t.title}" as important` : `Mark "${t.title}" as important`,
          'aria-pressed': String(Boolean(t.important)),
          onClick: async () => {
            await storage.update(COLLECTIONS.TODOS, t.id, { important: !t.important });
            rerender();
          },
        }, createIcon('star', 15)),
        el('button', {
          className: 'icon-btn',
          type: 'button',
          title: 'Edit task',
          'aria-label': `Edit "${t.title}"`,
          onClick: () => openTodoModal(t, { onSaved: rerender }),
        }, createIcon('edit', 15)),
        el('button', {
          className: 'icon-btn',
          type: 'button',
          title: 'Delete task',
          'aria-label': `Delete "${t.title}"`,
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Delete Task',
              message: `Delete task "${t.title}"?`,
              confirmLabel: 'Delete',
              danger: true,
            });
            if (ok) {
              await storage.remove(COLLECTIONS.TODOS, t.id);
              state.selectedIds.delete(t.id);
              showToast({ title: 'Task deleted', type: 'info' });
              rerender();
            }
          },
        }, createIcon('trash', 15)),
      ]),
    ]);

    attachTaskSwipe(row, t, handleToggleWithUndo);
    return row;
  };

  if (filtered.length === 0) {
    listEl.appendChild(
      emptyState({
        icon: 'checkSquare',
        title: 'No tasks in this view',
        description: 'Add a task above or open full options with due dates, priorities, and project links.',
        actionLabel: 'Add Task',
        onAction: () => openTodoModal(null, { onSaved: rerender }),
      })
    );
  } else {
    const visible = filtered.slice(0, state.limit);
    const shouldGroupBySchedule = state.view === 'all' && state.sort === 'due';

    if (shouldGroupBySchedule) {
      const buckets = [
        { label: 'Overdue', items: [] },
        { label: 'Today', items: [] },
        { label: 'Upcoming', items: [] },
        { label: 'Someday', items: [] },
        { label: 'Completed', items: [] },
      ];
      for (const t of visible) {
        if (t.status === 'completed') buckets[4].items.push(t);
        else if (t.dueDate && t.dueDate < today) buckets[0].items.push(t);
        else if (t.dueDate === today || t.myDay) buckets[1].items.push(t);
        else if (t.dueDate && t.dueDate > today) buckets[2].items.push(t);
        else buckets[3].items.push(t);
      }
      for (const b of buckets) {
        if (b.items.length === 0) continue;
        listEl.appendChild(
          el('div', { className: 'task-group-section' }, [
            el('div', { className: 'task-group-header' }, [
              el('span', { textContent: b.label }),
              el('span', { textContent: String(b.items.length) }),
            ]),
            ...b.items.map(renderTaskRow),
          ])
        );
      }
    } else {
      const activeItems = visible.filter((t) => t.status !== 'completed');
      const doneItems = visible.filter((t) => t.status === 'completed');
      if (activeItems.length && doneItems.length && state.view !== 'completed') {
        listEl.appendChild(
          el('div', { className: 'task-group-section' }, [
            el('div', { className: 'task-group-header' }, [el('span', { textContent: 'Active' }), el('span', { textContent: String(activeItems.length) })]),
            ...activeItems.map(renderTaskRow),
          ])
        );
        listEl.appendChild(
          el('div', { className: 'task-group-section' }, [
            el('div', { className: 'task-group-header' }, [el('span', { textContent: 'Completed' }), el('span', { textContent: String(doneItems.length) })]),
            ...doneItems.map(renderTaskRow),
          ])
        );
      } else {
        for (const t of visible) listEl.appendChild(renderTaskRow(t));
      }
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

  const quickTitleInput = el('input', {
    className: 'form-control',
    type: 'text',
    placeholder: 'Quick add a task (press Enter)...',
    'aria-label': 'Quick add task title',
  });

  const quickAddForm = el('form', {
    className: 'task-quick-add',
    onSubmit: async (e) => {
      e.preventDefault();
      const title = quickTitleInput.value.trim();
      if (!title) return;
      await storage.create(COLLECTIONS.TODOS, {
        title,
        priority: 'medium',
        category: state.category !== 'all' ? state.category : 'Personal',
        dueDate: (state.view === 'today' || state.view === 'my-day') ? today : '',
        myDay: state.view === 'my-day',
        important: state.view === 'important',
        status: 'pending',
      });
      showToast({ title: 'Task added', message: title, type: 'success' });
      rerender();
    },
  }, [
    createIcon('plus', 16),
    quickTitleInput,
    el('button', { className: 'btn btn-primary btn-xs', type: 'submit', textContent: 'Add' }),
  ]);

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'My Tasks' }),
        el('p', { textContent: `${completedCount} of ${todos.length} completed (${pct}%)` }),
      ]),
      el('div', { className: 'module-actions' }, [
        el('button', {
          className: `btn btn-sm ${state.selectionMode ? 'btn-secondary' : 'btn-ghost'}`,
          type: 'button',
          textContent: state.selectionMode ? 'Done Selecting' : 'Select',
          onClick: () => {
            state.selectionMode = !state.selectionMode;
            if (!state.selectionMode) state.selectedIds.clear();
            rerender();
          },
        }),
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openTodoModal(null, { onSaved: rerender }),
        }, [createIcon('plus', 15), 'Add Task']),
      ]),
    ]),
    el('div', { style: 'margin-bottom:14px;' }, [
      el('div', { className: 'progress-track' }, [
        el('div', { className: 'progress-fill', style: `width:${pct}%;` }),
      ]),
    ]),
    el('div', { style: 'margin-bottom:14px;' }, [viewTabs]),
    quickAddForm,
    el('div', { className: 'filter-bar' }, [
      el('div', { className: 'filter-search' }, [
        el('span', { className: 'filter-search-icon' }, createIcon('search', 15)),
        searchInput,
      ]),
      catSelect,
      prioSelect,
      sortSelect,
    ]),
    ...(bulkBar ? [bulkBar] : []),
    listEl
  );
}
