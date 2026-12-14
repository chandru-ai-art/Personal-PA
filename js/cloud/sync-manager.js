/**
 * Centralized Cloud Synchronization Engine (Google Sheets Primary + Drive Backups):
 * - Immediate IndexedDB load; non-blocking background Sheets sync
 * - Batch read & batch write to Google Sheets API v4 ("Personal PA Database")
 * - Safe snapshot tracking so concurrent edits during an active request are never lost
 * - Sequential multi-collection conflict queue & placeholder-safe settings sync
 */
import { APP_CONFIG } from '../config.js';
import { COLLECTIONS, SYNCABLE_COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { idb } from '../database/indexeddb.js';
import { verifyLocalDatabaseIntegrity } from '../database/integrity.js';
import { getOrCreateDeviceId } from '../database/migration.js';
import { googleAuth } from '../auth/google-auth.js';
import { sheetsService } from '../services/sheets-service.js';
import * as driveApi from './drive-api.js';
import { conflictManager } from './conflict-manager.js';
import { backupManager } from './backup-manager.js';
import { debounce, el } from '../utils/helpers.js';
import { formatRelativeTime, nowIso } from '../utils/dates.js';
import { closeDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

const MAX_CHAINED_FOLLOWUP_PASSES = 5;

class SyncManager {
  constructor() {
    this.state = 'disconnected'; // synced | syncing | offline | pending | error | reconnect_required | conflict | disconnected
    this.lastSyncedAt = null;
    this.lastError = null;
    this.isSyncRunning = false;
    this.resyncRequested = false;
    this.followUpPassCount = 0;
    this.retryCount = 0;
    this.periodicTimer = null;

    this.debouncedFlush = debounce(() => {
      this.syncNow().catch((err) => console.error('Debounced sync error:', err));
    }, APP_CONFIG.SYNC_DEBOUNCE_MS);
  }

  async init() {
    const meta = await idb.get('sync_meta', 'last_sync');
    if (meta?.lastSyncedAt) this.lastSyncedAt = meta.lastSyncedAt;

    storage.onMutate(() => {
      this.updatePendingBadge();
      if (navigator.onLine && googleAuth.isSignedIn()) {
        if (!this.isSyncRunning) {
          this.setState('pending');
        } else {
          this.resyncRequested = true;
        }
        this.debouncedFlush();
      } else {
        this.refreshStateFromEnvironment();
      }
    });

    window.addEventListener('online', () => {
      this.refreshStateFromEnvironment();
      if (googleAuth.isSignedIn()) {
        this.syncNow();
      }
    });

    window.addEventListener('offline', () => {
      this.setState('offline');
    });

    window.addEventListener('auth:changed', () => {
      this.refreshStateFromEnvironment();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine && googleAuth.isSignedIn()) {
        this.syncNow();
      }
    });

    await this.setupPeriodicSync();
    await this.refreshStateFromEnvironment();
    await this.updatePendingBadge();
  }

  async setupPeriodicSync() {
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
    const prefs = await storage.getPreferences();
    const mins = Math.max(1, Number(prefs.syncIntervalMinutes || 2));
    this.periodicTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && googleAuth.isSignedIn()) {
        this.syncNow();
      }
    }, mins * 60000);
  }

  async refreshStateFromEnvironment() {
    const pending = await storage.getPendingSyncCollections();
    if (!navigator.onLine) {
      this.setState('offline');
      return;
    }
    if (googleAuth.reconnectRequired) {
      this.setState('reconnect_required');
      return;
    }
    if (!googleAuth.isSignedIn()) {
      this.setState(pending.length > 0 ? 'pending' : 'disconnected');
      return;
    }
    if (conflictManager.getAllConflicts().length > 0) {
      this.setState('conflict');
      return;
    }
    this.setState(pending.length > 0 ? 'pending' : 'synced');
  }

  setState(newState, errorMessage = null) {
    this.state = newState;
    if (errorMessage !== undefined) this.lastError = errorMessage;
    this.updateStatusUI();
    window.dispatchEvent(new CustomEvent('sync:state', { detail: { state: newState, error: this.lastError } }));
  }

  async updatePendingBadge() {
    const pending = await storage.getPendingSyncCollections();
    const badge = document.getElementById('sync-pending-badge');
    if (badge) {
      badge.textContent = String(pending.length);
      badge.hidden = pending.length === 0;
    }
  }

  updateStatusUI() {
    const btn = document.getElementById('sync-status-btn');
    const label = document.getElementById('sync-status-label');
    if (!btn || !label) return;

    const pillStateMap = {
      synced: 'synced',
      syncing: 'syncing',
      offline: 'offline',
      pending: 'offline',
      error: 'error',
      reconnect_required: 'reconnect_required',
      conflict: 'conflict',
      disconnected: 'disconnected',
    };
    btn.dataset.syncState = pillStateMap[this.state] || 'disconnected';

    const labels = {
      disconnected: 'Auth Required',
      connected: 'Synced',
      syncing: 'Syncing...',
      synced: 'Synced',
      offline: 'Offline',
      pending: 'Pending Changes',
      error: 'Sync Error',
      reconnect_required: 'Authentication Required',
      conflict: 'Conflict Detected',
    };
    label.textContent = labels[this.state] || 'Offline';
  }

  async initialCloudSync() {
    if (!navigator.onLine) {
      throw new Error('First sign-in and initial Google Sheets synchronization require internet access.');
    }
    if (!googleAuth.isSignedIn()) {
      throw new Error('Please sign in with Google first.');
    }
    return this.syncNow({ forcePullMerge: true, showSuccessToast: true });
  }

  async syncPending() {
    return this.syncNow();
  }

  async syncNow({ forcePullMerge = false, showSuccessToast = false, forcePushRestore = false } = {}) {
    if (this.isSyncRunning) {
      this.resyncRequested = true;
      return;
    }
    if (!navigator.onLine) {
      this.setState('offline');
      return;
    }
    if (googleAuth.reconnectRequired || !googleAuth.isSignedIn()) {
      this.setState(googleAuth.reconnectRequired ? 'reconnect_required' : 'disconnected');
      return;
    }

    this.isSyncRunning = true;
    this.resyncRequested = false;
    this.debouncedFlush.cancel();
    this.setState('syncing', null);

    let needFollowUp = false;

    try {
      const manifest = await sheetsService.ensureSpreadsheet();
      const spreadsheetId = manifest.spreadsheetId;
      const driveMeta = await driveApi.getFileMetadata(spreadsheetId);

      // Capture exact pending queue snapshot (seq & updatedAt) before reading local records
      const pendingEntries = await storage.getPendingSyncEntries();
      const pendingMap = new Map(pendingEntries.map((e) => [e.collection, e]));
      const pending = pendingEntries.map((e) => e.collection);

      const remoteChanged = Boolean(
        manifest.lastKnownModifiedTime &&
        driveMeta.modifiedTime &&
        manifest.lastKnownModifiedTime !== driveMeta.modifiedTime
      );

      let remoteTabs = null;
      if (forcePullMerge || forcePushRestore || remoteChanged || pending.length > 0) {
        remoteTabs = await sheetsService.batchReadAllTabs(spreadsheetId);
      }

      const collectionsToWrite = {};
      const existingRowCounts = {};
      const snapshotQueueMeta = {};
      let conflictTriggered = false;

      for (const col of SYNCABLE_COLLECTIONS) {
        const localRecords = await storage.getAll(col, { includeDeleted: true });
        const remoteInfo = remoteTabs?.[col];
        const remoteRecords = remoteInfo?.records || [];
        existingRowCounts[col] = remoteInfo?.rawRowCount || 0;

        const queueEntry = pendingMap.get(col);
        const isDirty = Boolean(queueEntry);

        if (
          remoteChanged &&
          isDirty &&
          !forcePullMerge &&
          !forcePushRestore &&
          col !== COLLECTIONS.ACTIVITY_LOG &&
          col !== COLLECTIONS.SYNC_METADATA
        ) {
          conflictTriggered = true;
          conflictManager.registerConflict(col, {
            collection: col,
            spreadsheetId,
            localRecords,
            remoteRecords,
            remoteModifiedTime: driveMeta.modifiedTime,
            existingRowCount: existingRowCounts[col],
            queueSeq: queueEntry.seq,
            queueUpdatedAt: queueEntry.updatedAt,
          });
          continue;
        }

        // Special protection for SETTINGS placeholder defaults on a clean second device
        if (col === COLLECTIONS.SETTINGS && !forcePushRestore) {
          const localPrefs = localRecords.find((r) => r.id === 'user_preferences');
          const remotePrefs = remoteRecords.find((r) => r.id === 'user_preferences');
          const localIsPlaceholder = Boolean(localPrefs?.isDefaultPlaceholder) && !isDirty;

          if (localIsPlaceholder && remotePrefs) {
            const cleanRemote = remoteRecords.map((r) => ({ ...r, isDefaultPlaceholder: false }));
            await storage.replaceCollectionFromCloud(col, cleanRemote);
            continue;
          }
        }

        if (forcePushRestore && isDirty) {
          collectionsToWrite[col] = localRecords;
          snapshotQueueMeta[col] = queueEntry;
        } else if (forcePullMerge || remoteChanged || (remoteRecords.length > 0 && localRecords.length === 0)) {
          const merged = conflictManager.mergeRecords(localRecords, remoteRecords);
          await storage.replaceCollectionFromCloud(col, merged);
          // Re-restore dirty state if local was edited concurrently during replace
          const needsPush = isDirty || !remoteInfo?.hasHeader || merged.length !== remoteRecords.length;
          if (needsPush) {
            collectionsToWrite[col] = merged;
            if (queueEntry) snapshotQueueMeta[col] = queueEntry;
          }
        } else if (isDirty || !remoteInfo?.hasHeader) {
          collectionsToWrite[col] = localRecords;
          if (queueEntry) snapshotQueueMeta[col] = queueEntry;
        }
      }

      if (Object.keys(collectionsToWrite).length > 0 || forcePullMerge || forcePushRestore) {
        const integrity = await verifyLocalDatabaseIntegrity();
        if (!integrity.ok) {
          const sample = integrity.issues.find((i) => i.severity === 'error');
          throw new Error(`Local integrity check blocked sync (${integrity.errorCount} error(s)): ${sample?.collection || ''} ${sample?.message || ''}`.trim());
        }

        const deviceId = getOrCreateDeviceId();
        const ts = nowIso();
        const metaRows = [];
        for (const col of SYNCABLE_COLLECTIONS.filter((c) => c !== COLLECTIONS.SYNC_METADATA)) {
          const rows = collectionsToWrite[col] || (await storage.getAll(col, { includeDeleted: true }));
          const activeCount = rows.filter((r) => !r.deleted && !r.deletedAt).length;
          metaRows.push({
            id: `sync_${col}`,
            collection: col,
            lastSyncedAt: ts,
            deviceId,
            schemaVersion: APP_CONFIG.SCHEMA_VERSION,
            recordCount: activeCount,
            status: 'synced',
            createdAt: ts,
            updatedAt: ts,
            deleted: false,
            deletedAt: null,
          });
        }
        await storage.replaceCollectionFromCloud(COLLECTIONS.SYNC_METADATA, metaRows);
        collectionsToWrite[COLLECTIONS.SYNC_METADATA] = metaRows;

        await sheetsService.batchWriteCollections(spreadsheetId, collectionsToWrite, existingRowCounts);

        // Clear dirty ONLY for entries unmodified since snapshot was captured!
        for (const col of Object.keys(collectionsToWrite)) {
          const qMeta = snapshotQueueMeta[col];
          if (qMeta) {
            const cleared = await storage.clearDirtyIfUnmodified(col, qMeta.seq, qMeta.updatedAt);
            if (!cleared) needFollowUp = true;
          } else {
            // Do not wipe a queue item created during the in-flight request if collection wasn't dirty at start
            const currentEntry = await idb.get('sync_queue', col);
            if (currentEntry) needFollowUp = true;
          }
        }
      } else {
        manifest.lastKnownModifiedTime = driveMeta.modifiedTime;
        await sheetsService.saveManifest(manifest);
      }

      this.retryCount = 0;
      await this.recordLastSynced();
      await this.updatePendingBadge();

      if (conflictTriggered || conflictManager.getAllConflicts().length > 0) {
        this.setState('conflict', 'Resolve conflict to finish syncing.');
        conflictManager.showNextConflict((col, strategy) => this.resolveConflict(col, strategy));
      } else {
        const stillPending = await storage.getPendingSyncCollections();
        if (stillPending.length > 0 || this.resyncRequested) {
          needFollowUp = true;
          this.setState('pending');
        } else {
          this.followUpPassCount = 0;
          this.setState('synced', null);
          backupManager.maybeRunDailyBackup().catch((e) => console.warn('Daily backup skipped:', e));
          if (showSuccessToast) {
            showToast({
              title: 'Google Sheets Synced',
              message: `Personal PA Database synchronized across all ${SYNCABLE_COLLECTIONS.length} tabs.`,
              type: 'success',
            });
          }
        }
      }
    } catch (err) {
      this.handleSyncFailure(err);
      if (forcePullMerge) throw err;
    } finally {
      this.isSyncRunning = false;
      if (
        (needFollowUp || this.resyncRequested) &&
        navigator.onLine &&
        googleAuth.isSignedIn() &&
        conflictManager.getAllConflicts().length === 0 &&
        this.followUpPassCount < MAX_CHAINED_FOLLOWUP_PASSES
      ) {
        this.followUpPassCount += 1;
        this.resyncRequested = false;
        queueMicrotask(() => {
          this.syncNow().catch((err) => console.error('Follow-up sync error:', err));
        });
      }
    }
  }

  async resolveConflict(collection, strategy) {
    const conflict = conflictManager.activeConflicts.get(collection);
    if (!conflict) return;

    this.setState('syncing', null);
    try {
      if (strategy === 'use_cloud') {
        await storage.replaceCollectionFromCloud(collection, conflict.remoteRecords);
      } else {
        const finalRecords =
          strategy === 'merge'
            ? conflictManager.mergeRecords(conflict.localRecords, conflict.remoteRecords)
            : conflict.localRecords;
        await storage.replaceCollectionFromCloud(collection, finalRecords);
        await sheetsService.batchWriteCollections(
          conflict.spreadsheetId,
          { [collection]: finalRecords },
          { [collection]: conflict.existingRowCount || 0 }
        );
      }

      if (conflict.queueSeq !== undefined) {
        await storage.clearDirtyIfUnmodified(collection, conflict.queueSeq, conflict.queueUpdatedAt);
      } else {
        await storage.clearDirty(collection);
      }

      conflictManager.clearConflict(collection);
      await this.recordLastSynced();
      await this.updatePendingBadge();

      if (conflictManager.getAllConflicts().length > 0) {
        this.setState('conflict', `${conflictManager.getAllConflicts().length} conflict(s) remaining.`);
      } else {
        const pending = await storage.getPendingSyncCollections();
        this.setState(pending.length > 0 ? 'pending' : 'synced', null);
        showToast({ title: 'Conflicts resolved', message: 'All conflicted collections synchronized safely.', type: 'success' });
        if (pending.length > 0) {
          queueMicrotask(() => this.syncNow());
        }
      }
    } catch (err) {
      this.handleSyncFailure(err);
    }
  }

  async refreshFromCloud() {
    if (!navigator.onLine) {
      showToast({ title: 'Offline', message: 'Cannot refresh from Google Sheets while offline.', type: 'warning' });
      return;
    }
    if (!googleAuth.isSignedIn()) {
      showToast({ title: 'Authentication required', message: 'Sign in with Google first.', type: 'warning' });
      return;
    }
    await this.syncNow({ forcePullMerge: true, showSuccessToast: true });
  }

  async recordLastSynced() {
    this.lastSyncedAt = nowIso();
    await idb.put('sync_meta', { id: 'last_sync', lastSyncedAt: this.lastSyncedAt });
  }

  handleSyncFailure(err) {
    console.error('Sync error:', err);
    if (err?.status === 401 || googleAuth.reconnectRequired) {
      this.setState('reconnect_required', err.message);
      return;
    }
    const msg = err?.message || 'Unknown synchronization error.';
    this.setState('error', msg);
    if (this.retryCount < 3 && navigator.onLine && googleAuth.isSignedIn()) {
      this.retryCount += 1;
      const backoffMs = 2000 * Math.pow(2, this.retryCount - 1);
      setTimeout(() => this.syncNow(), backoffMs);
    }
  }

  async openSyncStatusModal() {
    const [pending, manifest] = await Promise.all([
      storage.getPendingSyncCollections(),
      sheetsService.getManifest(),
    ]);

    const content = el('div', { style: 'display:flex;flex-direction:column;gap:14px;' }, [
      el('div', { className: 'card', style: 'padding:14px;background:var(--bg-surface-alt);display:grid;gap:8px;' }, [
        el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);' }, [
          el('span', { style: 'color:var(--text-muted);', textContent: 'Status' }),
          el('strong', { textContent: document.getElementById('sync-status-label')?.textContent || this.state }),
        ]),
        el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);' }, [
          el('span', { style: 'color:var(--text-muted);', textContent: 'Primary Database' }),
          el('span', { textContent: manifest.spreadsheetId ? 'Google Sheets ("Personal PA Database")' : 'Not yet provisioned' }),
        ]),
        el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);' }, [
          el('span', { style: 'color:var(--text-muted);', textContent: 'Last Synced' }),
          el('span', { textContent: this.lastSyncedAt ? formatRelativeTime(this.lastSyncedAt) : 'Never' }),
        ]),
        el('div', { style: 'display:flex;justify-content:space-between;font-size:var(--text-xs);' }, [
          el('span', { style: 'color:var(--text-muted);', textContent: 'Pending Operations' }),
          el('span', { textContent: pending.length ? pending.join(', ') : 'None (0)' }),
        ]),
        this.lastError
          ? el('div', {
              style: 'font-size:var(--text-xs);color:var(--status-danger);margin-top:4px;',
              textContent: `Error: ${this.lastError}`,
            })
          : null,
      ]),
    ]);

    const buttons = [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Close', onClick: closeDialog }),
    ];

    if (conflictManager.getAllConflicts().length > 0) {
      buttons.push(
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: `Resolve Conflicts (${conflictManager.getAllConflicts().length})`,
          onClick: () => {
            closeDialog();
            conflictManager.showNextConflict((col, strategy) => this.resolveConflict(col, strategy));
          },
        })
      );
    } else if (googleAuth.reconnectRequired || !googleAuth.isSignedIn()) {
      buttons.push(
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: googleAuth.reconnectRequired ? 'Reconnect Google' : 'Sign in with Google',
          onClick: async () => {
            closeDialog();
            try {
              await googleAuth.reconnect();
              await this.initialCloudSync();
            } catch (err) {
              showToast({ title: 'Sign-in failed', message: err.message, type: 'error' });
            }
          },
        })
      );
    } else {
      if (manifest.spreadsheetUrl) {
        buttons.push(
          el('a', {
            className: 'btn btn-secondary',
            href: manifest.spreadsheetUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            textContent: 'Open Sheet',
          })
        );
      }
      buttons.push(
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: 'Sync Now',
          onClick: () => {
            closeDialog();
            this.syncNow({ showSuccessToast: true });
          },
        })
      );
    }

    openModal({ title: 'Google Sheets Synchronization Status', content, footerButtons: buttons });
  }
}

export const syncManager = new SyncManager();
