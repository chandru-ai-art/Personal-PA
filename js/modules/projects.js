/**
 * Module 6: Project Management (CRUD, archive, project-specific tasks, progress).
 */
import { COLLECTIONS, PROJECT_CATEGORIES, PROJECT_STATUSES } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el, priorityBadgeClass } from '../utils/helpers.js';
import { formatDateDisplay } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';
import { openTodoModal, toggleTodoComplete } from './todos.js';

const state = {
  search: '',
  status: 'active', // active | all | Archived | Completed | In Progress ...
  category: 'all',
};

export async function openProjectModal(existing = null, { onSaved = null } = {}) {
  const titleInput = el('input', { className: 'form-control', id: 'proj-title', type: 'text', value: existing?.title || '', placeholder: 'Project Name' });
  const descInput = el('textarea', { className: 'form-textarea', id: 'proj-desc', placeholder: 'Scope, goals, deliverables...' });
  descInput.value = existing?.description || '';
  const catSelect = buildSelect('proj-cat', PROJECT_CATEGORIES, existing?.category || 'Software');
  const statusSelect = buildSelect('proj-status', PROJECT_STATUSES, existing?.status || 'In Progress');
  const prioSelect = buildSelect('proj-prio', ['low', 'medium', 'high', 'urgent'], existing?.priority || 'medium');
  const startInput = el('input', { className: 'form-control', id: 'proj-start', type: 'date', value: existing?.startDate || '' });
  const deadlineInput = el('input', { className: 'form-control', id: 'proj-deadline', type: 'date', value: existing?.deadline || '' });
  const progressInput = el('input', { className: 'form-control', id: 'proj-progress', type: 'number', min: '0', max: '100', value: String(existing?.progress ?? 0) });

  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Project Name *', id: 'proj-title', inputEl: titleInput, full: true }),
    formField({ label: 'Category', id: 'proj-cat', inputEl: catSelect }),
    formField({ label: 'Status', id: 'proj-status', inputEl: statusSelect }),
    formField({ label: 'Priority', id: 'proj-prio', inputEl: prioSelect }),
    formField({ label: 'Progress (%)', id: 'proj-progress', inputEl: progressInput, hint: 'Auto-updates when linked tasks change, or set manually' }),
    formField({ label: 'Start Date', id: 'proj-start', inputEl: startInput }),
    formField({ label: 'Deadline', id: 'proj-deadline', inputEl: deadlineInput }),
    formField({ label: 'Description', id: 'proj-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      const payload = {
        title: titleInput.value,
        description: descInput.value,
        category: catSelect.value,
        status: statusSelect.value,
        priority: prioSelect.value,
        startDate: startInput.value,
        deadline: deadlineInput.value,
        progress: Number(progressInput.value || 0),
      };
      if (existing) {
        await storage.update(COLLECTIONS.PROJECTS, existing.id, payload);
        showToast({ title: 'Project updated', message: payload.title, type: 'success' });
      } else {
        await storage.create(COLLECTIONS.PROJECTS, payload);
        showToast({ title: 'Project created', message: payload.title, type: 'success' });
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
    title: existing ? 'Edit Project' : 'New Project',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: existing ? 'Save Changes' : 'Create Project', onClick: handleSave }),
    ],
  });
}

async function openProjectDetailModal(project, onChange) {
  const todos = (await storage.getAll(COLLECTIONS.TODOS)).filter((t) => t.projectId === project.id);
  const doneCount = todos.filter((t) => t.status === 'completed').length;
  const computedPct = todos.length ? Math.round((doneCount / todos.length) * 100) : project.progress || 0;

  const quickTaskInput = el('input', {
    className: 'form-control',
    type: 'text',
    placeholder: 'Add a project task and press Enter...',
  });

  const addQuickTask = async () => {
    const title = quickTaskInput.value.trim();
    if (!title) return;
    await storage.create(COLLECTIONS.TODOS, {
      title,
      projectId: project.id,
      category: 'Projects',
      priority: 'medium',
      status: 'pending',
    });
    const updatedTodos = (await storage.getAll(COLLECTIONS.TODOS)).filter((t) => t.projectId === project.id);
    const pct = Math.round((updatedTodos.filter((t) => t.status === 'completed').length / updatedTodos.length) * 100);
    await storage.update(COLLECTIONS.PROJECTS, project.id, { progress: pct });
    openProjectDetailModal({ ...project, progress: pct }, onChange);
    if (onChange) onChange();
  };

  quickTaskInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addQuickTask();
    }
  });

  const taskRows = todos.length === 0
    ? [el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);padding:12px 0;', textContent: 'No tasks linked to this project yet.' })]
    : todos.map((t) =>
        el('div', { className: 'compact-row' }, [
          el('div', { className: 'compact-row-main' }, [
            el('input', {
              type: 'checkbox',
              className: 'ppa-checkbox',
              checked: t.status === 'completed',
              onChange: async () => {
                await toggleTodoComplete(t);
                const latest = (await storage.getAll(COLLECTIONS.TODOS)).filter((x) => x.projectId === project.id);
                const pct = latest.length ? Math.round((latest.filter((x) => x.status === 'completed').length / latest.length) * 100) : 0;
                await storage.update(COLLECTIONS.PROJECTS, project.id, { progress: pct });
                openProjectDetailModal({ ...project, progress: pct }, onChange);
                if (onChange) onChange();
              },
            }),
            el('span', { className: `compact-row-title ${t.status === 'completed' ? 'done' : ''}`, textContent: t.title }),
          ]),
          el('span', { className: `badge ${priorityBadgeClass(t.priority)}`, textContent: t.priority }),
        ])
      );

  const body = el('div', { style: 'display:flex;flex-direction:column;gap:14px;' }, [
    project.description ? el('p', { style: 'font-size:var(--text-sm);color:var(--text-secondary);', textContent: project.description }) : null,
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
      el('span', { className: 'badge badge-accent', textContent: project.status }),
      el('span', { className: 'badge badge-neutral', textContent: project.category }),
      el('span', { className: `badge ${priorityBadgeClass(project.priority)}`, textContent: project.priority }),
      project.deadline ? el('span', { className: 'badge badge-info', textContent: `Deadline: ${project.deadline}` }) : null,
    ]),
    el('div', {}, [
      el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);margin-bottom:6px;' }, [
        el('span', { textContent: `Progress (${doneCount}/${todos.length} tasks)` }),
        el('strong', { textContent: `${computedPct}%` }),
      ]),
      el('div', { className: 'progress-track' }, [
        el('div', { className: 'progress-fill', style: `width:${computedPct}%;` }),
      ]),
    ]),
    el('div', { style: 'display:flex;gap:8px;' }, [
      quickTaskInput,
      el('button', { className: 'btn btn-primary btn-sm', type: 'button', textContent: 'Add Task', onClick: addQuickTask }),
    ]),
    el('div', { className: 'compact-list' }, taskRows),
  ]);

  openModal({
    title: project.title,
    size: 'lg',
    content: body,
    footerButtons: [
      el('button', {
        className: 'btn btn-secondary',
        type: 'button',
        textContent: 'Full Task Dialog',
        onClick: () => openTodoModal(null, { defaultProjectId: project.id, onSaved: onChange }),
      }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: 'Done', onClick: closeDialog }),
    ],
  });
}

export async function renderProjectsModule(container) {
  const [projects, todos, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.PROJECTS),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getPreferences(),
  ]);

  const filtered = projects
    .filter((p) => {
      if (state.status === 'active' && p.status === 'Archived') return false;
      if (state.status !== 'all' && state.status !== 'active' && p.status !== state.status) return false;
      if (state.category !== 'all' && p.category !== state.category) return false;
      if (state.search) {
        const q = state.search.toLowerCase();
        const hay = `${p.title} ${p.description} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.deadline || '9999-99-99').localeCompare(b.deadline || '9999-99-99'));

  const rerender = () => renderProjectsModule(container);

  const searchInput = el('input', {
    id: 'projects-search-input',
    className: 'form-control',
    type: 'search',
    placeholder: 'Search projects...',
    value: state.search,
    onInput: async (e) => {
      const pos = e.target.selectionStart;
      state.search = e.target.value;
      await rerender();
      const next = document.getElementById('projects-search-input');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    },
  });

  const statusFilter = buildSelect('filter-proj-status', [
    { value: 'active', label: 'Active (Non-Archived)' },
    { value: 'all', label: 'All Statuses' },
    ...PROJECT_STATUSES,
  ], state.status);
  statusFilter.addEventListener('change', (e) => {
    state.status = e.target.value;
    rerender();
  });

  const catFilter = buildSelect('filter-proj-cat', [{ value: 'all', label: 'All Categories' }, ...PROJECT_CATEGORIES], state.category);
  catFilter.addEventListener('change', (e) => {
    state.category = e.target.value;
    rerender();
  });

  const grid = el('div', { className: 'cards-grid' });
  if (filtered.length === 0) {
    grid.replaceWith(
      emptyState({
        icon: 'folderKanban',
        title: 'No projects found',
        description: 'Organize multi-step personal, academic, or professional work.',
        actionLabel: 'Create Project',
        onAction: () => openProjectModal(null, { onSaved: rerender }),
      })
    );
  } else {
    for (const p of filtered) {
      const linked = todos.filter((t) => t.projectId === p.id);
      const done = linked.filter((t) => t.status === 'completed').length;
      const pct = linked.length ? Math.round((done / linked.length) * 100) : (p.progress || 0);

      const statusBadgeClass = p.status === 'Completed'
        ? 'badge-success'
        : p.status === 'In Progress'
        ? 'badge-accent'
        : p.status === 'On Hold'
        ? 'badge-warning'
        : 'badge-neutral';

      grid.appendChild(
        el('div', { className: 'card project-card' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;' }, [
            el('div', { style: 'min-width:0;' }, [
              el('h3', {
                style: 'font-size:var(--text-base);font-weight:700;cursor:pointer;',
                textContent: p.title,
                onClick: () => openProjectDetailModal(p, rerender),
              }),
              el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;' }, [
                el('span', { className: `badge ${statusBadgeClass}`, textContent: p.status }),
                el('span', { className: `badge ${priorityBadgeClass(p.priority)}`, textContent: p.priority }),
                el('span', { className: 'badge badge-neutral', textContent: p.category }),
              ]),
            ]),
            el('div', { className: 'record-actions' }, [
              el('button', {
                className: 'icon-btn',
                type: 'button',
                title: p.status === 'Archived' ? 'Unarchive' : 'Archive project',
                onClick: async () => {
                  const next = p.status === 'Archived' ? 'In Progress' : 'Archived';
                  await storage.update(COLLECTIONS.PROJECTS, p.id, { status: next });
                  rerender();
                },
              }, createIcon('archive', 15)),
              el('button', {
                className: 'icon-btn',
                type: 'button',
                title: 'Edit project',
                onClick: () => openProjectModal(p, { onSaved: rerender }),
              }, createIcon('edit', 15)),
              el('button', {
                className: 'icon-btn',
                type: 'button',
                title: 'Delete project',
                onClick: async () => {
                  const ok = await confirmDialog({
                    title: 'Delete Project',
                    message: `Delete project "${p.title}"?`,
                    confirmLabel: 'Delete',
                    danger: true,
                  });
                  if (ok) {
                    await storage.remove(COLLECTIONS.PROJECTS, p.id);
                    showToast({ title: 'Project deleted', type: 'info' });
                    rerender();
                  }
                },
              }, createIcon('trash', 15)),
            ]),
          ]),
          p.description ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-secondary);line-height:1.5;', textContent: p.description }) : null,
          el('div', {}, [
            el('div', { style: 'display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);margin-bottom:5px;' }, [
              el('span', { textContent: linked.length ? `${done}/${linked.length} tasks` : 'Manual progress' }),
              el('strong', { textContent: `${pct}%` }),
            ]),
            el('div', { className: 'progress-track' }, [
              el('div', { className: 'progress-fill', style: `width:${pct}%;` }),
            ]),
          ]),
          el('div', { className: 'project-card-foot' }, [
            el('span', { textContent: p.deadline ? `Due ${formatDateDisplay(p.deadline, prefs.dateFormat)}` : 'No deadline' }),
            el('button', {
              className: 'btn-link',
              type: 'button',
              textContent: 'Open Tasks →',
              onClick: () => openProjectDetailModal(p, rerender),
            }),
          ]),
        ])
      );
    }
  }

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Projects' }),
        el('p', { textContent: `${projects.filter((p) => p.status !== 'Archived').length} active projects` }),
      ]),
      el('div', { className: 'module-actions' }, [
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => openProjectModal(null, { onSaved: rerender }),
        }, [createIcon('plus', 15), 'New Project']),
      ]),
    ]),
    el('div', { className: 'filter-bar' }, [
      el('div', { className: 'filter-search' }, [
        el('span', { className: 'filter-search-icon' }, createIcon('search', 15)),
        searchInput,
      ]),
      statusFilter,
      catFilter,
    ]),
    filtered.length ? grid : emptyState({
      icon: 'folderKanban',
      title: 'No projects found',
      description: 'Organize multi-step personal, academic, or professional work.',
      actionLabel: 'Create Project',
      onAction: () => openProjectModal(null, { onSaved: rerender }),
    })
  );
}
