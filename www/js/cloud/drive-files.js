/**
 * Google Drive Folder Provisioning for Personal-PA-Backups.
 * Ensures the "Personal-PA-Backups" folder is created at most once using drive.file scope.
 */
import { APP_CONFIG } from '../config.js';
import { idb } from '../database/indexeddb.js';
import * as driveApi from './drive-api.js';
import { nowIso } from '../utils/dates.js';

const MANIFEST_ID = 'drive_backup_manifest';

class DriveFilesManager {
  async getManifest() {
    const manifest = await idb.get('sync_meta', MANIFEST_ID);
    return (
      manifest || {
        id: MANIFEST_ID,
        backupsFolderId: null,
        folderName: APP_CONFIG.DRIVE_BACKUPS_FOLDER_NAME,
      }
    );
  }

  async saveManifest(manifest) {
    await idb.put('sync_meta', {
      ...manifest,
      id: MANIFEST_ID,
      updatedAt: nowIso(),
    });
  }

  async ensureBackupsFolder() {
    const manifest = await this.getManifest();

    if (manifest.backupsFolderId) {
      try {
        const meta = await driveApi.getFileMetadata(manifest.backupsFolderId);
        if (meta.trashed) manifest.backupsFolderId = null;
      } catch (err) {
        // Only invalidate cached folder ID when Drive explicitly confirms the resource is gone (404).
        // Preserve folder ID across 401/403/429/5xx/network failures to avoid creating duplicate folders.
        if (err?.status === 404) {
          manifest.backupsFolderId = null;
        } else {
          throw err;
        }
      }
    }

    if (!manifest.backupsFolderId) {
      const folderName = driveApi.escapeDriveQueryValue(APP_CONFIG.DRIVE_BACKUPS_FOLDER_NAME);
      const existing = await driveApi.listFiles({
        query: `name = '${folderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        orderBy: 'createdTime asc',
      });
      if (existing.length > 0) {
        manifest.backupsFolderId = existing[0].id;
      } else {
        const created = await driveApi.createFolder(APP_CONFIG.DRIVE_BACKUPS_FOLDER_NAME);
        manifest.backupsFolderId = created.id;
      }
      manifest.folderName = APP_CONFIG.DRIVE_BACKUPS_FOLDER_NAME;
      await this.saveManifest(manifest);
    }

    return manifest;
  }

  async listRemoteBackups() {
    const manifest = await this.ensureBackupsFolder();
    const safeFolderId = driveApi.escapeDriveQueryValue(manifest.backupsFolderId);
    return driveApi.listFiles({
      query: `'${safeFolderId}' in parents and mimeType = 'application/json' and trashed = false`,
      fields: 'files(id,name,modifiedTime,size)',
      orderBy: 'modifiedTime desc',
    });
  }
}

export const driveFiles = new DriveFilesManager();
