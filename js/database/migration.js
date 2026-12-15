/**
 * Database Schema Initialization & Non-Destructive Data Migration Service.
 * - Initializes default preferences and device ID
 * - Migrates v1 habit.completions arrays into normalized habit_logs records
 * - Detects any legacy LocalStorage collections, previews, backs up, imports idempotently, and verifies
 */
import { idb } from './indexeddb.js';
import { COLLECTIONS, DEFAULT_PREFERENCES, SYNCABLE_COLLECTIONS } from '../utils/constants.js';
import { APP_CONFIG } from '../config.js';
import { nowIso } from '../utils/dates.js';
import { generateId } from '../utils/helpers.js';
import { validateRecord } from '../utils/validation.js';

const MIGRATION_META_ID = 'migration_status_v2';

const LEGACY_LS_KEYS = {
  schedules: ['schedules', 'ppa_schedules', 'personal_pa_schedules'],
  todos: ['todos', 'tasks', 'ppa_todos', 'personal_pa_todos'],
  events: ['events', 'ppa_events', 'personal_pa_events'],
  projects: ['projects', 'ppa_projects', 'personal_pa_projects'],
  notes: ['notes', 'ppa_notes', 'personal_pa_notes'],
  habits: ['habits', 'ppa_habits', 'personal_pa_habits'],
};

export function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem('ppa_device_id');
    if (!id) {
      id = generateId('dev');
      localStorage.setItem('ppa_device_id', id);
    }
    return id;
  } catch {
    return 'dev_browser';
  }
}

/**
 * Inspect LocalStorage and v1 IndexedDB habit.completions for un-migrated records.
 */
export async function detectMigrationCandidates() {
  const candidates = {
    habitCompletionsCount: 0,
    legacyLocalStorage: {},
    totalLegacyRecords: 0,
  };

  // 1. Check v1 habits[].completions not yet in habit_logs
  const habits = await idb.getAll(COLLECTIONS.HABITS);
  const logs = await idb.getAll(COLLECTIONS.HABIT_LOGS);
  const existingLogKeys = new Set(logs.map((l) => `${l.habitId}::${l.date}`));

  for (const h of habits) {
    if (Array.isArray(h.completions)) {
      for (const dateStr of h.completions) {
        if (!existingLogKeys.has(`${h.id}::${dateStr}`)) {
          candidates.habitCompletionsCount += 1;
        }
      }
    }
  }

  // 2. Check legacy LocalStorage keys (non-preference collection dumps)
  try {
    for (const [col, keys] of Object.entries(LEGACY_LS_KEYS)) {
      for (const k of keys) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            candidates.legacyLocalStorage[col] = { key: k, records: parsed };
            candidates.totalLegacyRecords += parsed.length;
            break;
          }
        } catch {
          // ignore non-JSON
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  return candidates;
}

/**
 * Idempotently migrate v1 habit completions and any detected LocalStorage records.
 * Never deletes original records during migration.
 */
export async function executeMigration({ includeLocalStorage = true } = {}) {
  const ts = nowIso();
  const candidates = await detectMigrationCandidates();

  // Safety backup snapshot before migration if anything needs migrating
  if (candidates.habitCompletionsCount > 0 || (includeLocalStorage && candidates.totalLegacyRecords > 0)) {
    const snapshot = {};
    for (const col of SYNCABLE_COLLECTIONS) {
      snapshot[col] = await idb.getAll(col);
    }
    await idb.put('backups', {
      id: generateId('bkp'),
      reason: 'pre-migration-v2',
      createdAt: ts,
      counts: Object.fromEntries(Object.entries(snapshot).map(([k, v]) => [k, v.length])),
      driveFileId: null,
      snapshot: {
        app: APP_CONFIG.APP_NAME,
        schemaVersion: APP_CONFIG.SCHEMA_VERSION,
        exportedAt: ts,
        reason: 'pre-migration-v2',
        collections: snapshot,
      },
    });
  }

  let migratedHabitLogs = 0;
  let migratedLegacy = 0;

  // 1. Migrate habits[].completions -> normalized habit_logs (deterministic IDs prevent duplicates)
  const habits = await idb.getAll(COLLECTIONS.HABITS);
  const existingLogs = await idb.getAll(COLLECTIONS.HABIT_LOGS);
  const existingMap = new Map(existingLogs.map((l) => [l.id, l]));

  for (const h of habits) {
    if (!Array.isArray(h.completions)) continue;
    for (const dateStr of h.completions) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) continue;
      const logId = `hlog_${h.id}_${dateStr}`;
      if (!existingMap.has(logId)) {
        const logRec = {
          id: logId,
          habitId: h.id,
          title: `${h.title} (${dateStr})`,
          date: dateStr,
          completed: true,
          notes: '',
          status: 'completed',
          createdAt: h.createdAt || ts,
          updatedAt: ts,
          deleted: false,
          deletedAt: null,
        };
        await idb.put(COLLECTIONS.HABIT_LOGS, logRec);
        migratedHabitLogs += 1;
      }
    }
  }

  if (migratedHabitLogs > 0) {
    await idb.put('sync_queue', {
      id: COLLECTIONS.HABIT_LOGS,
      collection: COLLECTIONS.HABIT_LOGS,
      opId: generateId('op'),
      operation: 'migrate',
      recordId: null,
      seq: 1,
      revision: 1,
      status: 'pending',
      queuedAt: ts,
      updatedAt: ts,
      attempts: 0,
      lastError: null,
      errorCategory: null,
    });
  }

  // 2. Migrate any legacy LocalStorage records safely (preserving original LS until user clears)
  if (includeLocalStorage && candidates.totalLegacyRecords > 0) {
    for (const [col, bundle] of Object.entries(candidates.legacyLocalStorage)) {
      const existing = await idb.getAll(col);
      const existingIds = new Set(existing.map((r) => r.id));
      let addedInCol = 0;

      for (const rawItem of bundle.records) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const id = typeof rawItem.id === 'string' && rawItem.id ? rawItem.id : generateId(col.slice(0, 3));
        if (existingIds.has(id)) continue;
        const { valid, sanitized } = validateRecord(col, rawItem);
        if (!valid) continue;
        await idb.put(col, {
          ...sanitized,
          id,
          createdAt: rawItem.createdAt || ts,
          updatedAt: rawItem.updatedAt || ts,
          deleted: Boolean(rawItem.deleted),
          deletedAt: rawItem.deletedAt || null,
        });
        existingIds.add(id);
        addedInCol += 1;
        migratedLegacy += 1;
      }

      if (addedInCol > 0) {
        await idb.put('sync_queue', {
          id: col,
          collection: col,
          opId: generateId('op'),
          operation: 'migrate',
          recordId: null,
          seq: 1,
          revision: 1,
          status: 'pending',
          queuedAt: ts,
          updatedAt: ts,
          attempts: 0,
          lastError: null,
          errorCategory: null,
        });
      }
    }
  }

  const statusRecord = {
    id: MIGRATION_META_ID,
    completed: true,
    schemaVersion: APP_CONFIG.SCHEMA_VERSION,
    migratedHabitLogs,
    migratedLegacy,
    verifiedAt: nowIso(),
  };
  await idb.put('sync_meta', statusRecord);
  return statusRecord;
}

export async function getMigrationStatus() {
  return idb.get('sync_meta', MIGRATION_META_ID);
}

export async function runMigrations() {
  await idb.open();
  getOrCreateDeviceId();

  // Ensure default preferences record exists (flagged as placeholder so cloud settings win on first sync)
  const existingPrefs = await idb.get(COLLECTIONS.SETTINGS, 'user_preferences');
  if (!existingPrefs) {
    const ts = nowIso();
    await idb.put(COLLECTIONS.SETTINGS, {
      ...DEFAULT_PREFERENCES,
      isDefaultPlaceholder: true,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
  }

  // Automatically perform safe v1 -> v2 Habit_Logs migration if needed
  const candidates = await detectMigrationCandidates();
  if (candidates.habitCompletionsCount > 0) {
    await executeMigration({ includeLocalStorage: false });
  }

  // Track schema version in sync_meta
  const meta = await idb.get('sync_meta', 'schema');
  if (!meta || meta.version !== APP_CONFIG.SCHEMA_VERSION) {
    await idb.put('sync_meta', {
      id: 'schema',
      version: APP_CONFIG.SCHEMA_VERSION,
      updatedAt: nowIso(),
    });
  }
}
