/**
 * Conflict Detection, Sequential Queue Prompting & Safe Multi-Device Record Merging.
 * Never silently overwrites newer cloud data with stale local data,
 * and never drops concurrent conflicts when multiple collections collide.
 */
import { el } from '../utils/helpers.js';
import { openModal, closeDialog } from '../ui/dialogs.js';

class ConflictManager {
  constructor() {
    this.activeConflicts = new Map();
    this.pendingQueue = [];
    this.isPromptOpen = false;
    this.activeResolver = null;
  }

  hasConflict(localModifiedTime, remoteModifiedTime) {
    if (!localModifiedTime || !remoteModifiedTime) return false;
    return remoteModifiedTime !== localModifiedTime;
  }

  /**
   * Smart record-level merge by id, respecting default placeholder flags and updatedAt timestamps.
   */
  mergeRecords(localRecords = [], remoteRecords = []) {
    const mergedMap = new Map();
    for (const r of remoteRecords) {
      if (r && r.id) mergedMap.set(r.id, r);
    }
    for (const l of localRecords) {
      if (!l || !l.id) continue;
      const r = mergedMap.get(l.id);
      if (!r) {
        mergedMap.set(l.id, l);
      } else if (l.isDefaultPlaceholder && !r.isDefaultPlaceholder) {
        // Real cloud record always beats an unmodified device default placeholder
        mergedMap.set(l.id, r);
      } else if (!l.isDefaultPlaceholder && r.isDefaultPlaceholder) {
        mergedMap.set(l.id, l);
      } else {
        const lTime = l.updatedAt || '';
        const rTime = r.updatedAt || '';
        mergedMap.set(l.id, lTime >= rTime ? l : r);
      }
    }
    return Array.from(mergedMap.values());
  }

  registerConflict(collection, details) {
    this.activeConflicts.set(collection, details);
    if (!this.pendingQueue.includes(collection)) {
      this.pendingQueue.push(collection);
    }
    window.dispatchEvent(new CustomEvent('sync:conflict', { detail: details }));
  }

  clearConflict(collection) {
    this.activeConflicts.delete(collection);
    this.pendingQueue = this.pendingQueue.filter((c) => c !== collection);
  }

  getAllConflicts() {
    return Array.from(this.activeConflicts.values());
  }

  getQueueLength() {
    return this.pendingQueue.length;
  }

  /**
   * Sequentially displays one non-dismissible conflict modal at a time until all conflicts are resolved.
   */
  showNextConflict(onResolve) {
    if (onResolve) {
      this.activeResolver = onResolve;
    }
    if (this.isPromptOpen) return;

    while (this.pendingQueue.length > 0 && !this.activeConflicts.has(this.pendingQueue[0])) {
      this.pendingQueue.shift();
    }
    if (this.pendingQueue.length === 0) return;

    const nextCol = this.pendingQueue[0];
    const details = this.activeConflicts.get(nextCol);
    if (!details || !this.activeResolver) return;

    this.isPromptOpen = true;
    this.promptConflictResolution({
      collection: details.collection,
      localCount: details.localRecords.length,
      remoteCount: details.remoteRecords.length,
      remainingCount: this.pendingQueue.length,
      onResolve: async (strategy) => {
        try {
          await this.activeResolver(nextCol, strategy);
        } finally {
          this.isPromptOpen = false;
          this.showNextConflict();
        }
      },
    });
  }

  promptConflictResolution({ collection, localCount, remoteCount, remainingCount = 1, onResolve }) {
    const queueNote = remainingCount > 1
      ? ` (${remainingCount} collections require resolution)`
      : '';

    const body = el('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, [
      el('p', {
        style: 'font-size:var(--text-sm);color:var(--text-secondary);line-height:1.55;',
        textContent: `The "${collection}" tab in Google Sheets (Personal PA Database) was modified by another session or device while you also had unsynchronized local changes.`,
      }),
      el('div', { className: 'card', style: 'padding:12px;background:var(--bg-surface-alt);' }, [
        el('div', { style: 'font-size:var(--text-xs);color:var(--text-secondary);' }, `Local records: ${localCount}`),
        el('div', { style: 'font-size:var(--text-xs);color:var(--text-secondary);margin-top:4px;' }, `Cloud records: ${remoteCount}`),
      ]),
      el('p', {
        style: 'font-size:var(--text-xs);color:var(--text-muted);',
        textContent: 'Recommended: "Smart Merge" combines records from both sources by keeping the newest timestamp per item.',
      }),
    ]);

    const resolveChoice = async (strategy) => {
      closeDialog();
      await onResolve(strategy);
    };

    openModal({
      title: `Sync Conflict Detected (${collection})${queueNote}`,
      content: body,
      dismissible: false,
      footerButtons: [
        el('button', {
          className: 'btn btn-secondary',
          type: 'button',
          textContent: 'Use Cloud',
          onClick: () => resolveChoice('use_cloud'),
        }),
        el('button', {
          className: 'btn btn-secondary',
          type: 'button',
          textContent: 'Keep Local',
          onClick: () => resolveChoice('keep_local'),
        }),
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: 'Smart Merge (Recommended)',
          onClick: () => resolveChoice('merge'),
        }),
      ],
    });
  }
}

export const conflictManager = new ConflictManager();
