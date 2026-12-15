/**
 * Backup & Recovery Manager:
 * - Stores local snapshots in IndexedDB and uploads JSON backups to Google Drive "Personal-PA-Backups"
 * - Daily automatic backup (at most once per day, avoiding duplicates)
 * - Intentional backup restoration with full validation, pre-restore safety backup,
 *   deletion tombstones for excluded records, and cloud synchronization
 */
import { APP_CONFIG } from '../config.js';
import { COLLECTIONS, SYNCABLE_COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { idb } from '../database/indexeddb.js';
import { googleAuth } from '../auth/google-auth.js';
import { sheetsService } from '../services/sheets-service.js';
import * as driveApi from './drive-api.js';
import { driveFiles } from './drive-files.js';
import { classifySyncError } from './sync-errors.js';
import { downloadJsonFile, el, generateId } from '../utils/helpers.js';
import { nowIso, todayDateStr } from '../utils/dates.js';
import { validateImportPayload } from '../utils/validation.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

class BackupManager {
  async getDriveBackupMeta() {
    const [driveMeta, restoreMeta, localBackups] = await Promise.all([
      idb.get('sync_meta', 'last_drive_backup'),
      idb.get('sync_meta', 'last_restore'),
      this.listBackups(),
    ]);
    return {
      driveMeta: driveMeta || null,
      restoreMeta: restoreMeta || null,
      latestLocalBackup: localBackups[0] || null,
    };
  }

  async buildSnapshot(reason = 'manual') {
    const collections = await storage.exportAllCollections({ includeDeleted: false });
    const counts = {};
    for (const [k, v] of Object.entries(collections)) {
      counts[k] = v.length;
    }
    return {
      app: APP_CONFIG.APP_NAME,
      schemaVersion: APP_CONFIG.SCHEMA_VERSION,
      exportedAt: nowIso(),
      dateKey: todayDateStr(),
      reason,
      counts,
      collections,
    };
  }

  async createBackup({ reason = 'manual', uploadToDrive = true, overwriteSameDay = false } = {}) {
    const snapshot = await this.buildSnapshot(reason);
    const snapshotValidation = validateImportPayload(snapshot);
    if (!snapshotValidation.valid) {
      throw new Error(`Cannot create backup: snapshot integrity validation failed (${snapshotValidation.errors[0]}).`);
    }

    const today = snapshot.dateKey;
    const id = generateId('bkp');
    const record = {
      id,
      reason,
      dateKey: today,
      createdAt: snapshot.exportedAt,
      counts: snapshot.counts,
      driveFileId: null,
      driveFileName: null,
      driveStatus: uploadToDrive ? 'local_only' : 'local_only',
      driveUploadError: null,
      driveErrorCategory: null,
      snapshot,
    };

    if (uploadToDrive) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        record.driveStatus = 'offline';
      } else if (!googleAuth.isSignedIn()) {
        record.driveStatus = googleAuth.reconnectRequired ? 'reconnect_required' : 'auth_required';
      } else {
        try {
          const manifest = await driveFiles.ensureBackupsFolder();
          const existingRemote = await driveFiles.listRemoteBackups();

          if (reason === 'daily') {
            const dailyPrefix = `personal-pa-daily-${today}.json`;
            const sameDayFile = existingRemote.find((f) => f.name === dailyPrefix);
            if (sameDayFile && !overwriteSameDay) {
              record.driveFileId = sameDayFile.id;
              record.driveFileName = sameDayFile.name;
              record.driveStatus = 'verified_existing';
            } else if (sameDayFile && overwriteSameDay) {
              const updated = await driveApi.updateJsonFile(sameDayFile.id, snapshot);
              record.driveFileId = updated.id;
              record.driveFileName = sameDayFile.name;
              record.driveStatus = 'uploaded';
            } else {
              const created = await driveApi.createJsonFile({
                name: dailyPrefix,
                parentId: manifest.backupsFolderId,
                content: snapshot,
              });
              record.driveFileId = created.id;
              record.driveFileName = created.name;
              record.driveStatus = 'uploaded';
            }
          } else {
            const stamp = snapshot.exportedAt.replace(/[:.]/g, '-');
            const fileName = `personal-pa-backup-${stamp}.json`;
            const created = await driveApi.createJsonFile({
              name: fileName,
              parentId: manifest.backupsFolderId,
              content: snapshot,
            });
            record.driveFileId = created.id;
            record.driveFileName = created.name;
            record.driveStatus = 'uploaded';
          }

          if (record.driveFileId) {
            await idb.put('sync_meta', {
              id: 'last_drive_backup',
              uploadedAt: nowIso(),
              status: 'ok',
              fileId: record.driveFileId,
              fileName: record.driveFileName,
              errorMessage: null,
              errorCategory: null,
            });
          }
        } catch (err) {
          const errInfo = classifySyncError(err);
          record.driveStatus = 'error';
          record.driveUploadError = errInfo.userMessage;
          record.driveErrorCategory = errInfo.category;
          const prevMeta = (await idb.get('sync_meta', 'last_drive_backup')) || {};
          await idb.put('sync_meta', {
            ...prevMeta,
            id: 'last_drive_backup',
            status: 'error',
            lastAttemptAt: nowIso(),
            errorMessage: errInfo.userMessage,
            errorCategory: errInfo.category,
          }).catch(() => {});
          console.warn('Drive backup upload failed, saved locally:', errInfo.userMessage);
        }
      }
    }

    await idb.put('backups', record);

    const all = await this.listBackups();
    if (all.length > 20) {
      for (const old of all.slice(20)) {
        await idb.delete('backups', old.id);
      }
    }
    return record;
  }

  async maybeRunDailyBackup() {
    if (!navigator.onLine || !googleAuth.isSignedIn()) return null;
    const prefs = await storage.getPreferences();
    if (prefs.dailyBackupEnabled === false) return null;

    const today = todayDateStr();
    const lastDailyMeta = await idb.get('sync_meta', 'last_daily_backup');
    if (lastDailyMeta?.dateKey === today) return null;

    const allCols = await storage.exportAllCollections({ includeDeleted: false });
    const total = Object.entries(allCols)
      .filter(([k]) => !['settings', 'activity_log', 'sync_metadata'].includes(k))
      .reduce((sum, [, rows]) => sum + rows.length, 0);
    if (total === 0) return null;

    const rec = await this.createBackup({ reason: 'daily', uploadToDrive: true, overwriteSameDay: false });
    if (rec.driveFileId && rec.driveStatus !== 'error') {
      await idb.put('sync_meta', { id: 'last_daily_backup', dateKey: today, updatedAt: nowIso() });
    }
    return rec;
  }

  async listBackups() {
    const rows = await idb.getAll('backups');
    return rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async exportJsonToDownload() {
    const snapshot = await this.buildSnapshot('export');
    const datePart = snapshot.exportedAt.slice(0, 10);
    downloadJsonFile(`personal-pa-backup-${datePart}.json`, snapshot);
    showToast({ title: 'Exported JSON', message: 'Full Personal PA backup downloaded.', type: 'success' });
  }

  /**
   * Intentional recovery:
   * - Saves safety backup of current state
   * - Bumps restored records' updatedAt to recovery timestamp
   * - Creates deletion tombstones for local & cloud records absent from the restored snapshot
   * - Forces immediate cloud sync when online so excluded records do not resurrect
   */
  async applyValidatedRestore(validatedCollections) {
    await this.createBackup({ reason: 'pre-restore-safety', uploadToDrive: false });

    const restoreTs = nowIso();

    // Also inspect cloud records if online & signed in so excluded cloud-only records get tombstoned
    let remoteTabs = null;
    if (navigator.onLine && googleAuth.isSignedIn()) {
      try {
        const manifest = await sheetsService.getManifest();
        if (manifest.spreadsheetId) {
          remoteTabs = await sheetsService.batchReadAllTabs(manifest.spreadsheetId);
        }
      } catch {
        // Offline / unreachable; local tombstones + restoreTs still protect recovery
      }
    }

    for (const col of SYNCABLE_COLLECTIONS) {
      if (col === COLLECTIONS.SYNC_METADATA) continue;

      const restoredRaw = Array.isArray(validatedCollections[col]) ? validatedCollections[col] : [];
      const restoredIds = new Set(restoredRaw.map((r) => r.id));

      const normalizedRestored = restoredRaw.map((r) => ({
        ...r,
        ...(col === COLLECTIONS.SETTINGS ? { isDefaultPlaceholder: false } : {}),
        updatedAt: restoreTs,
        deleted: false,
        deletedAt: null,
      }));

      // Gather all currently known local + remote records for this collection
      const localAll = await storage.getAll(col, { includeDeleted: true });
      const remoteAll = remoteTabs?.[col]?.records || [];
      const knownExcludedMap = new Map();

      for (const existing of [...localAll, ...remoteAll]) {
        if (!existing?.id || restoredIds.has(existing.id)) continue;
        if (!knownExcludedMap.has(existing.id)) {
          knownExcludedMap.set(existing.id, {
            ...existing,
            deleted: true,
            deletedAt: restoreTs,
            updatedAt: restoreTs,
          });
        }
      }

      const finalRows = [...normalizedRestored, ...knownExcludedMap.values()];
      await storage.replaceCollectionFromCloud(col, finalRows, { clearSyncQueue: false });
      await storage.markDirty(col, { operation: 'restore' });
    }

    await idb.put('sync_meta', { id: 'last_restore', restoredAt: restoreTs });

    if (navigator.onLine && googleAuth.isSignedIn()) {
      const { syncManager } = await import('./sync-manager.js');
      await syncManager.syncNow({ forcePushRestore: true });
    }
  }

  async restoreBackupById(backupId, { confirm = false } = {}) {
    const bkp = await idb.get('backups', backupId);
    if (!bkp?.snapshot) {
      throw new Error('Backup data is missing or corrupted.');
    }
    const validation = validateImportPayload(bkp.snapshot);
    if (!validation.valid) {
      throw new Error(`Backup validation failed: ${validation.errors.slice(0, 2).join(' ')}`);
    }

    if (confirm) {
      const ok = await confirmDialog({
        title: 'Confirm Backup Restoration',
        message: 'Restoring this backup will replace current records and mark newer excluded items as deleted in Google Sheets (a safety snapshot will be created first). Continue?',
        confirmLabel: 'Restore Backup',
        danger: true,
      });
      if (!ok) return false;
    }

    await this.applyValidatedRestore(validation.collections);
    showToast({ title: 'Backup restored', message: 'Workspace restored from validated snapshot.', type: 'success' });
    return true;
  }

  async restoreFromDriveFileId(fileId) {
    const raw = await driveApi.downloadJsonFile(fileId);
    const validation = validateImportPayload(raw);
    if (!validation.valid) {
      throw new Error(`Cloud backup validation failed: ${validation.errors.slice(0, 2).join(' ')}`);
    }
    const ok = await confirmDialog({
      title: 'Confirm Cloud Backup Restore',
      message: 'Restoring this cloud backup will replace current workspace records and mark excluded items as deleted in Google Sheets (a local safety snapshot will be created first). Continue?',
      confirmLabel: 'Restore Backup',
      danger: true,
    });
    if (!ok) return false;

    await this.applyValidatedRestore(validation.collections);
    showToast({ title: 'Cloud backup restored', message: 'Data restored and synchronized with Google Sheets.', type: 'success' });
    return true;
  }

  async handleImportFile(file, onComplete) {
    const text = await file.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('Selected file does not contain valid JSON.');
    }

    const validation = validateImportPayload(parsed);
    if (!validation.valid) {
      throw new Error(validation.errors.slice(0, 3).join(' '));
    }

    let duplicateCount = 0;
    const summaryRows = [];
    for (const [col, rows] of Object.entries(validation.collections)) {
      const existing = await storage.getAll(col, { includeDeleted: true });
      const existingIds = new Set(existing.map((r) => r.id));
      const dupes = rows.filter((r) => existingIds.has(r.id)).length;
      duplicateCount += dupes;
      summaryRows.push(`${col}: ${rows.length} records (${dupes} matching existing IDs)`);
    }

    const modeSelect = el('select', { className: 'form-select', id: 'import-mode-select' }, [
      el('option', { value: 'merge', textContent: 'Merge with existing data (Recommended)' }),
      el('option', { value: 'replace', textContent: 'Replace all existing collections (Full Restore)' }),
    ]);

    const content = el('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, [
      el('p', {
        style: 'font-size:var(--text-sm);color:var(--text-secondary);',
        textContent: `Validated import file (${duplicateCount} overlapping IDs detected). Review before importing:`,
      }),
      el(
        'ul',
        {
          style:
            'font-size:var(--text-xs);color:var(--text-secondary);background:var(--bg-surface-alt);padding:12px 16px;border-radius:var(--radius-md);display:grid;gap:4px;',
        },
        summaryRows.map((s) => el('li', { textContent: `• ${s}` }))
      ),
      el('div', { className: 'form-group' }, [
        el('label', { className: 'form-label', for: 'import-mode-select', textContent: 'Import Strategy' }),
        modeSelect,
      ]),
    ]);

    openModal({
      title: 'Preview & Confirm JSON Import',
      content,
      footerButtons: [
        el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Cancel', onClick: closeDialog }),
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          textContent: 'Confirm Import',
          onClick: async () => {
            const mode = modeSelect.value;
            closeDialog();
            if (mode === 'replace') {
              await this.applyValidatedRestore(validation.collections);
            } else {
              await this.createBackup({ reason: 'pre-import-safety', uploadToDrive: true });
              await storage.importCollections(validation.collections, { mode: 'merge' });
            }
            showToast({ title: 'Import complete', message: `Imported using ${mode} mode.`, type: 'success' });
            if (onComplete) onComplete();
          },
        }),
      ],
    });
  }
}

export const backupManager = new BackupManager();
