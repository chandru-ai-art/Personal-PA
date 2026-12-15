/**
 * Module 10: Global Search (Instant search across Schedules, Tasks, Events, Projects, Notes, Habits).
 * Works 100% offline using IndexedDB cached data and supports Ctrl+K / / keyboard shortcuts.
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { el } from '../utils/helpers.js';
import { createIcon } from '../ui/icons.js';
import { router } from '../router.js';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: COLLECTIONS.SCHEDULES, label: 'Schedules', route: 'schedules', icon: 'clock' },
  { id: COLLECTIONS.TODOS, label: 'Tasks', route: 'tasks', icon: 'checkSquare' },
  { id: COLLECTIONS.GOALS, label: 'Goals', route: 'habits', icon: 'target' },
  { id: COLLECTIONS.EVENTS, label: 'Events', route: 'events', icon: 'calendarRange' },
  { id: COLLECTIONS.PROJECTS, label: 'Projects', route: 'projects', icon: 'folderKanban' },
  { id: COLLECTIONS.NOTES, label: 'Notes', route: 'notes', icon: 'fileText' },
  { id: COLLECTIONS.HABITS, label: 'Habits', route: 'habits', icon: 'flame' },
  { id: COLLECTIONS.TIME_LOGS, label: 'Time Logs', route: 'time-tracker', icon: 'timer' },
];

let isOpen = false;
let activeCategory = 'all';
let activeIndex = 0;
let searchLastFocused = null;
let searchKeyHandler = null;

export function closeGlobalSearch() {
  const root = document.getElementById('search-modal-root');
  if (!root) return;
  if (searchKeyHandler) {
    document.removeEventListener('keydown', searchKeyHandler);
    searchKeyHandler = null;
  }
  root.replaceChildren();
  root.hidden = true;
  isOpen = false;
  document.body.classList.remove('modal-open');
  document.body.style.overflow = '';
  const shell = document.getElementById('app-shell');
  if (shell) shell.inert = false;
  if (searchLastFocused && typeof searchLastFocused.focus === 'function' && document.contains(searchLastFocused)) {
    searchLastFocused.focus();
  }
  searchLastFocused = null;
}

export async function openGlobalSearch() {
  const root = document.getElementById('search-modal-root');
  if (!root) return;
  searchLastFocused = document.activeElement;
  isOpen = true;
  activeIndex = 0;

  const [schedules, todos, events, projects, notes, habits, goals, timeLogs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getAll(COLLECTIONS.TODOS),
    storage.getAll(COLLECTIONS.EVENTS),
    storage.getAll(COLLECTIONS.PROJECTS),
    storage.getAll(COLLECTIONS.NOTES),
    storage.getAll(COLLECTIONS.HABITS),
    storage.getAll(COLLECTIONS.GOALS),
    storage.getAll(COLLECTIONS.TIME_LOGS),
  ]);

  const index = [
    ...schedules.map((r) => ({ col: COLLECTIONS.SCHEDULES, route: 'schedules', icon: 'clock', title: r.title, sub: `${r.date} ${r.startTime} • ${r.category}`, hay: `${r.title} ${r.description} ${r.category} ${r.location}`.toLowerCase() })),
    ...todos.map((r) => ({ col: COLLECTIONS.TODOS, route: 'tasks', icon: 'checkSquare', title: r.title, sub: `${r.status} • ${r.priority}${r.dueDate ? ` • Due ${r.dueDate}` : ''}`, hay: `${r.title} ${r.description} ${r.category}`.toLowerCase() })),
    ...goals.map((r) => ({ col: COLLECTIONS.GOALS, route: 'habits', icon: 'target', title: r.title, sub: `${r.progress}% • ${r.status} • ${r.category}`, hay: `${r.title} ${r.description} ${r.category}`.toLowerCase() })),
    ...events.map((r) => ({ col: COLLECTIONS.EVENTS, route: 'events', icon: 'calendarRange', title: r.title, sub: `${r.startDate} • ${r.category}`, hay: `${r.title} ${r.description} ${r.category} ${r.location}`.toLowerCase() })),
    ...projects.map((r) => ({ col: COLLECTIONS.PROJECTS, route: 'projects', icon: 'folderKanban', title: r.title, sub: `${r.status} • ${r.category}`, hay: `${r.title} ${r.description} ${r.category}`.toLowerCase() })),
    ...notes.map((r) => ({ col: COLLECTIONS.NOTES, route: 'notes', icon: 'fileText', title: r.title, sub: `${r.category} • ${(r.content || '').slice(0, 60)}`, hay: `${r.title} ${r.content} ${(r.tags || []).join(' ')} ${r.category}`.toLowerCase() })),
    ...habits.map((r) => ({ col: COLLECTIONS.HABITS, route: 'habits', icon: 'flame', title: r.title, sub: `${r.frequency} • ${(r.completions || []).length} completions`, hay: `${r.title} ${r.description}`.toLowerCase() })),
    ...timeLogs.map((r) => ({ col: COLLECTIONS.TIME_LOGS, route: 'time-tracker', icon: 'timer', title: r.title, sub: `${r.date} • ${Math.round((r.durationSeconds || 0) / 60)}m • ${r.category}`, hay: `${r.title} ${r.category} ${r.notes}`.toLowerCase() })),
  ];

  const input = el('input', {
    className: 'search-palette-input',
    type: 'text',
    placeholder: 'Search schedules, tasks, events, projects, notes, habits...',
    'aria-label': 'Global search query',
  });

  const resultsBox = el('div', { className: 'search-palette-results' });
  const filterBar = el('div', { className: 'search-palette-filters' });

  let currentMatches = [];

  const renderResults = () => {
    const q = input.value.trim().toLowerCase();
    currentMatches = index
      .filter((item) => {
        if (activeCategory !== 'all' && item.col !== activeCategory) return false;
        if (q && !item.hay.includes(q)) return false;
        return true;
      })
      .slice(0, 30);

    if (activeIndex >= currentMatches.length) activeIndex = Math.max(0, currentMatches.length - 1);

    resultsBox.replaceChildren();
    if (currentMatches.length === 0) {
      resultsBox.appendChild(
        el('div', { style: 'padding:28px;text-align:center;color:var(--text-muted);font-size:var(--text-xs);', textContent: 'No matching records found.' })
      );
      return;
    }

    currentMatches.forEach((m, idx) => {
      resultsBox.appendChild(
        el('button', {
          type: 'button',
          className: `search-result-item ${idx === activeIndex ? 'active' : ''}`,
          onClick: () => {
            closeGlobalSearch();
            router.navigate(m.route);
          },
        }, [
          el('div', { style: 'display:flex;align-items:center;gap:10px;min-width:0;' }, [
            createIcon(m.icon, 15),
            el('div', { style: 'min-width:0;' }, [
              el('div', { style: 'font-size:var(--text-sm);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', textContent: m.title }),
              el('div', { style: 'font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', textContent: m.sub }),
            ]),
          ]),
          el('span', { className: 'badge badge-neutral', textContent: m.route }),
        ])
      );
    });
  };

  const renderFilters = () => {
    filterBar.replaceChildren(
      ...CATEGORIES.map((cat) =>
        el('button', {
          type: 'button',
          className: `segmented-btn ${activeCategory === cat.id ? 'active' : ''}`,
          textContent: cat.label,
          onClick: () => {
            activeCategory = cat.id;
            activeIndex = 0;
            renderFilters();
            renderResults();
          },
        })
      )
    );
  };

  input.addEventListener('input', () => {
    activeIndex = 0;
    renderResults();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeGlobalSearch();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentMatches.length) activeIndex = (activeIndex + 1) % currentMatches.length;
      renderResults();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentMatches.length) activeIndex = (activeIndex - 1 + currentMatches.length) % currentMatches.length;
      renderResults();
    } else if (e.key === 'Enter' && currentMatches[activeIndex]) {
      e.preventDefault();
      const target = currentMatches[activeIndex];
      closeGlobalSearch();
      router.navigate(target.route);
    }
  });

  const palette = el('div', { className: 'search-palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Global Search' }, [
    el('div', { className: 'search-palette-input-wrap' }, [
      createIcon('search', 18),
      input,
      el('button', { className: 'icon-btn', type: 'button', 'aria-label': 'Close search', onClick: closeGlobalSearch }, createIcon('x', 16)),
    ]),
    filterBar,
    resultsBox,
  ]);

  root.replaceChildren(palette);
  root.hidden = false;
  document.body.classList.add('modal-open');
  document.body.style.overflow = 'hidden';
  const shell = document.getElementById('app-shell');
  if (shell) shell.inert = true;
  if (searchKeyHandler) document.removeEventListener('keydown', searchKeyHandler);
  searchKeyHandler = (e) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      closeGlobalSearch();
    }
  };
  document.addEventListener('keydown', searchKeyHandler);
  root.onclick = (e) => {
    if (e.target === root) closeGlobalSearch();
  };

  renderFilters();
  renderResults();
  input.focus();
}

export function initGlobalSearchShortcut() {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (isOpen) closeGlobalSearch();
      else openGlobalSearch();
    } else if (
      e.key === '/' &&
      !isOpen &&
      !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')
    ) {
      e.preventDefault();
      openGlobalSearch();
    }
  });
}
