/**
 * Module 7: Notes & Ideas (Split editor, pin, categories, tags, autosave, sorting).
 */
import { COLLECTIONS, NOTE_CATEGORIES } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { debounce, el } from '../utils/helpers.js';
import { formatRelativeTime } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState, formField } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

const state = {
  selectedId: null,
  mobileOpen: false,
  search: '',
  category: 'all',
  sort: 'updated', // updated | created
};

export async function openQuickNoteModal({ onSaved = null } = {}) {
  const titleInput = el('input', { className: 'form-control', id: 'qnote-title', type: 'text', placeholder: 'Note title...' });
  const catSelect = buildSelect('qnote-cat', NOTE_CATEGORIES, 'General');
  const tagsInput = el('input', { className: 'form-control', id: 'qnote-tags', type: 'text', placeholder: 'comma, separated, tags' });
  const bodyInput = el('textarea', { className: 'form-textarea', id: 'qnote-content', placeholder: 'Write your thoughts...' });
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid' }, [
    formField({ label: 'Title *', id: 'qnote-title', inputEl: titleInput, full: true }),
    formField({ label: 'Category', id: 'qnote-cat', inputEl: catSelect }),
    formField({ label: 'Tags', id: 'qnote-tags', inputEl: tagsInput }),
    formField({ label: 'Content', id: 'qnote-content', inputEl: bodyInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const handleSave = async () => {
    try {
      const tags = tagsInput.value.split(',').map((s) => s.trim()).filter(Boolean);
      const created = await storage.create(COLLECTIONS.NOTES, {
        title: titleInput.value,
        content: bodyInput.value,
        category: catSelect.value,
        tags,
        pinned: false,
      });
      state.selectedId = created.id;
      showToast({ title: 'Note saved', type: 'success' });
      closeDialog();
      if (onSaved) onSaved();
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    }
  };

  openModal({
    title: 'New Note',
    content: form,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
      el('button', { className: 'btn btn-primary', type: 'button', textContent: 'Save Note', onClick: handleSave }),
    ],
  });
}

export async function renderNotesModule(container) {
  const notes = await storage.getAll(COLLECTIONS.NOTES);
  const filtered = notes
    .filter((n) => {
      if (state.category !== 'all' && n.category !== state.category) return false;
      if (state.search) {
        const q = state.search.toLowerCase();
        const hay = `${n.title} ${n.content} ${(n.tags || []).join(' ')} ${n.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (state.sort === 'created') return (b.createdAt || '').localeCompare(a.createdAt || '');
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });

  if (!state.selectedId || !filtered.some((n) => n.id === state.selectedId)) {
    state.selectedId = filtered[0]?.id || null;
  }

  const activeNote = filtered.find((n) => n.id === state.selectedId) || null;
  const rerender = () => renderNotesModule(container);

  const createNewNote = async () => {
    const created = await storage.create(COLLECTIONS.NOTES, {
      title: 'Untitled Note',
      content: '',
      category: state.category === 'all' ? 'General' : state.category,
      tags: [],
      pinned: false,
    });
    state.selectedId = created.id;
    state.mobileOpen = true;
    rerender();
  };

  const searchInput = el('input', {
    id: 'notes-search-input',
    className: 'form-control',
    type: 'search',
    placeholder: 'Search notes or tags...',
    value: state.search,
    onInput: async (e) => {
      const pos = e.target.selectionStart;
      state.search = e.target.value;
      await rerender();
      const next = document.getElementById('notes-search-input');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    },
  });

  const catFilter = buildSelect('filter-note-cat', [{ value: 'all', label: 'All Categories' }, ...NOTE_CATEGORIES], state.category);
  catFilter.addEventListener('change', (e) => {
    state.category = e.target.value;
    rerender();
  });

  const sortSelect = buildSelect('filter-note-sort', [
    { value: 'updated', label: 'Sort: Last Modified' },
    { value: 'created', label: 'Sort: Created Date' },
  ], state.sort);
  sortSelect.addEventListener('change', (e) => {
    state.sort = e.target.value;
    rerender();
  });

  const sidebarList = el('div', { className: 'notes-sidebar-list' });
  if (filtered.length === 0) {
    sidebarList.appendChild(
      emptyState({
        icon: 'fileText',
        title: 'No notes found',
        description: 'Capture ideas, study summaries, and project thoughts.',
        actionLabel: 'New Note',
        onAction: createNewNote,
      })
    );
  } else {
    for (const n of filtered) {
      sidebarList.appendChild(
        el('button', {
          type: 'button',
          className: `note-list-item ${n.id === state.selectedId ? 'active' : ''}`,
          onClick: () => {
            state.selectedId = n.id;
            state.mobileOpen = true;
            rerender();
          },
        }, [
          el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:6px;' }, [
            el('strong', { style: 'font-size:var(--text-sm);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', textContent: n.title }),
            n.pinned ? el('span', { className: 'badge badge-accent', textContent: 'Pinned' }) : null,
          ]),
          el('div', {
            style: 'font-size:var(--text-xs);color:var(--text-muted);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;',
            textContent: n.content || 'Empty note...',
          }),
          el('div', { style: 'display:flex;gap:6px;margin-top:6px;font-size:11px;color:var(--text-faint);' }, [
            el('span', { textContent: n.category }),
            el('span', { textContent: `• ${formatRelativeTime(n.updatedAt)}` }),
          ]),
        ])
      );
    }
  }

  let editorCard;
  if (!activeNote) {
    editorCard = el('div', { className: 'note-editor-card' }, [
      emptyState({
        icon: 'fileText',
        title: 'Select or create a note',
        description: 'Notes autosave locally and synchronize seamlessly with Google Drive.',
        actionLabel: 'Create First Note',
        onAction: createNewNote,
      }),
    ]);
  } else {
    const saveStatus = el('span', { className: 'note-save-status', textContent: `Saved ${formatRelativeTime(activeNote.updatedAt)}` });
    const titleInput = el('input', { className: 'note-title-input', type: 'text', value: activeNote.title, placeholder: 'Note title', 'aria-label': 'Note title' });
    const catSelect = buildSelect('editor-note-cat', NOTE_CATEGORIES, activeNote.category);
    catSelect.classList.add('note-meta-select');
    const tagsInput = el('input', {
      className: 'form-control note-tags-input',
      type: 'text',
      value: (activeNote.tags || []).join(', '),
      placeholder: 'Tags (comma separated)',
      'aria-label': 'Note tags',
    });
    const bodyArea = el('textarea', { className: 'note-body-textarea', placeholder: 'Start writing...', 'aria-label': 'Note content' });
    bodyArea.value = activeNote.content || '';

    const persistDraft = debounce(async () => {
      const nextTitle = titleInput.value.trim() || 'Untitled Note';
      const tags = tagsInput.value.split(',').map((s) => s.trim()).filter(Boolean);
      const updated = await storage.update(COLLECTIONS.NOTES, activeNote.id, {
        title: nextTitle,
        content: bodyArea.value,
        category: catSelect.value,
        tags,
        pinned: activeNote.pinned,
      });
      saveStatus.textContent = `Saved ${formatRelativeTime(updated.updatedAt)}`;
      const listTitle = sidebarList.querySelector('.note-list-item.active strong');
      if (listTitle) listTitle.textContent = updated.title;
    }, 500);

    titleInput.addEventListener('input', () => {
      saveStatus.textContent = 'Saving...';
      persistDraft();
    });
    bodyArea.addEventListener('input', () => {
      saveStatus.textContent = 'Saving...';
      persistDraft();
    });
    tagsInput.addEventListener('input', () => {
      saveStatus.textContent = 'Saving...';
      persistDraft();
    });
    catSelect.addEventListener('change', async () => {
      await storage.update(COLLECTIONS.NOTES, activeNote.id, { category: catSelect.value });
      rerender();
    });

    editorCard = el('div', { className: 'note-editor-card' }, [
      el('div', { className: 'note-editor-toolbar' }, [
        el('button', {
          className: 'btn btn-secondary btn-xs notes-mobile-back',
          type: 'button',
          onClick: () => {
            state.mobileOpen = false;
            rerender();
          },
        }, [createIcon('chevronLeft', 15), 'All Notes']),
        el('div', { className: 'note-editor-actions' }, [
          saveStatus,
          el('button', {
            className: `btn btn-xs ${activeNote.pinned ? 'btn-primary' : 'btn-secondary'}`,
            type: 'button',
            onClick: async () => {
              await storage.update(COLLECTIONS.NOTES, activeNote.id, { pinned: !activeNote.pinned });
              rerender();
            },
          }, [createIcon('pin', 13), activeNote.pinned ? 'Pinned' : 'Pin']),
          el('button', {
            className: 'icon-btn',
            type: 'button',
            title: 'Delete note',
            'aria-label': 'Delete note',
            onClick: async () => {
              const ok = await confirmDialog({
                title: 'Delete Note',
                message: `Delete "${activeNote.title}"?`,
                confirmLabel: 'Delete',
                danger: true,
              });
              if (ok) {
                await storage.remove(COLLECTIONS.NOTES, activeNote.id);
                state.selectedId = null;
                state.mobileOpen = false;
                showToast({ title: 'Note deleted', type: 'info' });
                rerender();
              }
            },
          }, createIcon('trash', 15)),
        ]),
      ]),
      el('div', { className: 'note-editor-meta' }, [catSelect, tagsInput]),
      titleInput,
      bodyArea,
    ]);
  }

  const isMobileEditing = Boolean(state.mobileOpen && activeNote);
  container.classList.toggle('notes-mobile-editing', isMobileEditing);

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Notes & Ideas' }),
        el('p', { textContent: `${notes.length} notes • Autosaved locally & synced` }),
      ]),
      el('div', { className: 'module-actions' }, [
        el('button', {
          className: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: createNewNote,
        }, [createIcon('plus', 15), 'New Note']),
      ]),
    ]),
    el('div', { className: 'filter-bar notes-filter-bar' }, [
      el('div', { className: 'filter-search' }, [
        el('span', { className: 'filter-search-icon' }, createIcon('search', 15)),
        searchInput,
      ]),
      catFilter,
      sortSelect,
    ]),
    el('div', { className: `notes-layout ${isMobileEditing ? 'has-selection' : ''}` }, [sidebarList, editorCard])
  );
}
