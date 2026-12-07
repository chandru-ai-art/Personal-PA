/**
 * Application Configuration
 * Replace GOOGLE_CLIENT_ID with your Google Cloud OAuth 2.0 Web Client ID,
 * or configure it directly inside Settings -> Google Account.
 * NEVER place a client secret, API secret, or private token in frontend code.
 */
export const APP_CONFIG = {
  APP_NAME: 'Personal PA',
  BRAND_TITLE: 'Aurora Productivity',
  APP_VERSION: '3.0.0',
  SCHEMA_VERSION: 3,
  DB_NAME: 'personal_pa_db',
  DB_VERSION: 3,

  // Public Google OAuth 2.0 Web Client ID (safe for static frontend; never store client secrets)
  GOOGLE_CLIENT_ID: '732062625399-t54pbjgo4b8rhajk7air0fsur562r1j3.apps.googleusercontent.com',

  // Minimum required OAuth scopes:
  // drive.file grants access ONLY to the spreadsheet and backup folder/files created by this app,
  // supporting both Google Sheets API v4 (for Personal PA Database) and Drive API v3 (for Personal-PA-Backups).
  GOOGLE_SCOPES: [
    'https://www.googleapis.com/auth/drive.file',
    'openid',
    'email',
    'profile',
  ].join(' '),

  SHEETS_SPREADSHEET_NAME: 'Personal PA Database',
  DRIVE_BACKUPS_FOLDER_NAME: 'Personal-PA-Backups',
  SYNC_DEBOUNCE_MS: 1200,
  AUTO_SYNC_INTERVAL_MS: 120000,
  REMINDER_POLL_MS: 30000,
};

export function getEffectiveGoogleClientId() {
  try {
    const override = localStorage.getItem('ppa_google_client_id');
    if (override && override.trim().endsWith('.apps.googleusercontent.com')) {
      return override.trim();
    }
  } catch {
    // ignore storage errors
  }
  return APP_CONFIG.GOOGLE_CLIENT_ID;
}

export function isGoogleClientConfigured() {
  const id = getEffectiveGoogleClientId();
  return Boolean(
    id &&
      !id.includes('YOUR_GOOGLE_CLIENT_ID') &&
      id.endsWith('.apps.googleusercontent.com')
  );
}
