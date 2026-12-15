/**
 * Centralized Cloud Synchronization Engine (Google Sheets Primary + Drive Backups):
 * - Immediate IndexedDB load; local-first durable outbox queue
 * - Single-flight coalescing + cross-tab lock (Web Locks API + IndexedDB lease fallback)
 * - Atomic post-write queue clearing (never drops dirty state before remote write confirmation)
 * - Error classification, redacted diagnostics, exponential backoff + jitter, and record-level conflict detection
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
import {
  classifySyncError,
  computeBackoffDelayMs,
  sanitizeErrorForDiagnostics,
} from './sync-errors.js';
import { debounce, el, generateId } from '../utils/helpers.js';
import { formatRelativeTime, nowIso } from '../utils/dates.js';
import { closeDialog, openModal } from '../ui/dialogs.js';
import { createIcon } from '../ui/icons.js';
import { showToast } from '../ui/toast.js';

const MAX_CHAINED_FOLLOWUP_PASSES = 5;
const MAX_RETRY_ATTEMPTS = 4;
const SYNC_LOCK_META_ID = 'sync_lock';
const SYNC_LOCK_TTL_MS = 45000;
const SYNC_DIAGNOSTICS_META_ID = 'sync_diagnostics';
const MIN_PASSIVE_RESUME_MS = 12000;

export class SyncManager {
  constructor() {
    this.state = 'disconnected'; // synced | syncing | offline | pending | error | reconnect_required | permission_required | conflict | partial | disconnected
    this.driveState = 'idle'; // idle | ok | offline | auth_required | error
    this.lastSyncedAt = null;
    this.lastError = null;
    this.lastErrorCategory = null;
    this.isSyncRunning = false;
    this.resyncRequested = false;
    this.pendingOptions = {};
    this.activeSyncPromise = null;
    this.followUpPassCount = 0;
    this.retryCount = 0;
    this.retryTimer = null;
    this.periodicTimer = null;
    this.lastBackgroundTriggerAt = 0;
    this.tabId = generateId('tab');

    this.debouncedFlush = debounce(() => {
      this.syncNow().catch((err) => console.error('Debounced sync error:', err));
    }, APP_CONFIG.SYNC_DEBOUNCE_MS);
  }

  async init() {
    const [meta] = await Promise.all([
      idb.get('sync_meta', 'last_sync'),
      conflictManager.init(),
    ]);
    if (meta?.lastSyncedAt) this.lastSyncedAt = meta.lastSyncedAt;

    storage.onMutate(() => {
      this.updatePendingBadge();
      if (navigator.onLine && googleAuth.isSignedIn()) {
        if (!this.isSyncRunning) {
          this.setState('pending', this.lastErrorCategory === 'auth_expired' ? null : undefined);
        } else {
          this.resyncRequested = true;
        }
        this.debouncedFlush();
      } else {
        this.refreshStateFromEnvironment();
      }
    });

    window.addEventListener('online', () => {
      this.clearRetryTimer();
      this.retryCount = 0;
      this.refreshStateFromEnvironment();
      if (googleAuth.isSignedIn()) {
        this.syncNow().catch((err) => console.warn('Online recovery sync error:', err?.message || err));
      }
    });

    window.addEventListener('offline', () => {
      this.clearRetryTimer();
      this.debouncedFlush.cancel();
      this.setState('offline');
    });

    window.addEventListener('auth:changed', (e) => {
      this.clearRetryTimer();
      if (e?.detail?.signedIn) {
        this.retryCount = 0;
        this.lastError = null;
        this.lastErrorCategory = null;
      }
      this.refreshStateFromEnvironment();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.handlePassiveResume().catch(() => {});
      }
    });

    window.addEventListener('app:resumed', () => {
      this.handlePassiveResume().catch(() => {});
    });

    await this.setupPeriodicSync();
    await this.refreshStateFromEnvironment();
    await this.updatePendingBadge();
  }

  async handlePassiveResume() {
    await this.refreshStateFromEnvironment();
    if (!navigator.onLine || !googleAuth.isSignedIn()) return;
    const pending = await storage.getPendingSyncCollections();
    const now = Date.now();
    if (pending.length > 0 || now - this.lastBackgroundTriggerAt >= MIN_PASSIVE_RESUME_MS) {
      this.lastBackgroundTriggerAt = now;
      await this.syncNow();
    }
  }

  clearRetryTimer() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  async setupPeriodicSync() {
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
    const prefs = await storage.getPreferences();
    const mins = Math.max(1, Number(prefs.syncIntervalMinutes || 2));
    this.periodicTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && googleAuth.isSignedIn() && !this.isSyncRunning) {
        this.syncNow().catch(() => {});
      }
    }, mins * 60000);
  }

  async refreshStateFromEnvironment() {
    const [pendingEntries, driveMeta] = await Promise.all([
      storage.getPendingSyncEntries(),
      idb.get('sync_meta', 'last_drive_backup').catch(() => null),
    ]);
    if (driveMeta?.status === 'error') {
      this.driveState = 'error';
    } else if (driveMeta?.status === 'ok') {
      this.driveState = 'ok';
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.setState('offline');
      return;
    }
    if (googleAuth.permissionRequired) {
      this.setState('permission_required', googleAuth.lastAuthError || undefined);
      return;
    }
    if (googleAuth.reconnectRequired) {
      this.setState('reconnect_required', googleAuth.lastAuthError || undefined);
      return;
    }
    if (!googleAuth.isSignedIn()) {
      this.setState(pendingEntries.length > 0 ? 'pending' : 'disconnected');
      return;
    }
    if (conflictManager.getAllConflicts().length > 0) {
      this.setState('conflict');
      return;
    }
    const failedEntries = pendingEntries.filter((e) => e.status === 'failed');
    if (failedEntries.length > 0 && !this.isSyncRunning) {
      this.setState('error', failedEntries[0].lastError || undefined);
      return;
    }
    if (pendingEntries.length > 0) {
      this.setState('pending');
      return;
    }
    if (driveMeta?.status === 'error') {
      this.setState('partial', driveMeta.errorMessage || undefined);
      return;
    }
    this.setState('synced', null);
  }

  setState(newState, errorMessage = undefined, errorCategory = undefined) {
    this.state = newState;
    if (errorMessage !== undefined) this.lastError = errorMessage;
    if (errorCategory !== undefined) this.lastErrorCategory = errorCategory;
    if (newState === 'synced') {
      this.lastError = null;
      this.lastErrorCategory = null;
    }
    this.updateStatusUI();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('sync:state', {
          detail: {
            state: newState,
            driveState: this.driveState,
            error: this.lastError,
            category: this.lastErrorCategory,
          },
        })
      );
    }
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
    const iconSlot = document.getElementById('sync-status-icon');
    if (!btn || !label) return;

    const pillStateMap = {
      synced: 'synced',
      syncing: 'syncing',
      offline: 'offline',
      pending: 'pending',
      partial: 'partial',
      error: 'error',
      reconnect_required: 'reconnect_required',
      permission_required: 'permission_required',
      conflict: 'conflict',
      disconnected: 'disconnected',
    };
    const resolvedState = pillStateMap[this.state] || 'disconnected';
    btn.dataset.syncState = resolvedState;

    const labels = {
      disconnected: 'Local Only',
      connected: 'Synced',
      syncing: 'Syncing...',
      synced: 'Synced',
      offline: 'Offline',
      pending: 'Pending Sync',
      partial: 'Partial Sync',
      error: 'Sync Error',
      reconnect_required: 'Reconnect',
      permission_required: 'Permission',
      conflict: 'Conflict',
    };
    const textLabel = labels[this.state] || 'Local Only';
    label.textContent = textLabel;

    const iconMap = {
      synced: 'checkCircle',
      syncing: 'refresh',
      offline: 'wifiOff',
      pending: 'clock',
      partial: 'alertTriangle',
      error: 'alertCircle',
      reconnect_required: 'shield',
      permission_required: 'shield',
      conflict: 'alertTriangle',
      disconnected: 'cloud',
    };
    if (iconSlot) {
      iconSlot.replaceChildren(createIcon(iconMap[resolvedState] || 'cloud', 14));
    }

    const descriptiveTooltip = this.lastError
      ? `Sync status: ${textLabel} — ${this.lastError}`
      : `Sync status: ${textLabel}`;
    btn.title = descriptiveTooltip;
    btn.setAttribute('aria-label', descriptiveTooltip);
  }

  async recordDiagnosticEntry(err, context = 'sync') {
    try {
      if (typeof indexedDB === 'undefined') return;
      const entry = sanitizeErrorForDiagnostics(err, context);
      const existing = await idb.get('sync_meta', SYNC_DIAGNOSTICS_META_ID);
      const history = Array.isArray(existing?.entries) ? existing.entries : [];
      const next = [entry, ...history].slice(0, 15);
      await idb.put('sync_meta', {
        id: SYNC_DIAGNOSTICS_META_ID,
        entries: next,
        updatedAt: nowIso(),
      });
    } catch {
      // Ignore diagnostic write failure
    }
  }

  async acquireCrossTabLease() {
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      let releaseLease = () => {};
      let resolveAttempt;
      const attemptPromise = new Promise((res) => {
        resolveAttempt = res;
      });
      const lockPromise = navigator.locks.request(
        'personal_pa_sync_lock',
        { ifAvailable: true },
        (lock) => {
          if (!lock) {
            resolveAttempt(false);
            return false;
          }
          resolveAttempt(true);
          return new Promise((res) => {
            releaseLease = res;
          });
        }
      );
      const granted = await attemptPromise;
      if (granted) {
        return {
          acquired: true,
          release: async () => {
            releaseLease(true);
            await lockPromise.catch(() => {});
          },
        };
      }
      return { acquired: false, release: async () => {} };
    }

    // Fallback IndexedDB time-bounded lease when Web Locks API is absent
    try {
      const now = Date.now();
      const existing = await idb.get('sync_meta', SYNC_LOCK_META_ID);
      if (existing && existing.ownerId !== this.tabId && Number(existing.expiresAt) > now) {
        return { acquired: false, release: async () => {} };
      }
      await idb.put('sync_meta', {
        id: SYNC_LOCK_META_ID,
        ownerId: this.tabId,
        acquiredAt: nowIso(),
        expiresAt: now + SYNC_LOCK_TTL_MS,
      });
      return {
        acquired: true,
        release: async () => {
          const current = await idb.get('sync_meta', SYNC_LOCK_META_ID).catch(() => null);
          if (current?.ownerId === this.tabId) {
            await idb.delete('sync_meta', SYNC_LOCK_META_ID).catch(() => {});
          }
        },
      };
    } catch {
      return { acquired: true, release: async () => {} };
    }
  }

  async initialCloudSync() {
    if (!navigator.onLine) {
      throw new Error('First sign-in and initial Google Sheets synchronization require internet access.');
    }
    if (!googleAuth.isSignedIn()) {
      throw new Error('Please sign in with Google first.');
    }
    return this.syncNow({ forcePullMerge: true, showSuccessToast: true, manual: true });
  }

  async syncPending() {
    return this.syncNow();
  }

  async syncNow(options = {}) {
    const normalized = {
      forcePullMerge: Boolean(options.forcePullMerge),
      showSuccessToast: Boolean(options.showSuccessToast),
      forcePushRestore: Boolean(options.forcePushRestore),
      manual: Boolean(options.manual || options.showSuccessToast),
      isRetry: Boolean(options.isRetry),
    };

    if (normalized.manual) {
      this.clearRetryTimer();
      this.retryCount = 0;
    }

    if (this.isSyncRunning && this.activeSyncPromise) {
      this.resyncRequested = true;
      this.pendingOptions = {
        forcePullMerge: Boolean(this.pendingOptions.forcePullMerge || normalized.forcePullMerge),
        showSuccessToast: Boolean(this.pendingOptions.showSuccessToast || normalized.showSuccessToast),
        forcePushRestore: Boolean(this.pendingOptions.forcePushRestore || normalized.forcePushRestore),
        manual: Boolean(this.pendingOptions.manual || normalized.manual),
      };
      return this.activeSyncPromise;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.setState('offline');
      if (normalized.manual) {
        showToast({
          title: 'Offline',
          message: 'Your changes are saved on this device and will sync when the connection returns.',
          type: 'warning',
        });
      }
      return { ok: false, state: 'offline' };
    }

    if (googleAuth.permissionRequired) {
      this.setState('permission_required', googleAuth.lastAuthError || 'Drive permission is required.');
      if (normalized.manual) {
        showToast({
          title: 'Permission Required',
          message: this.lastError,
          type: 'warning',
        });
      }
      return { ok: false, state: 'permission_required' };
    }

    if (googleAuth.reconnectRequired || !googleAuth.isSignedIn()) {
      const target = googleAuth.reconnectRequired ? 'reconnect_required' : 'disconnected';
      this.setState(target);
      if (normalized.manual) {
        showToast({
          title: googleAuth.reconnectRequired ? 'Reauthorization Required' : 'Sign in Required',
          message: googleAuth.reconnectRequired
            ? 'Google authorization has expired. Reconnect your Google account to sync.'
            : 'Sign in with Google first to synchronize.',
          type: 'warning',
        });
      }
      return { ok: false, state: target };
    }

    const lease = await this.acquireCrossTabLease();
    if (!lease.acquired) {
      this.resyncRequested = true;
      return { ok: false, state: 'locked' };
    }

    this.isSyncRunning = true;
    this.resyncRequested = false;
    this.pendingOptions = {};
    this.debouncedFlush.cancel();
    this.setState('syncing', undefined, undefined);

    const runPromise = (async () => {
      let needFollowUp = false;
      try {
        const passResult = await this.executeSyncPass(normalized);
        needFollowUp = Boolean(passResult.needFollowUp);
        return passResult;
      } catch (err) {
        await this.handleSyncFailure(err, { manual: normalized.manual });
        if (normalized.forcePullMerge) throw err;
        return { ok: false, state: this.state, error: err };
      } finally {
        this.isSyncRunning = false;
        this.activeSyncPromise = null;
        await lease.release();

        const queuedFollowUpOpts = { ...this.pendingOptions };
        const shouldFollowUp = needFollowUp || this.resyncRequested;
        if (
          shouldFollowUp &&
          navigator.onLine &&
          googleAuth.isSignedIn() &&
          conflictManager.getAllConflicts().length === 0 &&
          this.followUpPassCount < MAX_CHAINED_FOLLOWUP_PASSES
        ) {
          this.followUpPassCount += 1;
          this.resyncRequested = false;
          this.pendingOptions = {};
          queueMicrotask(() => {
            this.syncNow(queuedFollowUpOpts).catch((err) => console.error('Follow-up sync error:', err));
          });
        } else {
          this.followUpPassCount = 0;
          this.pendingOptions = {};
        }
      }
    })();

    this.activeSyncPromise = runPromise;
    return runPromise;
  }

  async executeSyncPass({ forcePullMerge = false, showSuccessToast = false, forcePushRestore = false } = {}) {
    let needFollowUp = false;
    const manifest = await sheetsService.ensureSpreadsheet();
    const spreadsheetId = manifest.spreadsheetId;
    const driveMeta = await driveApi.getFileMetadata(spreadsheetId);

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
    const cleanPullCollections = [];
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
        const recordConflicts = conflictManager.detectRecordConflicts(
          localRecords,
          remoteRecords,
          this.lastSyncedAt || ''
        );

        if (recordConflicts.length > 0) {
          conflictTriggered = true;
          conflictManager.registerConflict(col, {
            collection: col,
            spreadsheetId,
            localRecords,
            remoteRecords,
            conflictingRecords: recordConflicts,
            remoteModifiedTime: driveMeta.modifiedTime,
            existingRowCount: existingRowCounts[col],
            queueSeq: queueEntry.seq,
            queueUpdatedAt: queueEntry.updatedAt,
            queueOpId: queueEntry.opId || null,
          });
          continue;
        }

        // Non-overlapping concurrent edits: safely merge by record ID without discarding either side!
        const merged = conflictManager.mergeRecords(localRecords, remoteRecords, this.lastSyncedAt || '');
        await storage.replaceCollectionFromCloud(col, merged, { clearSyncQueue: false });
        collectionsToWrite[col] = merged;
        snapshotQueueMeta[col] = queueEntry;
        continue;
      }

      if (col === COLLECTIONS.SETTINGS && !forcePushRestore) {
        const localPrefs = localRecords.find((r) => r.id === 'user_preferences');
        const remotePrefs = remoteRecords.find((r) => r.id === 'user_preferences');
        const localIsPlaceholder = Boolean(localPrefs?.isDefaultPlaceholder) && !isDirty;

        if (localIsPlaceholder && remotePrefs) {
          const cleanRemote = remoteRecords.map((r) => ({ ...r, isDefaultPlaceholder: false }));
          await storage.replaceCollectionFromCloud(col, cleanRemote, { clearSyncQueue: true });
          continue;
        }
      }

      if (forcePushRestore && isDirty) {
        collectionsToWrite[col] = localRecords;
        snapshotQueueMeta[col] = queueEntry;
      } else if (forcePullMerge || remoteChanged || (remoteRecords.length > 0 && localRecords.length === 0)) {
        const merged = conflictManager.mergeRecords(localRecords, remoteRecords, this.lastSyncedAt || '');
        const needsPush = isDirty || !remoteInfo?.hasHeader || merged.length !== remoteRecords.length;
        // CRITICAL: keep dirty state intact until batchWriteCollections succeeds!
        await storage.replaceCollectionFromCloud(col, merged, { clearSyncQueue: !needsPush });
        if (needsPush) {
          collectionsToWrite[col] = merged;
          if (queueEntry) snapshotQueueMeta[col] = queueEntry;
        } else {
          cleanPullCollections.push(col);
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
        const intErr = new Error(
          `Local integrity check blocked sync (${integrity.errorCount} error(s)): ${sample?.collection || ''} ${sample?.message || ''}`.trim()
        );
        intErr.code = 'INTEGRITY_ERROR';
        intErr.status = 400;
        throw intErr;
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
      collectionsToWrite[COLLECTIONS.SYNC_METADATA] = metaRows;

      // Write remotely BEFORE finalizing SYNC_METADATA locally or clearing sync_queue
      await sheetsService.batchWriteCollections(spreadsheetId, collectionsToWrite, existingRowCounts);
      await storage.replaceCollectionFromCloud(COLLECTIONS.SYNC_METADATA, metaRows, { clearSyncQueue: true });

      for (const col of Object.keys(collectionsToWrite)) {
        if (col === COLLECTIONS.SYNC_METADATA) continue;
        const qMeta = snapshotQueueMeta[col];
        if (qMeta) {
          const cleared = await storage.clearDirtyIfUnmodified(col, qMeta.seq, qMeta.updatedAt, qMeta.opId || null);
          if (!cleared) needFollowUp = true;
        } else {
          const currentEntry = await idb.get('sync_queue', col);
          if (currentEntry) needFollowUp = true;
        }
      }
    } else if (!conflictTriggered && manifest.lastKnownModifiedTime !== driveMeta.modifiedTime) {
      manifest.lastKnownModifiedTime = driveMeta.modifiedTime;
      await sheetsService.saveManifest(manifest);
    }

    this.retryCount = 0;
    await this.recordLastSynced();
    await this.updatePendingBadge();

    if (conflictTriggered || conflictManager.getAllConflicts().length > 0) {
      this.setState('conflict', 'Resolve conflict to finish syncing.');
      conflictManager.showNextConflict((col, strategy) => this.resolveConflict(col, strategy));
      return { ok: false, state: 'conflict', needFollowUp };
    }

    const stillPending = await storage.getPendingSyncCollections();
    if (stillPending.length > 0 || this.resyncRequested) {
      this.setState('pending');
      return { ok: true, state: 'pending', needFollowUp: true };
    }

    this.followUpPassCount = 0;
    const dailyRec = await backupManager.maybeRunDailyBackup().catch((e) => {
      console.warn('Daily backup skipped:', e?.message || e);
      return null;
    });

    if (dailyRec?.driveStatus === 'error') {
      this.driveState = 'error';
      this.setState('partial', `Google Sheets synced cleanly, but Drive backup failed: ${dailyRec.driveUploadError}`, dailyRec.driveErrorCategory);
      return { ok: true, state: 'partial', needFollowUp: false };
    }
    if (dailyRec?.driveFileId) {
      this.driveState = 'ok';
    } else {
      const prevDriveMeta = await idb.get('sync_meta', 'last_drive_backup').catch(() => null);
      if (prevDriveMeta?.status === 'ok') this.driveState = 'ok';
      else if (prevDriveMeta?.status === 'error') this.driveState = 'error';
    }

    this.setState('synced', null, null);
    if (showSuccessToast) {
      showToast({
        title: 'Google Sheets Synced',
        message: `Personal PA Database synchronized across all ${SYNCABLE_COLLECTIONS.length} tabs.`,
        type: 'success',
      });
    }
    return { ok: true, state: 'synced', needFollowUp: false };
  }

  async resolveConflict(collection, strategy) {
    const conflict = conflictManager.activeConflicts.get(collection);
    if (!conflict) return;

    this.setState('syncing', undefined, undefined);
    try {
      if (strategy === 'use_cloud') {
        await storage.replaceCollectionFromCloud(collection, conflict.remoteRecords, { clearSyncQueue: true });
      } else {
        const finalRecords =
          strategy === 'merge'
            ? conflictManager.mergeRecords(conflict.localRecords, conflict.remoteRecords, this.lastSyncedAt || '')
            : conflict.localRecords;

        // Push remotely FIRST; only update local & clear dirty after remote write succeeds!
        await sheetsService.batchWriteCollections(
          conflict.spreadsheetId,
          { [collection]: finalRecords },
          { [collection]: conflict.existingRowCount || 0 }
        );
        await storage.replaceCollectionFromCloud(collection, finalRecords, { clearSyncQueue: false });
      }

      if (conflict.queueSeq !== undefined) {
        await storage.clearDirtyIfUnmodified(
          collection,
          conflict.queueSeq,
          conflict.queueUpdatedAt,
          conflict.queueOpId || null
        );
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
        this.setState(pending.length > 0 ? 'pending' : 'synced', null, null);
        showToast({ title: 'Conflicts resolved', message: 'All conflicted collections synchronized safely.', type: 'success' });
        if (pending.length > 0) {
          queueMicrotask(() => this.syncNow());
        }
      }
    } catch (err) {
      await this.handleSyncFailure(err, { manual: true });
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
    await this.syncNow({ forcePullMerge: true, showSuccessToast: true, manual: true });
  }

  async recordLastSynced() {
    this.lastSyncedAt = nowIso();
    await idb.put('sync_meta', { id: 'last_sync', lastSyncedAt: this.lastSyncedAt });
  }

  async handleSyncFailure(err, { manual = false } = {}) {
    await this.recordDiagnosticEntry(err, 'sheets_sync');
    const info = classifySyncError(err);

    if (info.category === 'permission_required' && info.code === 'INSUFFICIENT_SCOPE') {
      googleAuth.handlePermissionError(info.userMessage);
    }

    const pendingCols = await storage.getPendingSyncCollections().catch(() => []);
    for (const col of pendingCols) {
      await storage.recordQueueFailure(col, info).catch(() => {});
    }

    if (info.targetState === 'offline') {
      this.setState('offline', info.userMessage, info.category);
      return info;
    }

    if (info.targetState === 'reconnect_required') {
      this.setState('reconnect_required', info.userMessage, info.category);
      if (manual) {
        showToast({ title: 'Reauthorization Required', message: info.userMessage, type: 'warning', duration: 6000 });
      }
      return info;
    }

    if (info.targetState === 'permission_required') {
      this.setState('permission_required', info.userMessage, info.category);
      if (manual) {
        showToast({ title: 'Permission Required', message: info.userMessage, type: 'error', duration: 6000 });
      }
      return info;
    }

    this.setState('error', info.userMessage, info.category);
    if (manual) {
      showToast({ title: 'Synchronization Incomplete', message: info.userMessage, type: 'error', duration: 6000 });
    }

    if (info.retryable && this.retryCount < MAX_RETRY_ATTEMPTS && navigator.onLine && googleAuth.isSignedIn()) {
      this.retryCount += 1;
      const delayMs = computeBackoffDelayMs(this.retryCount, info.retryAfterMs);
      this.clearRetryTimer();
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.syncNow({ isRetry: true }).catch(() => {});
      }, delayMs);
    }
    return info;
  }

  async openSyncStatusModal() {
    const [pendingEntries, manifest, driveFolderManifest, backupInfo, diagnosticsMeta] = await Promise.all([
      storage.getPendingSyncEntries(),
      sheetsService.getManifest(),
      idb.get('sync_meta', 'drive_backup_manifest').catch(() => null),
      backupManager.getDriveBackupMeta(),
      idb.get('sync_meta', SYNC_DIAGNOSTICS_META_ID).catch(() => null),
    ]);

    const pending = pendingEntries.map((e) => e.collection);
    const failedCount = pendingEntries.filter((e) => e.status === 'failed').length;
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    const driveMeta = backupInfo.driveMeta;
    const restoreMeta = backupInfo.restoreMeta;
    const latestBackup = backupInfo.latestLocalBackup;

    const statusBadgeClass =
      this.state === 'synced'
        ? 'badge badge-success'
        : this.state === 'syncing' || this.state === 'pending' || this.state === 'partial' || this.state === 'offline'
        ? 'badge badge-warning'
        : this.state === 'disconnected'
        ? 'badge'
        : 'badge badge-danger';

    const row = (label, value, valueClass = '') =>
      el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:12px;font-size:var(--text-xs);' }, [
        el('span', { style: 'color:var(--text-muted);flex-shrink:0;', textContent: label }),
        el('span', { className: valueClass, style: 'text-align:right;word-break:break-word;', textContent: value }),
      ]);

    const driveStatusText = driveMeta?.status === 'error'
      ? `Error: ${driveMeta.errorMessage}`
      : driveMeta?.uploadedAt
      ? `Backed up ${formatRelativeTime(driveMeta.uploadedAt)} (${driveMeta.fileName || 'verified'})`
      : latestBackup?.createdAt
      ? `Local only (${formatRelativeTime(latestBackup.createdAt)})`
      : 'No backups recorded';

    const authStatusText = !googleAuth.hasConnectedAccount()
      ? 'Not connected'
      : googleAuth.permissionRequired
      ? `Drive access missing (${googleAuth.user?.email})`
      : googleAuth.reconnectRequired
      ? `Reauthorization needed (${googleAuth.user?.email})`
      : googleAuth.isSignedIn()
      ? `Connected (${googleAuth.user?.email})`
      : `Disconnected (${googleAuth.user?.email})`;

    const diagEntries = Array.isArray(diagnosticsMeta?.entries) ? diagnosticsMeta.entries.slice(0, 5) : [];

    const content = el('div', { style: 'display:flex;flex-direction:column;gap:14px;' }, [
      el('div', { className: 'card', style: 'padding:14px;background:var(--bg-surface-alt);display:grid;gap:9px;' }, [
        el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
          el('span', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Overall Sync State' }),
          el('span', { className: statusBadgeClass, textContent: document.getElementById('sync-status-label')?.textContent || this.state }),
        ]),
        row('Network', isOnline ? 'Online' : 'Offline (Local queue active)'),
        row('Google Account', authStatusText),
        row('Google Sheets', manifest.spreadsheetId ? 'Personal PA Database (Connected)' : 'Not yet provisioned'),
        row('Last Sheets Sync', this.lastSyncedAt ? `${formatRelativeTime(this.lastSyncedAt)} (${new Date(this.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : 'Never'),
        row('Google Drive Folder', driveFolderManifest?.backupsFolderId ? 'Personal-PA-Backups (Ready)' : 'Auto-provisioned on first backup'),
        row('Last Drive Backup', driveStatusText),
        restoreMeta?.restoredAt ? row('Last Restore', formatRelativeTime(restoreMeta.restoredAt)) : null,
        row('Pending Collections', pending.length ? `${pending.length}: ${pending.join(', ')}` : 'None (0)'),
        failedCount > 0 ? row('Failed Queue Entries', String(failedCount)) : null,
      ].filter(Boolean)),
      this.lastError
        ? el('div', {
            className: `system-banner ${this.state === 'reconnect_required' || this.state === 'offline' ? 'banner-warning' : 'banner-danger'}`,
            style: 'margin:0;',
          }, [el('span', { textContent: this.lastError })])
        : null,
      diagEntries.length > 0
        ? el('details', { style: 'font-size:var(--text-xs);color:var(--text-muted);' }, [
            el('summary', { style: 'cursor:pointer;font-weight:500;', textContent: `Developer Diagnostics (${diagEntries.length} recent)` }),
            el('div', { style: 'margin-top:8px;display:grid;gap:6px;max-height:140px;overflow:auto;background:var(--bg-surface-alt);padding:10px;border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:11px;' },
              diagEntries.map((d) =>
                el('div', { textContent: `[${d.timestamp.slice(11, 19)}] ${d.category} (${d.status || d.code || 'err'}): ${d.message}` })
              )
            ),
          ])
        : null,
    ].filter(Boolean));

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
    } else if (googleAuth.permissionRequired || googleAuth.reconnectRequired || !googleAuth.isSignedIn()) {
      const actionLabel = googleAuth.permissionRequired
        ? 'Grant Drive Access'
        : googleAuth.reconnectRequired
        ? 'Reconnect Google'
        : 'Sign in with Google';
      buttons.push(
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: actionLabel,
          onClick: async () => {
            closeDialog();
            try {
              await googleAuth.reconnect({ forceConsent: googleAuth.permissionRequired });
              await this.initialCloudSync();
            } catch (err) {
              showToast({ title: 'Sign-in failed', message: err.message, type: 'error', duration: 6000 });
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
          className: 'btn btn-secondary',
          type: 'button',
          textContent: 'Backup Now',
          disabled: !isOnline,
          onClick: async () => {
            const rec = await backupManager.createBackup({ reason: 'manual', uploadToDrive: true });
            if (rec.driveStatus === 'error') {
              showToast({ title: 'Drive Backup Failed', message: rec.driveUploadError, type: 'error', duration: 6000 });
            } else {
              showToast({ title: 'Drive Backup Complete', message: 'Backup snapshot verified on Google Drive.', type: 'success' });
            }
            closeDialog();
            this.openSyncStatusModal();
          },
        })
      );
      buttons.push(
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: this.state === 'error' ? 'Retry Sync' : 'Sync Now',
          disabled: !isOnline,
          onClick: () => {
            closeDialog();
            this.syncNow({ showSuccessToast: true, manual: true });
          },
        })
      );
    }

    openModal({
      title: 'Cloud Synchronization Status',
      content,
      footerButtons: buttons,
      variant: typeof window !== 'undefined' && window.innerWidth <= 767 ? 'sheet' : 'compact',
    });
  }
}

export const syncManager = new SyncManager();
