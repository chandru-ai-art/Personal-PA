/**
 * Conflict Detection & Safe Multi-Device Record Merging.
 * Never silently overwrites newer cloud data with stale local data.
 */
import { el } from '../utils/helpers.js';
import { openModal, closeDialog } from '../ui/dialogs.js';

class ConflictManager {
  constructor() {
    this.activeConflicts = new Map();
  }

  hasConflict(localModifiedTime, remoteModifiedTime) {
    if (!localModifiedTime || !remoteModifiedTime) return false;
    return remoteModifiedTime !== localModifiedTime;
  }

  /**
   * Smart record-level merge by id & updatedAt timestamp.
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
    window.dispatchEvent(new CustomEvent('sync:conflict', { detail: details }));
  }

  clearConflict(collection) {
    this.activeConflicts.delete(collection);
  }

  getAllConflicts() {
    return Array.from(this.activeConflicts.values());
  }

  promptConflictResolution({ collection, localCount, remoteCount, onResolve }) {
    const body = el('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, [
      el('p', {
        style: 'font-size:var(--text-sm);color:var(--text-secondary);line-height:1.55;',
        textContent: `The "${collection}" file in Google Drive was modified by another session or device while you also had unsynchronized local changes.`,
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

    openModal({
      title: `Sync Conflict Detected (${collection})`,
      content: body,
      footerButtons: [
        el('button', {
          className: 'btn btn-secondary',
          type: 'button',
          textContent: 'Use Cloud',
          onClick: () => {
            closeDialog();
            onResolve('use_cloud');
          },
        }),
        el('button', {
          className: 'btn btn-secondary',
          type: 'button',
          textContent: 'Keep Local',
          onClick: () => {
            closeDialog();
            onResolve('keep_local');
          },
        }),
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: 'Smart Merge (Recommended)',
          onClick: () => {
            closeDialog();
            onResolve('merge');
          },
        }),
      ],
    });
  }
}

export const conflictManager = new ConflictManager();
