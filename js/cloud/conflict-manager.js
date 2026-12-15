/**
 * Conflict Detection, Sequential Queue Prompting & Safe Multi-Device Record Merging.
 * Never silently overwrites newer cloud data with stale local data,
 * and never drops concurrent conflicts when multiple collections collide.
 */
import { el } from '../utils/helpers.js';
import { openModal, closeDialog } from '../ui/dialogs.js';
import { idb } from '../database/indexeddb.js';

function normalizeForCompare(rec) {
  if (!rec || typeof rec !== 'object') return '';
  const clone = { ...rec };
  delete clone.isDefaultPlaceholder;
  delete clone.updatedAt;
  delete clone.createdAt;
  const keys = Object.keys(clone).sort();
  return JSON.stringify(clone, keys);
}

class ConflictManager {
  constructor() {
    this.activeConflicts = new Map();
    this.pendingQueue = [];
    this.isPromptOpen = false;
    this.activeResolver = null;
  }

  async init() {
    try {
      const saved = await idb.get('sync_meta', 'active_conflicts');
      if (saved && Array.isArray(saved.entries)) {
        for (const details of saved.entries) {
          if (details?.collection) {
            this.activeConflicts.set(details.collection, details);
            if (!this.pendingQueue.includes(details.collection)) {
              this.pendingQueue.push(details.collection);
            }
          }
        }
      }
    } catch {
      // Ignore if IndexedDB not yet ready in unit tests
    }
  }

  async persistConflicts() {
    try {
      if (typeof indexedDB === 'undefined') return;
      const entries = Array.from(this.activeConflicts.values());
      if (entries.length === 0) {
        await idb.delete('sync_meta', 'active_conflicts');
      } else {
        await idb.put('sync_meta', { id: 'active_conflicts', entries, updatedAt: new Date().toISOString() });
      }
    } catch {
      // Ignore storage persistence failures in headless tests
    }
  }

  hasConflict(localModifiedTime, remoteModifiedTime) {
    if (!localModifiedTime || !remoteModifiedTime) return false;
    return remoteModifiedTime !== localModifiedTime;
  }

  /**
   * Detect record-level collisions where BOTH local and remote modified the SAME record ID
   * independently (or one deleted while the other edited) since lastSyncedAt.
   */
  detectRecordConflicts(localRecords = [], remoteRecords = [], lastSyncedAt = '') {
    const remoteMap = new Map();
    for (const r of remoteRecords) {
      if (r && r.id) remoteMap.set(r.id, r);
    }

    const conflicts = [];
    for (const l of localRecords) {
      if (!l || !l.id) continue;
      const r = remoteMap.get(l.id);
      if (!r) continue;
      if (l.isDefaultPlaceholder && !r.isDefaultPlaceholder) continue;
      if (!l.isDefaultPlaceholder && r.isDefaultPlaceholder) continue;

      if (Boolean(l.deleted) === Boolean(r.deleted) && normalizeForCompare(l) === normalizeForCompare(r)) {
        continue;
      }

      const lTime = l.updatedAt || '';
      const rTime = r.updatedAt || '';
      const localChangedSinceSync = !lastSyncedAt || !lTime || lTime > lastSyncedAt;
      const remoteChangedSinceSync = !lastSyncedAt || !rTime || rTime > lastSyncedAt;

      if (localChangedSinceSync && remoteChangedSinceSync) {
        conflicts.push({
          id: l.id,
          title: l.title || r.title || l.id,
          localUpdatedAt: lTime,
          remoteUpdatedAt: rTime,
          localDeleted: Boolean(l.deleted || l.deletedAt),
          remoteDeleted: Boolean(r.deleted || r.deletedAt),
        });
      }
    }
    return conflicts;
  }

  /**
   * Smart record-level merge by id, respecting default placeholder flags and updatedAt timestamps.
   * Preserves deletion tombstones whenever the tombstone is newer or equal.
   */
  mergeRecords(localRecords = [], remoteRecords = [], lastSyncedAt = '') {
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
        if (lastSyncedAt) {
          const lDirty = lTime > lastSyncedAt;
          const rDirty = rTime > lastSyncedAt;
          if (lDirty && !rDirty) {
            mergedMap.set(l.id, l);
            continue;
          }
          if (rDirty && !lDirty) {
            mergedMap.set(l.id, r);
            continue;
          }
        }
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
    this.persistConflicts();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sync:conflict', { detail: details }));
    }
  }

  clearConflict(collection) {
    this.activeConflicts.delete(collection);
    this.pendingQueue = this.pendingQueue.filter((c) => c !== collection);
    this.persistConflicts();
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
      conflictingRecords: details.conflictingRecords || [],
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

  promptConflictResolution({ collection, localCount, remoteCount, conflictingRecords = [], remainingCount = 1, onResolve }) {
    const queueNote = remainingCount > 1
      ? ` (${remainingCount} collections require resolution)`
      : '';

    const sampleItems = conflictingRecords.slice(0, 4).map((c) => c.title || c.id);
    const conflictSummary = conflictingRecords.length > 0
      ? `${conflictingRecords.length} matching item(s) edited on both this device and Google Sheets${sampleItems.length ? `: ${sampleItems.join(', ')}` : ''}.`
      : '';

    const body = el('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, [
      el('p', {
        style: 'font-size:var(--text-sm);color:var(--text-secondary);line-height:1.55;',
        textContent: `The "${collection}" tab in Google Sheets (Personal PA Database) was modified remotely while you also had unsynchronized local edits.`,
      }),
      conflictSummary
        ? el('div', { style: 'font-size:var(--text-xs);color:var(--status-warning);font-weight:500;', textContent: conflictSummary })
        : null,
      el('div', { className: 'card', style: 'padding:12px;background:var(--bg-surface-alt);' }, [
        el('div', { style: 'font-size:var(--text-xs);color:var(--text-secondary);' }, `Local records: ${localCount}`),
        el('div', { style: 'font-size:var(--text-xs);color:var(--text-secondary);margin-top:4px;' }, `Cloud records: ${remoteCount}`),
      ]),
      el('p', {
        style: 'font-size:var(--text-xs);color:var(--text-muted);',
        textContent: 'Recommended: "Smart Merge" keeps the newest version of each item and never discards non-overlapping edits.',
      }),
    ].filter(Boolean));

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
