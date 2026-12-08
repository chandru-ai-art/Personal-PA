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

const state = {
  view: 'all', // all | my-day | today | upcoming | overdue | completed | important
  search: '',
  category: 'all',
  priority: 'all',
  sort: 'due', // due | priority | created
  limit: 60,
  selectedIds: new Set(),
};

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
  if (filtered.length === 0) {
    listEl.appendChild(
      emptyState({
        icon: 'checkSquare',
        title: 'No tasks in this view',
        description: 'Add a task with due dates, priorities, and optional project linking.',
        actionLabel: 'Add Task',
        onAction: () => openTodoModal(null, { onSaved: rerender }),
      })
    );
  } else {
    const visible = filtered.slice(0, state.limit);
    for (const t of visible) {
      const isDone = t.status === 'completed';
      const isOverdue = Boolean(t.dueDate && t.dueDate < today && !isDone);
      const proj = t.projectId ? projectMap.get(t.projectId) : null;

      const selectBox = el('input', {
        type: 'checkbox',
        className: 'ppa-checkbox',
        title: 'Select for bulk action',
        checked: state.selectedIds.has(t.id),
        onChange: (e) => {
          if (e.target.checked) state.selectedIds.add(t.id);
          else state.selectedIds.delete(t.id);
          rerender();
        },
      });

      const completeBtn = el('button', {
        className: `btn btn-xs ${isDone ? 'btn-secondary' : 'btn-ghost'}`,
        type: 'button',
        title: isDone ? 'Reopen task' : 'Complete task',
        onClick: async () => {
          await toggleTodoComplete(t);
          rerender();
        },
      }, [createIcon('check', 14), isDone ? 'Reopen' : 'Complete']);

      listEl.appendChild(
        el('div', { className: `record-row ${isOverdue ? 'is-overdue' : ''}` }, [
          el('div', { className: 'record-main' }, [
            selectBox,
            el('div', { className: 'record-content' }, [
              el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
                el('span', { className: `record-title ${isDone ? 'completed' : ''}`, textContent: t.title }),
                el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority }),
                el('span', { className: 'badge badge-neutral', textContent: t.category }),
                t.important ? el('span', { className: 'badge badge-warning', textContent: 'Important' }) : null,
                isOverdue ? el('span', { className: 'badge badge-danger', textContent: 'Overdue' }) : null,
                proj ? el('span', { className: 'badge badge-accent', textContent: proj.title }) : null,
              ]),
              t.description ? el('div', { className: 'record-desc', textContent: t.description }) : null,
              el('div', { className: 'record-meta' }, [
                t.dueDate
                  ? el('span', { textContent: `Due: ${formatDateDisplay(t.dueDate, prefs.dateFormat)}${t.dueTime ? ` ${formatTimeDisplay(t.dueTime, prefs.timeFormat)}` : ''}` })
                  : el('span', { textContent: 'No due date' }),
                t.myDay ? el('span', { textContent: '• In My Day' }) : null,
              ]),
            ]),
          ]),
          el('div', { className: 'record-actions' }, [
            completeBtn,
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Edit task',
              onClick: () => openTodoModal(t, { onSaved: rerender }),
            }, createIcon('edit', 15)),
            el('button', {
              className: 'icon-btn',
              type: 'button',
              title: 'Delete task',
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
        ])
      );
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
        el('h2', { textContent: 'My Tasks' }),
        el('p', { textContent: `${completedCount} of ${todos.length} completed (${pct}%)` }),
      ]),
      el('div', { className: 'module-actions' }, [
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
