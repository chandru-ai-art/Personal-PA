/**
 * Module 12: Comprehensive Settings (Google Account, Sheets Sync, Drive Backups, Migration, PWA, Appearance).
 */
import { APP_CONFIG, getEffectiveGoogleClientId, isGoogleClientConfigured } from '../config.js';
import { ACCENT_COLORS, REMINDER_OPTIONS, SYNCABLE_COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { detectMigrationCandidates, executeMigration, getMigrationStatus } from '../database/migration.js';
import { googleAuth } from '../auth/google-auth.js';
import { sheetsService } from '../services/sheets-service.js';
import { driveFiles } from '../cloud/drive-files.js';
import { syncManager } from '../cloud/sync-manager.js';
import { backupManager } from '../cloud/backup-manager.js';
import { isNativePlatform } from '../platform/native-bridge.js';
import { notificationService } from './notifications.js';
import { themeManager } from '../ui/theme.js';
import { el } from '../utils/helpers.js';
import { formatRelativeTime } from '../utils/dates.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect } from '../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';

const state = {
  tab: 'account', // account | appearance | data | notifications | general
};

async function openMigrationPreviewModal(candidates, onDone) {
  const summary = [];
  if (candidates.habitCompletionsCount > 0) {
    summary.push(`Habit completions to normalize into Habit_Logs: ${candidates.habitCompletionsCount}`);
  }
  for (const [col, info] of Object.entries(candidates.legacyLocalStorage)) {
    summary.push(`Legacy LocalStorage "${info.key}" -> ${col}: ${info.records.length} records`);
  }

  const content = el('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, [
    el('p', {
      style: 'font-size:var(--text-sm);color:var(--text-secondary);',
      textContent: 'A safety backup will be saved before migrating. Original records are preserved until verified.',
    }),
    summary.length > 0
      ? el(
          'ul',
          { style: 'font-size:var(--text-xs);background:var(--bg-surface-alt);padding:12px 16px;border-radius:var(--radius-md);display:grid;gap:4px;' },
          summary.map((s) => el('li', { textContent: `• ${s}` }))
        )
      : el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'No un-migrated records detected. Database is up to date.' }),
  ]);

  openModal({
    title: 'Data Migration Preview',
    content,
    footerButtons: [
      el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Close', onClick: closeDialog }),
      summary.length > 0
        ? el('button', {
            className: 'btn btn-primary',
            type: 'button',
            textContent: 'Backup & Migrate Safely',
            onClick: async () => {
              const res = await executeMigration({ includeLocalStorage: true });
              closeDialog();
              showToast({
                title: 'Migration verified',
                message: `Migrated ${res.migratedHabitLogs} habit logs and ${res.migratedLegacy} legacy records.`,
                type: 'success',
              });
              if (onDone) onDone();
            },
          })
        : null,
    ].filter(Boolean),
  });
}

async function openDriveBackupsModal(onRestored) {
  try {
    const remote = await driveFiles.listRemoteBackups();
    const sorted = remote.sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));

    const body = sorted.length === 0
      ? el('p', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'No backup files found in Personal-PA-Backups yet.' })
      : el('div', { className: 'compact-list' },
          sorted.map((f) =>
            el('div', { className: 'compact-row' }, [
              el('div', {}, [
                el('div', { style: 'font-size:var(--text-xs);font-weight:600;', textContent: f.name }),
                el('div', { style: 'font-size:11px;color:var(--text-muted);', textContent: `Modified ${new Date(f.modifiedTime).toLocaleString()}` }),
              ]),
              el('button', {
                className: 'btn btn-secondary btn-xs',
                type: 'button',
                textContent: 'Validate & Restore',
                onClick: async () => {
                  closeDialog();
                  try {
                    const restored = await backupManager.restoreFromDriveFileId(f.id);
                    if (restored && onRestored) onRestored();
                  } catch (err) {
                    showToast({ title: 'Restore failed', message: err.message, type: 'error' });
                  }
                },
              }),
            ])
          )
        );

    openModal({
      title: `Google Drive Backups (${APP_CONFIG.DRIVE_BACKUPS_FOLDER_NAME})`,
      content: body,
      footerButtons: [el('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Close', onClick: closeDialog })],
    });
  } catch (err) {
    showToast({ title: 'Unable to list Drive backups', message: err.message, type: 'error' });
  }
}

export async function renderSettingsModule(container, params = {}) {
  if (params.tab && ['account', 'appearance', 'data', 'notifications', 'general'].includes(params.tab)) {
    state.tab = params.tab;
  }

  const [prefs, sheetsManifest, driveManifest, backups, backupMetaInfo, migrationStatus, migrationCandidates] = await Promise.all([
    storage.getPreferences(),
    sheetsService.getManifest(),
    driveFiles.getManifest(),
    backupManager.listBackups(),
    backupManager.getDriveBackupMeta(),
    getMigrationStatus(),
    detectMigrationCandidates(),
  ]);

  const rerender = () => renderSettingsModule(container);

  const navItems = [
    { id: 'account', label: 'Google Account', icon: 'user' },
    { id: 'appearance', label: 'Appearance', icon: 'sun' },
    { id: 'data', label: 'Sheets Sync & Backups', icon: 'cloud' },
    { id: 'notifications', label: 'Notifications', icon: 'bell' },
    { id: 'general', label: 'General & PWA', icon: 'settings' },
  ];

  const navCol = el('div', { className: 'settings-nav' },
    navItems.map((item) =>
      el('button', {
        type: 'button',
        className: `settings-nav-btn ${state.tab === item.id ? 'active' : ''}`,
        onClick: () => {
          state.tab = item.id;
          rerender();
        },
      }, [createIcon(item.icon, 16), item.label])
    )
  );

  let panel;

  if (state.tab === 'account') {
    const clientIdInput = el('input', {
      className: 'form-control',
      type: 'text',
      value: isGoogleClientConfigured() ? getEffectiveGoogleClientId() : '',
      placeholder: '1234567890-abc.apps.googleusercontent.com',
    });

    panel = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('shield', 16), 'Google Account & OAuth 2.0'])]),
      el('div', { className: 'card-body' }, [
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: googleAuth.user?.email ? `${googleAuth.user.name} (${googleAuth.user.email})` : 'Not Connected to Google' }),
            el('div', {
              style: 'font-size:var(--text-xs);color:var(--text-muted);margin-top:3px;',
              textContent: googleAuth.isSignedIn()
                ? 'Authorized with drive.file scope for Google Sheets ("Personal PA Database") & Google Drive ("Personal-PA-Backups").'
                : googleAuth.permissionRequired
                ? 'Google Drive permission (drive.file) was missing or declined. Reauthorize and grant Drive file access to synchronize.'
                : googleAuth.reconnectRequired
                ? 'Access token expired or session restarted. Reauthorize to resume Google Sheets synchronization.'
                : 'Sign in with Google to sync your Personal PA Database spreadsheet and Drive backups.',
            }),
          ]),
          el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
            !googleAuth.isSignedIn()
              ? el('button', {
                  className: 'btn btn-primary btn-sm',
                  type: 'button',
                  textContent: googleAuth.permissionRequired
                    ? 'Grant Drive Access'
                    : googleAuth.reconnectRequired
                    ? 'Reauthorize Google'
                    : 'Sign in with Google',
                  onClick: async () => {
                    try {
                      await googleAuth.reconnect({ forceConsent: googleAuth.permissionRequired || !googleAuth.hasConnectedAccount() });
                      await syncManager.initialCloudSync();
                      rerender();
                    } catch (err) {
                      showToast({ title: 'Google Sign-In', message: err.message, type: 'error', duration: 6000 });
                    }
                  },
                })
              : null,
            googleAuth.hasConnectedAccount()
              ? el('button', {
                  className: 'btn btn-danger-soft btn-sm',
                  type: 'button',
                  textContent: 'Sign Out',
                  onClick: async () => {
                    await googleAuth.signOut();
                    rerender();
                  },
                })
              : null,
          ]),
        ]),
        el('div', { className: 'settings-row', style: 'flex-direction:column;align-items:stretch;' }, [
          el('div', {}, [
            el('strong', { textContent: 'Google OAuth 2.0 Web Client ID' }),
            el('div', {
              style: 'font-size:var(--text-xs);color:var(--text-muted);margin-top:2px;',
              textContent: 'Public OAuth Client ID from Google Cloud Console (never paste client secrets or passwords).',
            }),
          ]),
          el('div', { style: 'display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;' }, [
            el('div', { style: 'flex:1;min-width:0;' }, [clientIdInput]),
            el('button', {
              className: 'btn btn-secondary btn-sm',
              type: 'button',
              textContent: 'Save Client ID',
              onClick: () => {
                const val = clientIdInput.value.trim();
                if (val && !val.endsWith('.apps.googleusercontent.com')) {
                  showToast({ title: 'Invalid Client ID', message: 'Must end with .apps.googleusercontent.com', type: 'error' });
                  return;
                }
                if (val) localStorage.setItem('ppa_google_client_id', val);
                else localStorage.removeItem('ppa_google_client_id');
                showToast({ title: 'Client ID updated', message: val ? 'Saved locally for OAuth sign-in.' : 'Cleared override.', type: 'success' });
                rerender();
              },
            }),
          ]),
          !isGoogleClientConfigured()
            ? el('div', { className: 'system-banner banner-warning', style: 'margin-top:10px;' }, [
                el('span', { textContent: 'Setup required for Google Sheets sync: Configure your OAuth Client ID above or in js/config.js (see README.md).' }),
              ])
            : null,
          isNativePlatform()
            ? el('div', { className: 'system-banner banner-info', style: 'margin-top:10px;' }, [
                el('span', { textContent: 'Android WebView note: Google blocks OAuth popups inside embedded WebViews. Your local data and pending sync queue remain safe; use Export/Import JSON or open Personal PA in Chrome/PWA for Google OAuth sign-in.' }),
              ])
            : null,
        ]),
      ]),
    ]);
  } else if (state.tab === 'appearance') {
    const themeSelect = buildSelect('set-theme', [
      { value: 'light', label: 'Light Mode' },
      { value: 'dark', label: 'Dark Mode' },
      { value: 'system', label: 'System Preference' },
    ], themeManager.preference);
    themeSelect.classList.add('settings-select');
    themeSelect.addEventListener('change', async (e) => {
      themeManager.applyTheme(e.target.value);
      await storage.updatePreferences({ theme: e.target.value });
      rerender();
    });

    const sidebarToggle = el('input', {
      type: 'checkbox',
      checked: localStorage.getItem('ppa_sidebar_collapsed') === 'true',
      onChange: (e) => {
        const collapsed = e.target.checked;
        localStorage.setItem('ppa_sidebar_collapsed', String(collapsed));
        document.getElementById('app-shell')?.classList.toggle('sidebar-collapsed', collapsed);
      },
    });

    panel = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('sun', 16), 'Appearance & Themes'])]),
      el('div', { className: 'card-body' }, [
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Color Theme' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Switch between light, dark, or match your OS setting.' }),
          ]),
          themeSelect,
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Accent Color' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Customize primary highlights and focus rings.' }),
          ]),
          el('div', { className: 'accent-swatch-row' },
            ACCENT_COLORS.map((c) =>
              el('button', {
                type: 'button',
                className: `accent-swatch ${themeManager.accent === c.id ? 'active' : ''}`,
                style: `background:${c.hex};`,
                title: c.label,
                'aria-label': `Accent ${c.label}`,
                'aria-pressed': String(themeManager.accent === c.id),
                onClick: async () => {
                  themeManager.applyAccent(c.id);
                  await storage.updatePreferences({ accentColor: c.id });
                  rerender();
                },
              })
            )
          ),
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Compact Sidebar' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Keep navigation collapsed to icons by default.' }),
          ]),
          el('label', { className: 'switch' }, [sidebarToggle, el('span', { className: 'switch-slider' })]),
        ]),
      ]),
    ]);
  } else if (state.tab === 'data') {
    const fileInput = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    fileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        await backupManager.handleImportFile(file, rerender);
      } catch (err) {
        showToast({ title: 'Invalid JSON Import', message: err.message, type: 'error', duration: 5000 });
      } finally {
        fileInput.value = '';
      }
    });

    const dailyBackupToggle = el('input', {
      type: 'checkbox',
      checked: prefs.dailyBackupEnabled !== false,
      onChange: async (e) => {
        await storage.updatePreferences({ dailyBackupEnabled: e.target.checked });
        showToast({ title: e.target.checked ? 'Daily Drive backup enabled' : 'Daily Drive backup disabled', type: 'info' });
        rerender();
      },
    });

    const syncIntervalSelect = buildSelect(
      'set-sync-int',
      [
        { value: '1', label: 'Every 1 min' },
        { value: '2', label: 'Every 2 mins' },
        { value: '5', label: 'Every 5 mins' },
        { value: '10', label: 'Every 10 mins' },
      ],
      String(prefs.syncIntervalMinutes ?? 2)
    );
    syncIntervalSelect.classList.add('settings-select');
    syncIntervalSelect.addEventListener('change', async (e) => {
      await storage.updatePreferences({ syncIntervalMinutes: Number(e.target.value) });
      await syncManager.setupPeriodicSync();
      showToast({ title: 'Sync interval updated', type: 'success' });
    });

    const pendingMigCount = migrationCandidates.habitCompletionsCount + migrationCandidates.totalLegacyRecords;

    panel = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('database', 16), 'Google Sheets Database & Drive Backups'])]),
      el('div', { className: 'card-body' }, [
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: `Primary Cloud Database: ${APP_CONFIG.SHEETS_SPREADSHEET_NAME}` }),
            el('div', {
              style: 'font-size:var(--text-xs);color:var(--text-muted);margin-top:2px;',
              textContent: sheetsManifest.spreadsheetId
                ? `Spreadsheet ID: ${sheetsManifest.spreadsheetId} • Last synced: ${syncManager.lastSyncedAt ? formatRelativeTime(syncManager.lastSyncedAt) : 'Never'}`
                : `Spreadsheet with ${SYNCABLE_COLLECTIONS.length} structured tabs will be provisioned automatically on first Google sign-in.`,
            }),
          ]),
          el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
            sheetsManifest.spreadsheetUrl
              ? el('a', {
                  className: 'btn btn-secondary btn-sm',
                  href: sheetsManifest.spreadsheetUrl,
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  textContent: 'Open Sheet',
                })
              : null,
            el('button', {
              className: 'btn btn-secondary btn-sm',
              type: 'button',
              onClick: () => syncManager.refreshFromCloud(),
            }, [createIcon('refresh', 14), 'Pull from Sheets']),
            el('button', {
              className: 'btn btn-primary btn-sm',
              type: 'button',
              onClick: () => syncManager.syncNow({ showSuccessToast: true }),
            }, [createIcon('cloud', 14), 'Sync Now']),
          ]),
        ]),

        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Automatic Sync Interval' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Periodic sync while app is open & active (plus instant debounced sync on edits).' }),
          ]),
          syncIntervalSelect,
        ]),

        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: `Daily Google Drive Backup (${APP_CONFIG.DRIVE_BACKUPS_FOLDER_NAME})` }),
            el('div', {
              style: 'font-size:var(--text-xs);color:var(--text-muted);',
              textContent: driveManifest.backupsFolderId
                ? `Drive Folder ID: ${driveManifest.backupsFolderId} • ${backupMetaInfo?.driveMeta?.status === 'error' ? `Last Drive error: ${backupMetaInfo.driveMeta.errorMessage}` : backupMetaInfo?.driveMeta?.uploadedAt ? `Last Drive upload: ${formatRelativeTime(backupMetaInfo.driveMeta.uploadedAt)}` : 'Creates 1 JSON snapshot per day when signed in.'}`
                : 'Creates a daily JSON backup in Drive folder Personal-PA-Backups when signed in.',
            }),
          ]),
          el('label', { className: 'switch' }, [dailyBackupToggle, el('span', { className: 'switch-slider' })]),
        ]),

        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Data Migration & Verification' }),
            el('div', {
              style: 'font-size:var(--text-xs);color:var(--text-muted);',
              textContent: pendingMigCount > 0
                ? `${pendingMigCount} un-migrated records detected. Preview and migrate safely without data loss.`
                : migrationStatus?.completed
                ? `Verified migration completed (${migrationStatus.migratedHabitLogs || 0} habit logs, ${migrationStatus.migratedLegacy || 0} legacy items).`
                : 'Check for legacy LocalStorage or v1 records.',
            }),
          ]),
          el('button', {
            className: `btn btn-sm ${pendingMigCount > 0 ? 'btn-primary' : 'btn-secondary'}`,
            type: 'button',
            textContent: pendingMigCount > 0 ? `Migrate (${pendingMigCount})` : 'Check / Preview Migration',
            onClick: () => openMigrationPreviewModal(migrationCandidates, rerender),
          }),
        ]),

        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'JSON Export & Import' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Download a portable JSON archive or restore from a validated JSON file.' }),
          ]),
          el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
            el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => backupManager.exportJsonToDownload() }, [createIcon('download', 14), 'Export JSON']),
            el('button', { className: 'btn btn-secondary btn-sm', type: 'button', onClick: () => fileInput.click() }, [createIcon('upload', 14), 'Import JSON']),
            fileInput,
          ]),
        ]),

        el('div', { className: 'settings-row', style: 'flex-direction:column;align-items:stretch;' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;' }, [
            el('div', {}, [
              el('strong', { textContent: `Backup History (${backups.length})` }),
              el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: `Local IndexedDB snapshots & Google Drive (${APP_CONFIG.DRIVE_BACKUPS_FOLDER_NAME}).` }),
            ]),
            el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
              googleAuth.isSignedIn()
                ? el('button', {
                    className: 'btn btn-secondary btn-sm',
                    type: 'button',
                    textContent: 'Browse Drive Backups',
                    onClick: () => openDriveBackupsModal(rerender),
                  })
                : null,
              el('button', {
                className: 'btn btn-primary btn-sm',
                type: 'button',
                textContent: 'Create Backup Now',
                onClick: async () => {
                  const rec = await backupManager.createBackup({ reason: 'manual', uploadToDrive: true });
                  if (rec.driveStatus === 'error') {
                    showToast({ title: 'Saved locally (Drive upload failed)', message: rec.driveUploadError, type: 'warning', duration: 6000 });
                  } else if (rec.driveFileId) {
                    showToast({ title: 'Backup created & uploaded', message: 'Verified snapshot saved locally and in Google Drive.', type: 'success' });
                  } else {
                    showToast({ title: 'Local backup created', message: 'Saved to IndexedDB (sign in online to upload to Google Drive).', type: 'info' });
                  }
                  rerender();
                },
              }),
            ]),
          ]),
          backups.length > 0
            ? el('div', { className: 'compact-list', style: 'margin-top:12px;' },
                backups.slice(0, 6).map((b) =>
                  el('div', { className: 'compact-row' }, [
                    el('div', {}, [
                      el('div', { style: 'font-size:var(--text-xs);font-weight:600;', textContent: `${new Date(b.createdAt).toLocaleString()} (${b.reason})` }),
                      el('div', { style: 'font-size:11px;color:var(--text-muted);', textContent: `Tasks: ${b.counts?.todos ?? 0}, Schedules: ${b.counts?.schedules ?? 0}, Goals: ${b.counts?.goals ?? 0}, Time Logs: ${b.counts?.time_logs ?? 0}${b.driveFileId ? ' • Uploaded to Drive' : ' • Local snapshot'}` }),
                    ]),
                    el('button', {
                      className: 'btn btn-secondary btn-xs',
                      type: 'button',
                      textContent: 'Restore',
                      onClick: async () => {
                        const ok = await confirmDialog({
                          title: 'Restore Backup Snapshot',
                          message: 'Restore workspace to this validated backup? A safety snapshot of your current data will be saved first.',
                          confirmLabel: 'Restore',
                          danger: true,
                        });
                        if (ok) {
                          await backupManager.restoreBackupById(b.id);
                          rerender();
                        }
                      },
                    }),
                  ])
                )
              )
            : null,
        ]),

        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { style: 'color:var(--status-danger);', textContent: 'Clear Local Application Data' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Wipes local IndexedDB records on this browser. Does not delete your Google Sheet or Drive backups.' }),
          ]),
          el('button', {
            className: 'btn btn-danger-soft btn-sm',
            type: 'button',
            textContent: 'Clear Local Data',
            onClick: async () => {
              const ok = await confirmDialog({
                title: 'Clear All Local Data',
                message: 'Are you sure you want to wipe all local IndexedDB records? Export a JSON backup first if you are not synced.',
                confirmLabel: 'Clear Everything',
                danger: true,
              });
              if (ok) {
                await storage.clearAllApplicationData();
                showToast({ title: 'Local data cleared', type: 'info' });
                rerender();
              }
            },
          }),
        ]),
      ]),
    ]);
  } else if (state.tab === 'notifications') {
    const inAppToggle = el('input', {
      type: 'checkbox',
      checked: Boolean(prefs.notificationsEnabled),
      onChange: async (e) => {
        await storage.updatePreferences({ notificationsEnabled: e.target.checked });
        showToast({ title: e.target.checked ? 'In-app reminders enabled' : 'Reminders paused', type: 'info' });
        rerender();
      },
    });

    const browserToggle = el('input', {
      type: 'checkbox',
      checked: Boolean(prefs.browserNotificationsEnabled),
      onChange: async (e) => {
        let enabled = e.target.checked;
        if (enabled) {
          const perm = await notificationService.requestBrowserPermission();
          if (perm !== 'granted') enabled = false;
        }
        await storage.updatePreferences({ browserNotificationsEnabled: enabled });
        rerender();
      },
    });

    const defaultRem = buildSelect('set-def-rem', REMINDER_OPTIONS, prefs.defaultReminderMinutes || '15');
    defaultRem.classList.add('settings-select');
    defaultRem.addEventListener('change', async (e) => {
      await storage.updatePreferences({ defaultReminderMinutes: e.target.value });
      showToast({ title: 'Reminder default updated', type: 'success' });
    });

    panel = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('bell', 16), 'Notifications & Reminders'])]),
      el('div', { className: 'card-body' }, [
        el('div', { className: 'system-banner banner-info', style: 'margin-bottom:14px;' }, [
          el('span', { textContent: 'Browser & scheduled reminders run while Personal PA is open. As a static GitHub Pages PWA without a push server, reminders will not fire when the browser is closed.' }),
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Enable In-App Reminders' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Show reminder alerts in the notification center and toast banner.' }),
          ]),
          el('label', { className: 'switch' }, [inAppToggle, el('span', { className: 'switch-slider' })]),
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Browser Desktop Notifications' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: `Permission status: ${typeof Notification !== 'undefined' ? Notification.permission : 'unavailable'}` }),
          ]),
          el('label', { className: 'switch' }, [browserToggle, el('span', { className: 'switch-slider' })]),
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: 'Default Reminder Lead Time' }),
            el('div', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Pre-selected reminder offset for new schedules, tasks, and events.' }),
          ]),
          defaultRem,
        ]),
      ]),
    ]);
  } else {
    const dateFmt = buildSelect('set-datefmt', ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'MMM D, YYYY'], prefs.dateFormat);
    const timeFmt = buildSelect('set-timefmt', [{ value: '12h', label: '12-hour (AM/PM)' }, { value: '24h', label: '24-hour' }], prefs.timeFormat);
    const weekStart = buildSelect('set-weekstart', [{ value: 'monday', label: 'Monday' }, { value: 'sunday', label: 'Sunday' }], prefs.weekStart);
    const calView = buildSelect('set-calview', [{ value: 'month', label: 'Monthly' }, { value: 'week', label: 'Weekly' }, { value: 'day', label: 'Daily' }, { value: 'agenda', label: 'Agenda' }], prefs.defaultCalendarView);

    [dateFmt, timeFmt, weekStart, calView].forEach((sel) => sel.classList.add('settings-select'));

    dateFmt.addEventListener('change', (e) => storage.updatePreferences({ dateFormat: e.target.value }));
    timeFmt.addEventListener('change', (e) => storage.updatePreferences({ timeFormat: e.target.value }));
    weekStart.addEventListener('change', (e) => storage.updatePreferences({ weekStart: e.target.value }));
    calView.addEventListener('change', (e) => storage.updatePreferences({ defaultCalendarView: e.target.value }));

    const installPrompt = window.__ppaInstallPrompt;
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

    panel = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [el('h3', { className: 'card-title' }, [createIcon('settings', 16), 'General Preferences & PWA'])]),
      el('div', { className: 'card-body' }, [
        el('div', { className: 'settings-row' }, [
          el('div', {}, [el('strong', { textContent: 'Date Format' })]),
          dateFmt,
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [el('strong', { textContent: 'Time Format' })]),
          timeFmt,
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [el('strong', { textContent: 'Week Starts On' })]),
          weekStart,
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [el('strong', { textContent: 'Default Calendar View' })]),
          calView,
        ]),
        el('div', { className: 'settings-row' }, [
          el('div', {}, [
            el('strong', { textContent: `Personal PA v${APP_CONFIG.APP_VERSION}` }),
            el('div', {
              style: 'font-size:var(--text-xs);color:var(--text-muted);',
              textContent: isStandalone
                ? 'Running as installed Progressive Web App (PWA).'
                : 'Offline-capable PWA powered by IndexedDB, Google Sheets v4, and Google Drive v3.',
            }),
          ]),
          installPrompt
            ? el('button', {
                className: 'btn btn-primary btn-sm',
                type: 'button',
                textContent: 'Install App (PWA)',
                onClick: async () => {
                  installPrompt.prompt();
                  await installPrompt.userChoice;
                  window.__ppaInstallPrompt = null;
                  rerender();
                },
              })
            : el('span', { className: 'badge badge-accent', textContent: isStandalone ? 'Installed' : 'PWA Ready' }),
        ]),
      ]),
    ]);
  }

  container.replaceChildren(
    el('div', { className: 'module-header' }, [
      el('div', { className: 'module-title-block' }, [
        el('h2', { textContent: 'Settings' }),
        el('p', { textContent: 'Manage Google Sheets sync, Drive backups, data migration, themes, and PWA installability.' }),
      ]),
    ]),
    el('div', { className: 'settings-grid' }, [navCol, panel])
  );
}
