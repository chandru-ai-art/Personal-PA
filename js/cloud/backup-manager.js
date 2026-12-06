/**
 * Backup & Recovery Manager:
 * - Stores local snapshots in IndexedDB and uploads JSON backups to Google Drive "Personal-PA-Backups"
 * - Daily automatic backup (at most once per day, avoiding duplicates)
 * - Manual backup, restore with confirmation, JSON export, and validated untrusted JSON import
 */
import { APP_CONFIG } from '../config.js';
import { storage } from '../database/storage-service.js';
import { idb } from '../database/indexeddb.js';
import { googleAuth } from '../auth/google-auth.js';
import * as driveApi from './drive-api.js';
import { driveFiles } from './drive-files.js';
import { downloadJsonFile, el, generateId } from '../utils/helpers.js';
import { nowIso, todayDateStr } from '../utils/dates.js';
import { validateImportPayload } from '../utils/validation.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

class BackupManager {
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
      snapshot,
    };

    if (uploadToDrive && navigator.onLine && googleAuth.isSignedIn()) {
      try {
        const manifest = await driveFiles.ensureBackupsFolder();
        const existingRemote = await driveFiles.listRemoteBackups();

        if (reason === 'daily') {
          const dailyPrefix = `personal-pa-daily-${today}.json`;
          const sameDayFile = existingRemote.find((f) => f.name === dailyPrefix);
          if (sameDayFile && !overwriteSameDay) {
            record.driveFileId = sameDayFile.id;
            record.driveFileName = sameDayFile.name;
          } else if (sameDayFile && overwriteSameDay) {
            const updated = await driveApi.updateJsonFile(sameDayFile.id, snapshot);
            record.driveFileId = updated.id;
            record.driveFileName = sameDayFile.name;
          } else {
            const created = await driveApi.createJsonFile({
              name: dailyPrefix,
              parentId: manifest.backupsFolderId,
              content: snapshot,
            });
            record.driveFileId = created.id;
            record.driveFileName = created.name;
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
        }
      } catch (err) {
        console.warn('Drive backup upload failed, kept locally:', err);
      }
    }

    await idb.put('backups', record);

    // Keep latest 20 local snapshots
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

    // Only back up automatically if there is at least some user data
    const allCols = await storage.exportAllCollections({ includeDeleted: false });
    const total = Object.entries(allCols)
      .filter(([k]) => !['settings', 'activity_log', 'sync_metadata'].includes(k))
      .reduce((sum, [, rows]) => sum + rows.length, 0);
    if (total === 0) return null;

    const rec = await this.createBackup({ reason: 'daily', uploadToDrive: true, overwriteSameDay: false });
    if (rec.driveFileId) {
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

  async restoreBackupById(backupId) {
    const bkp = await idb.get('backups', backupId);
    if (!bkp?.snapshot?.collections) {
      throw new Error('Backup data is missing or corrupted.');
    }
    const validation = validateImportPayload(bkp.snapshot);
    if (!validation.valid) {
      throw new Error(`Backup validation failed: ${validation.errors.slice(0, 2).join(' ')}`);
    }
    await this.createBackup({ reason: 'pre-restore-safety', uploadToDrive: false });
    await storage.importCollections(validation.collections, { mode: 'replace' });
    showToast({ title: 'Backup restored', message: 'Workspace restored from validated snapshot.', type: 'success' });
  }

  async restoreFromDriveFileId(fileId) {
    const raw = await driveApi.downloadJsonFile(fileId);
    const validation = validateImportPayload(raw);
    if (!validation.valid) {
      throw new Error(`Cloud backup validation failed: ${validation.errors.slice(0, 2).join(' ')}`);
    }
    const ok = await confirmDialog({
      title: 'Confirm Cloud Backup Restore',
      message: 'Restoring this cloud backup will replace current workspace records (a local safety snapshot will be created first). Continue?',
      confirmLabel: 'Restore Backup',
      danger: true,
    });
    if (!ok) return false;

    await this.createBackup({ reason: 'pre-restore-safety', uploadToDrive: false });
    await storage.importCollections(validation.collections, { mode: 'replace' });
    showToast({ title: 'Cloud backup restored', message: 'Data restored and queued for Sheets sync.', type: 'success' });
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
      el('option', { value: 'replace', textContent: 'Replace all existing collections' }),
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
            await this.createBackup({ reason: 'pre-import-safety', uploadToDrive: true });
            await storage.importCollections(validation.collections, { mode });
            showToast({ title: 'Import complete', message: `Imported using ${mode} mode.`, type: 'success' });
            if (onComplete) onComplete();
          },
        }),
      ],
    });
  }
}

export const backupManager = new BackupManager();
