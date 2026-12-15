/**
 * Google Sheets API v4 Service ("Personal PA Database")
 * - Creates and validates the 10-tab spreadsheet structure
 * - Maps structured records to/from typed spreadsheet columns (no single-cell JSON dumps)
 * - Uses batchGet and batchUpdate to minimize API calls and stay well within free quotas
 * - Locates records strictly by unique ID (column A), never assuming permanent row numbers
 */
import { APP_CONFIG } from '../config.js';
import { COLLECTIONS, SHEET_COLUMNS, SHEET_TABS, SYNCABLE_COLLECTIONS } from '../utils/constants.js';
import { googleAuth } from '../auth/google-auth.js';
import * as driveApi from '../cloud/drive-api.js';
import { fetchWithTimeout, parseRetryAfterMs } from '../cloud/sync-errors.js';
import { idb } from '../database/indexeddb.js';
import { nowIso } from '../utils/dates.js';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const SHEETS_MANIFEST_ID = 'sheets_manifest';

export class SheetsApiError extends Error {
  constructor(message, status = 0, code = '', retryAfterMs = 0) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

async function sheetsFetch(url, options = {}) {
  const token = googleAuth.getAccessToken();
  if (!token) {
    throw new SheetsApiError('Google authentication required.', 401, 'AUTH_REQUIRED');
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetchWithTimeout(
    url,
    { ...options, headers },
    options.timeoutMs || 25000
  );

  if (response.status === 401) {
    googleAuth.handleTokenExpired();
    throw new SheetsApiError('Google access token expired. Please reconnect.', 401, 'TOKEN_EXPIRED');
  }

  if (!response.ok) {
    const retryAfterMs = parseRetryAfterMs(response.headers);
    let errMsg = `Google Sheets API error (${response.status})`;
    let errReason = '';
    try {
      const payload = await response.json();
      errMsg = payload?.error?.message || errMsg;
      errReason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || '';
    } catch {
      // ignore
    }
    const lower = `${errMsg} ${errReason}`.toLowerCase();
    let code = 'SHEETS_HTTP_ERROR';
    if (response.status === 403) {
      if (lower.includes('disabled') || lower.includes('not been used')) {
        code = 'API_DISABLED';
        errMsg = 'Google Sheets API is not enabled in your Google Cloud Project. Enable it in APIs & Services -> Library.';
      } else if (lower.includes('insufficient') && (lower.includes('scope') || lower.includes('permission'))) {
        code = 'INSUFFICIENT_SCOPE';
        googleAuth.handlePermissionError(errMsg);
      } else if (lower.includes('ratelimit') || lower.includes('quota')) {
        code = 'RATE_LIMITED';
      } else {
        code = 'FORBIDDEN';
      }
    } else if (response.status === 404) {
      code = 'NOT_FOUND';
    } else if (response.status === 429) {
      code = 'RATE_LIMITED';
    } else if (response.status >= 500) {
      code = 'SERVER_ERROR';
    }
    throw new SheetsApiError(errMsg, response.status, code, retryAfterMs);
  }

  return response.json();
}

function toBoolStr(val) {
  return val ? 'true' : 'false';
}

function fromBoolStr(val) {
  return String(val).toLowerCase() === 'true';
}

function columnIndexToLetter(colCount) {
  let n = Math.max(1, Number(colCount) || 1);
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

export function getTabRange(collection, startRow = 1, endRow = '') {
  const tab = SHEET_TABS[collection];
  const lastCol = columnIndexToLetter((SHEET_COLUMNS[collection] || []).length || 26);
  return `${tab}!A${startRow}:${lastCol}${endRow}`;
}

function toListStr(arr) {
  if (!Array.isArray(arr)) return '';
  const cleaned = arr.map((x) => String(x).trim()).filter(Boolean);
  if (cleaned.length === 0) return '';
  return JSON.stringify(cleaned);
}

function fromListStr(str) {
  if (!str) return [];
  const trimmed = String(str).trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((s) => String(s).trim()).filter(Boolean);
      }
    } catch {
      // fall through to legacy comma-split
    }
  }
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Convert a JS record into a positional array matching SHEET_COLUMNS[collection].
 */
export function recordToRow(collection, rec) {
  const deletedAt = rec.deletedAt || (rec.deleted ? rec.updatedAt || nowIso() : '');
  const createdAt = rec.createdAt || nowIso();
  const updatedAt = rec.updatedAt || createdAt;

  switch (collection) {
    case COLLECTIONS.SCHEDULES:
      return [
        rec.id, rec.title || '', rec.description || '', rec.date || '',
        rec.startTime || '', rec.endTime || '', rec.category || 'Other',
        rec.priority || 'medium', rec.location || '', rec.status || 'Scheduled',
        rec.reminderMinutes ?? 'none', createdAt, updatedAt, deletedAt,
        rec.recurrence || 'none', String(rec.recurrenceInterval ?? 1),
        toListStr(rec.recurrenceDays), rec.recurrenceEndDate || '',
        toListStr(rec.recurrenceExceptions), toListStr(rec.completedDates),
      ];
    case COLLECTIONS.TODOS:
      return [
        rec.id, rec.title || '', rec.description || '', rec.priority || 'medium',
        rec.status || 'pending', rec.dueDate || '', rec.dueTime || '',
        rec.category || 'Personal', rec.projectId || '', toBoolStr(rec.myDay),
        toBoolStr(rec.important), rec.completedAt || '', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.EVENTS:
      return [
        rec.id, rec.title || '', rec.description || '', rec.startDate || '',
        rec.endDate || rec.startDate || '', rec.startTime || '', rec.endTime || '',
        rec.location || '', rec.category || 'Other', rec.priority || 'medium',
        rec.reminderMinutes ?? 'none', rec.status || 'upcoming', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.PROJECTS:
      return [
        rec.id, rec.title || '', rec.description || '', rec.category || 'Personal',
        rec.startDate || '', rec.deadline || '', rec.priority || 'medium',
        rec.status || 'Planning', String(rec.progress ?? 0), createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.NOTES:
      return [
        rec.id, rec.title || '', rec.content || '', rec.description || '',
        rec.category || 'General', toListStr(rec.tags), toBoolStr(rec.pinned),
        rec.status || 'active', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.HABITS:
      return [
        rec.id, rec.title || '', rec.description || '', rec.frequency || 'Daily',
        String(rec.target ?? 1), rec.startDate || '', rec.category || 'Personal',
        rec.reminderTime || '', rec.status || 'active', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.HABIT_LOGS:
      return [
        rec.id, rec.habitId || '', rec.date || '', toBoolStr(rec.completed !== false),
        rec.notes || '', rec.status || 'completed', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.GOALS:
      return [
        rec.id, rec.title || '', rec.description || '', rec.category || 'Personal',
        rec.targetDate || '', String(rec.targetValue ?? 100), String(rec.currentValue ?? 0),
        rec.unit || '%', String(rec.progress ?? 0), rec.priority || 'medium',
        rec.status || 'In Progress', String(rec.milestoneYear || ''), createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.TIME_LOGS:
      return [
        rec.id, rec.title || '', rec.category || 'Other', rec.scheduleId || '',
        rec.taskId || '', rec.date || '', rec.startTime || '', rec.endTime || '',
        String(rec.durationSeconds ?? 0), rec.notes || '', rec.status || 'completed',
        createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.SETTINGS:
      return [
        rec.id, rec.title || 'Workspace Preferences', rec.theme || 'system',
        rec.accentColor || 'indigo', toBoolStr(rec.sidebarCollapsed),
        rec.dateFormat || 'YYYY-MM-DD', rec.timeFormat || '12h',
        rec.weekStart || 'monday', rec.defaultCalendarView || 'month',
        toBoolStr(rec.notificationsEnabled), toBoolStr(rec.browserNotificationsEnabled),
        rec.defaultReminderMinutes || '15', toBoolStr(rec.dailyBackupEnabled !== false),
        String(rec.syncIntervalMinutes ?? 2), toListStr(rec.customScheduleCategories),
        rec.status || 'active', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.ACTIVITY_LOG:
      return [
        rec.id, rec.title || '', rec.description || '', rec.action || '',
        rec.targetCollection || '', rec.targetId || '', rec.status || 'logged',
        createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.SYNC_METADATA:
      return [
        rec.id, rec.collection || '', rec.lastSyncedAt || '', rec.deviceId || '',
        String(rec.schemaVersion ?? APP_CONFIG.SCHEMA_VERSION),
        String(rec.recordCount ?? 0), rec.status || 'synced', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.STUDY_SUBJECTS:
      return [
        rec.id, rec.title || '', rec.color || '#6366F1',
        String(rec.targetHoursPerWeek ?? 5), rec.priority || 'medium',
        rec.status || 'Active', rec.description || '', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.STUDY_TOPICS:
      return [
        rec.id, rec.subjectId || '', rec.title || '',
        String(rec.estimatedMinutes ?? 60), String(rec.completedMinutes ?? 0),
        rec.masteryLevel || 'Not Started', rec.status || 'active',
        rec.description || '', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.STUDY_SESSIONS:
      return [
        rec.id, rec.title || '', rec.subjectId || '', rec.topicId || '',
        rec.mode || 'manual', rec.date || '', rec.startTime || '', rec.endTime || '',
        String(rec.durationSeconds ?? 0), String(rec.plannedSeconds ?? 0),
        String(rec.breaksTaken ?? 0), rec.notes || '', rec.status || 'completed',
        createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.STUDY_GOALS:
      return [
        rec.id, rec.title || '', rec.subjectId || '', rec.period || 'daily',
        String(rec.targetMinutes ?? 60), String(rec.currentMinutes ?? 0),
        String(rec.streakDays ?? 0), rec.status || 'Active',
        rec.description || '', createdAt, updatedAt, deletedAt,
      ];
    case COLLECTIONS.STUDY_ACTIVITY_LOGS:
      return [
        rec.id, rec.source || 'web', rec.domain || '', rec.urlOrVideoId || '',
        rec.title || '', rec.channelOrCategory || '', rec.subjectId || '',
        rec.date || '', rec.startTime || '', String(rec.durationSeconds ?? 0),
        toBoolStr(rec.productive !== false), rec.status || 'logged',
        createdAt, updatedAt, deletedAt,
      ];
    default:
      return [rec.id, rec.title || '', createdAt, updatedAt, deletedAt];
  }
}

/**
 * Convert a spreadsheet row array back into a normalized JS object.
 */
export function rowToRecord(collection, row = []) {
  const c = (idx, fallback = '') => (row[idx] !== undefined && row[idx] !== null ? String(row[idx]) : fallback);
  const id = c(0).trim();
  if (!id) return null;

  const base = (createdIdx, updatedIdx, deletedIdx) => {
    const deletedAt = c(deletedIdx) || null;
    const createdAt = c(createdIdx) || '';
    const updatedAt = c(updatedIdx) || createdAt;
    return {
      createdAt,
      updatedAt,
      deletedAt,
      deleted: Boolean(deletedAt),
    };
  };

  switch (collection) {
    case COLLECTIONS.SCHEDULES:
      return {
        id,
        title: c(1),
        description: c(2),
        date: c(3),
        startTime: c(4),
        endTime: c(5),
        category: c(6, 'Other'),
        priority: c(7, 'medium'),
        location: c(8),
        status: c(9, 'Scheduled'),
        reminderMinutes: c(10, 'none'),
        recurrence: c(14, 'none') || 'none',
        recurrenceInterval: Number(c(15, '1')) || 1,
        recurrenceDays: fromListStr(c(16)),
        recurrenceEndDate: c(17),
        recurrenceExceptions: fromListStr(c(18)),
        completedDates: fromListStr(c(19)),
        ...base(11, 12, 13),
      };
    case COLLECTIONS.TODOS:
      return {
        id,
        title: c(1),
        description: c(2),
        priority: c(3, 'medium'),
        status: c(4, 'pending'),
        dueDate: c(5),
        dueTime: c(6),
        category: c(7, 'Personal'),
        projectId: c(8),
        myDay: fromBoolStr(c(9, 'false')),
        important: fromBoolStr(c(10, 'false')),
        completedAt: c(11) || null,
        ...base(12, 13, 14),
      };
    case COLLECTIONS.EVENTS:
      return {
        id,
        title: c(1),
        description: c(2),
        startDate: c(3),
        endDate: c(4) || c(3),
        startTime: c(5),
        endTime: c(6),
        location: c(7),
        category: c(8, 'Other'),
        priority: c(9, 'medium'),
        reminderMinutes: c(10, 'none'),
        status: c(11, 'upcoming'),
        ...base(12, 13, 14),
      };
    case COLLECTIONS.PROJECTS:
      return {
        id,
        title: c(1),
        description: c(2),
        category: c(3, 'Personal'),
        startDate: c(4),
        deadline: c(5),
        priority: c(6, 'medium'),
        status: c(7, 'Planning'),
        progress: Number(c(8, '0')) || 0,
        ...base(9, 10, 11),
      };
    case COLLECTIONS.NOTES:
      return {
        id,
        title: c(1),
        content: c(2),
        description: c(3),
        category: c(4, 'General'),
        tags: fromListStr(c(5)),
        pinned: fromBoolStr(c(6, 'false')),
        status: c(7, 'active'),
        ...base(8, 9, 10),
      };
    case COLLECTIONS.HABITS:
      return {
        id,
        title: c(1),
        description: c(2),
        frequency: c(3, 'Daily'),
        target: Number(c(4, '1')) || 1,
        startDate: c(5),
        category: c(6, 'Personal'),
        reminderTime: c(7),
        status: c(8, 'active'),
        completions: [],
        ...base(9, 10, 11),
      };
    case COLLECTIONS.HABIT_LOGS:
      return {
        id,
        habitId: c(1),
        date: c(2),
        completed: fromBoolStr(c(3, 'true')),
        notes: c(4),
        status: c(5, 'completed'),
        ...base(6, 7, 8),
      };
    case COLLECTIONS.GOALS:
      return {
        id,
        title: c(1),
        description: c(2),
        category: c(3, 'Personal'),
        targetDate: c(4),
        targetValue: Number(c(5, '100')) || 100,
        currentValue: Number(c(6, '0')) || 0,
        unit: c(7, '%'),
        progress: Number(c(8, '0')) || 0,
        priority: c(9, 'medium'),
        status: c(10, 'In Progress'),
        milestoneYear: c(11),
        ...base(12, 13, 14),
      };
    case COLLECTIONS.TIME_LOGS:
      return {
        id,
        title: c(1),
        category: c(2, 'Other'),
        scheduleId: c(3),
        taskId: c(4),
        date: c(5),
        startTime: c(6),
        endTime: c(7),
        durationSeconds: Number(c(8, '0')) || 0,
        notes: c(9),
        status: c(10, 'completed'),
        ...base(11, 12, 13),
      };
    case COLLECTIONS.SETTINGS:
      return {
        id,
        title: c(1, 'Workspace Preferences'),
        theme: c(2, 'system'),
        accentColor: c(3, 'indigo'),
        sidebarCollapsed: fromBoolStr(c(4, 'false')),
        dateFormat: c(5, 'YYYY-MM-DD'),
        timeFormat: c(6, '12h'),
        weekStart: c(7, 'monday'),
        defaultCalendarView: c(8, 'month'),
        notificationsEnabled: fromBoolStr(c(9, 'false')),
        browserNotificationsEnabled: fromBoolStr(c(10, 'false')),
        defaultReminderMinutes: c(11, '15'),
        dailyBackupEnabled: c(12, 'true') !== 'false',
        syncIntervalMinutes: Number(c(13, '2')) || 2,
        customScheduleCategories: fromListStr(c(14)),
        isDefaultPlaceholder: false,
        status: c(15, 'active'),
        ...base(16, 17, 18),
      };
    case COLLECTIONS.ACTIVITY_LOG:
      return {
        id,
        title: c(1),
        description: c(2),
        action: c(3),
        targetCollection: c(4),
        targetId: c(5),
        status: c(6, 'logged'),
        ...base(7, 8, 9),
      };
    case COLLECTIONS.SYNC_METADATA:
      return {
        id,
        collection: c(1),
        lastSyncedAt: c(2),
        deviceId: c(3),
        schemaVersion: Number(c(4, String(APP_CONFIG.SCHEMA_VERSION))) || APP_CONFIG.SCHEMA_VERSION,
        recordCount: Number(c(5, '0')) || 0,
        status: c(6, 'synced'),
        ...base(7, 8, 9),
      };
    case COLLECTIONS.STUDY_SUBJECTS:
      return {
        id,
        title: c(1),
        color: c(2, '#6366F1'),
        targetHoursPerWeek: Number(c(3, '5')) || 5,
        priority: c(4, 'medium'),
        status: c(5, 'Active'),
        description: c(6),
        ...base(7, 8, 9),
      };
    case COLLECTIONS.STUDY_TOPICS:
      return {
        id,
        subjectId: c(1),
        title: c(2),
        estimatedMinutes: Number(c(3, '60')) || 60,
        completedMinutes: Number(c(4, '0')) || 0,
        masteryLevel: c(5, 'Not Started'),
        status: c(6, 'active'),
        description: c(7),
        ...base(8, 9, 10),
      };
    case COLLECTIONS.STUDY_SESSIONS:
      return {
        id,
        title: c(1),
        subjectId: c(2),
        topicId: c(3),
        mode: c(4, 'manual'),
        date: c(5),
        startTime: c(6),
        endTime: c(7),
        durationSeconds: Number(c(8, '0')) || 0,
        plannedSeconds: Number(c(9, '0')) || 0,
        breaksTaken: Number(c(10, '0')) || 0,
        notes: c(11),
        status: c(12, 'completed'),
        ...base(13, 14, 15),
      };
    case COLLECTIONS.STUDY_GOALS:
      return {
        id,
        title: c(1),
        subjectId: c(2),
        period: c(3, 'daily'),
        targetMinutes: Number(c(4, '60')) || 60,
        currentMinutes: Number(c(5, '0')) || 0,
        streakDays: Number(c(6, '0')) || 0,
        status: c(7, 'Active'),
        description: c(8),
        ...base(9, 10, 11),
      };
    case COLLECTIONS.STUDY_ACTIVITY_LOGS:
      return {
        id,
        source: c(1, 'web'),
        domain: c(2),
        urlOrVideoId: c(3),
        title: c(4),
        channelOrCategory: c(5),
        subjectId: c(6),
        date: c(7),
        startTime: c(8),
        durationSeconds: Number(c(9, '0')) || 0,
        productive: c(10, 'true') !== 'false',
        status: c(11, 'logged'),
        ...base(12, 13, 14),
      };
    default:
      return null;
  }
}

class GoogleSheetsService {
  async getManifest() {
    const manifest = await idb.get('sync_meta', SHEETS_MANIFEST_ID);
    return (
      manifest || {
        id: SHEETS_MANIFEST_ID,
        spreadsheetId: null,
        spreadsheetUrl: null,
        tabs: {},
        lastKnownModifiedTime: null,
      }
    );
  }

  async saveManifest(manifest) {
    await idb.put('sync_meta', {
      ...manifest,
      id: SHEETS_MANIFEST_ID,
      updatedAt: nowIso(),
    });
  }

  /**
   * Find existing "Personal PA Database" spreadsheet or create it with all 10 tabs & headers.
   */
  async ensureSpreadsheet() {
    const manifest = await this.getManifest();

    let preUpgradeDriveMeta = null;
    // Verify cached spreadsheet still exists & is not trashed (only clear ID on explicit 404 or trashed)
    if (manifest.spreadsheetId) {
      try {
        const meta = await driveApi.getFileMetadata(manifest.spreadsheetId);
        if (meta.trashed) {
          manifest.spreadsheetId = null;
        } else {
          preUpgradeDriveMeta = meta;
        }
      } catch (err) {
        if (err?.status === 404) {
          manifest.spreadsheetId = null;
        } else {
          throw err;
        }
      }
    }

    // Search Drive for app-owned spreadsheet by exact name
    if (!manifest.spreadsheetId) {
      const sheetName = driveApi.escapeDriveQueryValue(APP_CONFIG.SHEETS_SPREADSHEET_NAME);
      const found = await driveApi.listFiles({
        query: `name = '${sheetName}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`,
        orderBy: 'createdTime asc',
      });
      if (found.length > 0) {
        manifest.spreadsheetId = found[0].id;
        manifest.lastKnownModifiedTime = found[0].modifiedTime;
        preUpgradeDriveMeta = found[0];
      }
    }

    // Create new spreadsheet if not found
    if (!manifest.spreadsheetId) {
      const sheetsSpec = SYNCABLE_COLLECTIONS.map((col) => ({
        properties: {
          title: SHEET_TABS[col],
          gridProperties: { frozenRowCount: 1 },
        },
      }));

      const created = await sheetsFetch(SHEETS_API_BASE, {
        method: 'POST',
        body: JSON.stringify({
          properties: { title: APP_CONFIG.SHEETS_SPREADSHEET_NAME },
          sheets: sheetsSpec,
        }),
      });

      manifest.spreadsheetId = created.spreadsheetId;
      manifest.spreadsheetUrl = created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`;
      manifest.tabs = {};
      for (const s of created.sheets || []) {
        manifest.tabs[s.properties.title] = s.properties.sheetId;
      }

      // Initialize all header rows in one batchUpdate
      await this.initializeHeaders(manifest.spreadsheetId, SYNCABLE_COLLECTIONS);
      const driveMeta = await driveApi.getFileMetadata(manifest.spreadsheetId);
      manifest.lastKnownModifiedTime = driveMeta.modifiedTime;
      await this.saveManifest(manifest);
      return manifest;
    }

    // Validate structure of existing spreadsheet (add any missing tabs or headers)
    await this.validateSpreadsheetStructure(manifest, { preUpgradeDriveMeta });
    return manifest;
  }

  async initializeHeaders(spreadsheetId, collectionsList) {
    const data = collectionsList.map((col) => ({
      range: `${SHEET_TABS[col]}!A1`,
      majorDimension: 'ROWS',
      values: [SHEET_COLUMNS[col]],
    }));

    await sheetsFetch(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data,
      }),
    });
  }

  async validateSpreadsheetStructure(manifest, { preUpgradeDriveMeta = null } = {}) {
    const preMeta = preUpgradeDriveMeta || (
      manifest.lastKnownModifiedTime
        ? await driveApi.getFileMetadata(manifest.spreadsheetId)
        : null
    );

    const meta = await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(manifest.spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`
    );

    manifest.spreadsheetUrl = meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${manifest.spreadsheetId}/edit`;
    const existingTabs = new Map();
    for (const s of meta.sheets || []) {
      existingTabs.set(s.properties.title, s.properties.sheetId);
    }

    let upgradedSchema = false;
    const missingCollections = SYNCABLE_COLLECTIONS.filter((col) => !existingTabs.has(SHEET_TABS[col]));
    if (missingCollections.length > 0) {
      const requests = missingCollections.map((col) => ({
        addSheet: {
          properties: {
            title: SHEET_TABS[col],
            gridProperties: { frozenRowCount: 1 },
          },
        },
      }));
      const batchRes = await sheetsFetch(`${SHEETS_API_BASE}/${encodeURIComponent(manifest.spreadsheetId)}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({ requests }),
      });
      for (const reply of batchRes.replies || []) {
        if (reply.addSheet?.properties) {
          existingTabs.set(reply.addSheet.properties.title, reply.addSheet.properties.sheetId);
        }
      }
      await this.initializeHeaders(manifest.spreadsheetId, missingCollections);
      upgradedSchema = true;
    }

    // Ensure existing tabs have non-empty row-1 headers matching schema length & id column
    const presentCollections = SYNCABLE_COLLECTIONS.filter((col) => existingTabs.has(SHEET_TABS[col]) && !missingCollections.includes(col));
    if (presentCollections.length > 0) {
      const headerParams = new URLSearchParams();
      for (const col of presentCollections) {
        headerParams.append('ranges', `${SHEET_TABS[col]}!1:1`);
      }
      const headerRes = await sheetsFetch(
        `${SHEETS_API_BASE}/${encodeURIComponent(manifest.spreadsheetId)}/values:batchGet?${headerParams.toString()}`
      );
      const outdated = [];
      presentCollections.forEach((col, idx) => {
        const existingHeader = headerRes.valueRanges?.[idx]?.values?.[0] || [];
        if (existingHeader.length < SHEET_COLUMNS[col].length || existingHeader[0] !== SHEET_COLUMNS[col][0]) {
          outdated.push(col);
        }
      });
      if (outdated.length > 0) {
        await this.initializeHeaders(manifest.spreadsheetId, outdated);
        upgradedSchema = true;
      }
    }

    // If our own schema upgrade was the only modification since lastKnownModifiedTime, advance the timestamp
    // so syncManager does not misclassify header/tab provisioning as a remote device conflict.
    if (
      upgradedSchema &&
      preMeta?.modifiedTime &&
      preMeta.modifiedTime === manifest.lastKnownModifiedTime
    ) {
      const postUpgradeDriveMeta = await driveApi.getFileMetadata(manifest.spreadsheetId);
      if (postUpgradeDriveMeta?.modifiedTime) {
        manifest.lastKnownModifiedTime = postUpgradeDriveMeta.modifiedTime;
      }
    }

    manifest.tabs = Object.fromEntries(existingTabs.entries());
    await this.saveManifest(manifest);
  }

  /**
   * Batch read all 10 spreadsheet tabs in a single HTTP request.
   */
  async batchReadAllTabs(spreadsheetId) {
    const params = new URLSearchParams();
    for (const col of SYNCABLE_COLLECTIONS) {
      params.append('ranges', getTabRange(col, 1, ''));
    }
    const res = await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`
    );

    const result = {};
    const valueRanges = res.valueRanges || [];
    SYNCABLE_COLLECTIONS.forEach((col, idx) => {
      const rows = valueRanges[idx]?.values || [];
      const dataRows = rows.slice(1); // Skip header row 1
      const records = [];
      const seenIds = new Set();
      for (const row of dataRows) {
        const rec = rowToRecord(col, row);
        if (rec && !seenIds.has(rec.id)) {
          seenIds.add(rec.id);
          records.push(rec);
        }
      }
      result[col] = {
        records,
        rawRowCount: rows.length,
        hasHeader: rows.length > 0 && rows[0]?.[0] === 'id',
      };
    });
    return result;
  }

  /**
   * Batch write entire collections cleanly (header + records), verify write response,
   * and clear strictly bounded leftover rows after write succeeds.
   */
  async batchWriteCollections(spreadsheetId, collectionRecordsMap, existingRowCounts = {}) {
    const clearRanges = [];
    const valueData = [];

    for (const [col, records] of Object.entries(collectionRecordsMap)) {
      const tab = SHEET_TABS[col];
      if (!tab) continue;
      const rows = [SHEET_COLUMNS[col], ...records.map((r) => recordToRow(col, r))];
      valueData.push({
        range: `${tab}!A1`,
        majorDimension: 'ROWS',
        values: rows,
      });

      const prevCount = Number(existingRowCounts[col] || 0);
      if (prevCount > rows.length) {
        clearRanges.push(getTabRange(col, rows.length + 1, prevCount));
      }
    }

    if (valueData.length > 0) {
      const writeRes = await sheetsFetch(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: valueData,
        }),
      });
      if (!writeRes || (!Array.isArray(writeRes.responses) && writeRes.totalUpdatedRows === undefined)) {
        throw new SheetsApiError('Google Sheets batch update returned an incomplete response.', 502, 'INCOMPLETE_WRITE');
      }
    }

    if (clearRanges.length > 0) {
      await sheetsFetch(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`, {
        method: 'POST',
        body: JSON.stringify({ ranges: clearRanges }),
      });
    }

    const driveMeta = await driveApi.getFileMetadata(spreadsheetId);
    const manifest = await this.getManifest();
    manifest.lastKnownModifiedTime = driveMeta.modifiedTime;
    await this.saveManifest(manifest);
    return driveMeta;
  }

  /**
   * Direct single-record helpers using ID lookup in column A (never relying on fixed row index).
   */
  async readCollection(spreadsheetId, collection) {
    const res = await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(getTabRange(collection, 1, ''))}`
    );
    const rows = res.values || [];
    return rows.slice(1).map((r) => rowToRecord(collection, r)).filter(Boolean);
  }

  async appendRecord(spreadsheetId, collection, record) {
    if (record?.id) {
      const existingRow = await this.findRowNumberById(spreadsheetId, collection, record.id);
      if (existingRow !== -1) {
        const tab = SHEET_TABS[collection];
        return sheetsFetch(
          `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${tab}!A${existingRow}`)}?valueInputOption=RAW`,
          {
            method: 'PUT',
            body: JSON.stringify({ values: [recordToRow(collection, record)] }),
          }
        );
      }
    }
    const tab = SHEET_TABS[collection];
    const lastCol = columnIndexToLetter((SHEET_COLUMNS[collection] || []).length || 26);
    return sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${tab}!A:${lastCol}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: [recordToRow(collection, record)] }),
      }
    );
  }

  async findRowNumberById(spreadsheetId, collection, id) {
    const tab = SHEET_TABS[collection];
    const res = await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${tab}!A1:A`)}`
    );
    const colA = res.values || [];
    for (let i = 1; i < colA.length; i++) {
      if (colA[i]?.[0] === id) return i + 1; // 1-based sheet row
    }
    return -1;
  }

  async updateRecordById(spreadsheetId, collection, record) {
    const rowNum = await this.findRowNumberById(spreadsheetId, collection, record.id);
    if (rowNum === -1) {
      return this.appendRecord(spreadsheetId, collection, record);
    }
    const tab = SHEET_TABS[collection];
    return sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${tab}!A${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [recordToRow(collection, record)] }),
      }
    );
  }

  async softDeleteRecordById(spreadsheetId, collection, record) {
    const tombstoned = {
      ...record,
      deleted: true,
      deletedAt: record.deletedAt || nowIso(),
      updatedAt: record.updatedAt || nowIso(),
    };
    return this.updateRecordById(spreadsheetId, collection, tombstoned);
  }
}

export const sheetsService = new GoogleSheetsService();
