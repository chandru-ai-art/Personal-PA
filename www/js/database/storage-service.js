/**
 * Unified Storage Service:
 * - Validates records
 * - Persists to IndexedDB (including normalized habit_logs & sync_metadata)
 * - Logs activity
 * - Queues sync jobs & notifies reactive UI subscribers
 */
import { idb, STORE_NAMES } from './indexeddb.js';
import { COLLECTIONS, DEFAULT_PREFERENCES, SYNCABLE_COLLECTIONS } from '../utils/constants.js';
import { generateId } from '../utils/helpers.js';
import { nowIso } from '../utils/dates.js';
import { validateRecord } from '../utils/validation.js';

class StorageService {
  constructor() {
    this.syncHooks = [];
    this.mutationSeq = 0;
  }

  onMutate(fn) {
    this.syncHooks.push(fn);
  }

  emitChange(collection, action, record = null) {
    window.dispatchEvent(
      new CustomEvent('data:changed', {
        detail: { collection, action, record },
      })
    );
    if (
      action !== 'cloud_refresh' &&
      action !== 'clear' &&
      SYNCABLE_COLLECTIONS.includes(collection)
    ) {
      for (const hook of this.syncHooks) {
        try {
          hook(collection, action, record);
        } catch (err) {
          console.error('Sync hook error:', err);
        }
      }
    }
  }

  async getAll(collection, { includeDeleted = false } = {}) {
    const rows = await idb.getAll(collection);
    const filtered = includeDeleted ? rows : rows.filter((r) => !r.deleted && !r.deletedAt);

    // Hydrate habit.completions dynamically from normalized habit_logs so existing modules stay seamless
    if (collection === COLLECTIONS.HABITS) {
      const logs = await idb.getAll(COLLECTIONS.HABIT_LOGS);
      const byHabit = new Map();
      for (const l of logs) {
        if (l.deleted || l.deletedAt || l.completed === false) continue;
        if (!byHabit.has(l.habitId)) byHabit.set(l.habitId, []);
        byHabit.get(l.habitId).push(l.date);
      }
      return filtered.map((h) => {
        const logDates = byHabit.get(h.id) || [];
        const merged = [...new Set([...(Array.isArray(h.completions) ? h.completions : []), ...logDates])].sort();
        return { ...h, completions: merged };
      });
    }

    return filtered;
  }

  async getById(collection, id) {
    const rec = await idb.get(collection, id);
    if (!rec || rec.deleted || rec.deletedAt) return null;
    if (collection === COLLECTIONS.HABITS) {
      const logs = await idb.getAll(COLLECTIONS.HABIT_LOGS);
      const logDates = logs
        .filter((l) => l.habitId === id && !l.deleted && !l.deletedAt && l.completed !== false)
        .map((l) => l.date);
      return {
        ...rec,
        completions: [...new Set([...(Array.isArray(rec.completions) ? rec.completions : []), ...logDates])].sort(),
      };
    }
    return rec;
  }

  async getPreferences() {
    const prefs = await idb.get(COLLECTIONS.SETTINGS, 'user_preferences');
    return { ...DEFAULT_PREFERENCES, ...(prefs || {}) };
  }

  async updatePreferences(patch) {
    const current = await this.getPreferences();
    const updated = {
      ...current,
      ...patch,
      id: 'user_preferences',
      isDefaultPlaceholder: false,
      updatedAt: nowIso(),
      deleted: false,
      deletedAt: null,
    };
    await idb.put(COLLECTIONS.SETTINGS, updated);
    await this.markDirty(COLLECTIONS.SETTINGS, { operation: 'update', recordId: updated.id });
    this.emitChange(COLLECTIONS.SETTINGS, 'update', updated);
    return updated;
  }

  async create(collection, input, { skipActivity = false } = {}) {
    const { valid, errors, sanitized } = validateRecord(collection, input);
    if (!valid) {
      throw new Error(errors.join(' '));
    }

    const ts = nowIso();
    const record = {
      ...sanitized,
      id: sanitized.id || generateId(collection.slice(0, 3)),
      createdAt: ts,
      updatedAt: ts,
      deleted: false,
      deletedAt: null,
    };

    await idb.put(collection, record);

    // If creating a habit with initial completions, also write normalized habit_logs
    if (collection === COLLECTIONS.HABITS && Array.isArray(record.completions) && record.completions.length > 0) {
      for (const dateStr of record.completions) {
        await this.upsertHabitLog(record.id, dateStr, true, record.title);
      }
    }

    if (SYNCABLE_COLLECTIONS.includes(collection)) {
      await this.markDirty(collection, { operation: 'create', recordId: record.id });
      if (!skipActivity && collection !== COLLECTIONS.ACTIVITY_LOG && collection !== COLLECTIONS.SYNC_METADATA) {
        await this.logActivity('created', collection, record);
      }
    }
    this.emitChange(collection, 'create', record);
    return record;
  }

  async update(collection, id, patch, { skipActivity = false } = {}) {
    const existing = await idb.get(collection, id);
    if (!existing || existing.deleted || existing.deletedAt) {
      throw new Error('Record not found.');
    }

    const merged = { ...existing, ...patch, id };
    const { valid, errors, sanitized } = validateRecord(collection, merged);
    if (!valid) {
      throw new Error(errors.join(' '));
    }

    const updated = {
      ...existing,
      ...sanitized,
      id,
      createdAt: existing.createdAt || nowIso(),
      updatedAt: nowIso(),
      deleted: false,
      deletedAt: null,
    };

    await idb.put(collection, updated);
    if (SYNCABLE_COLLECTIONS.includes(collection)) {
      await this.markDirty(collection, { operation: 'update', recordId: updated.id });
      if (!skipActivity && collection !== COLLECTIONS.ACTIVITY_LOG && collection !== COLLECTIONS.SYNC_METADATA) {
        await this.logActivity('updated', collection, updated);
      }
    }
    this.emitChange(collection, 'update', updated);
    return updated;
  }

  async upsertHabitLog(habitId, dateStr, completed, habitTitle = '') {
    const logId = `hlog_${habitId}_${dateStr}`;
    const existing = await idb.get(COLLECTIONS.HABIT_LOGS, logId);
    const ts = nowIso();
    const record = {
      id: logId,
      habitId,
      title: habitTitle ? `${habitTitle} (${dateStr})` : (existing?.title || dateStr),
      date: dateStr,
      completed: Boolean(completed),
      notes: existing?.notes || '',
      status: completed ? 'completed' : 'skipped',
      createdAt: existing?.createdAt || ts,
      updatedAt: ts,
      deleted: !completed,
      deletedAt: completed ? null : ts,
    };
    await idb.put(COLLECTIONS.HABIT_LOGS, record);
    await this.markDirty(COLLECTIONS.HABIT_LOGS, { operation: completed ? 'upsert' : 'delete', recordId: record.id });
    this.emitChange(COLLECTIONS.HABIT_LOGS, completed ? 'create' : 'delete', record);
    return record;
  }

  async toggleHabitCompletion(habit, dateStr) {
    const logs = await idb.getAll(COLLECTIONS.HABIT_LOGS);
    const activeDates = new Set(
      logs
        .filter((l) => l.habitId === habit.id && !l.deleted && !l.deletedAt && l.completed !== false)
        .map((l) => l.date)
    );
    // Include legacy inline dates if present
    for (const d of habit.completions || []) activeDates.add(d);

    const willComplete = !activeDates.has(dateStr);
    if (willComplete) activeDates.add(dateStr);
    else activeDates.delete(dateStr);

    await this.upsertHabitLog(habit.id, dateStr, willComplete, habit.title);
    const updated = await this.update(COLLECTIONS.HABITS, habit.id, { completions: [...activeDates].sort() }, { skipActivity: false });
    return updated;
  }

  async toggleScheduleCompletion(schedule, dateStr = null) {
    const targetDate = dateStr || schedule.date;
    const recurring = schedule.recurrence && schedule.recurrence !== 'none';
    if (recurring) {
      const doneSet = new Set(Array.isArray(schedule.completedDates) ? schedule.completedDates : []);
      if (doneSet.has(targetDate)) doneSet.delete(targetDate);
      else doneSet.add(targetDate);
      return this.update(COLLECTIONS.SCHEDULES, schedule.id, {
        completedDates: [...doneSet].sort(),
      });
    }
    return this.update(COLLECTIONS.SCHEDULES, schedule.id, {
      status: schedule.status === 'Completed' ? 'Scheduled' : 'Completed',
    });
  }

  async excludeScheduleOccurrence(schedule, dateStr) {
    const excSet = new Set(Array.isArray(schedule.recurrenceExceptions) ? schedule.recurrenceExceptions : []);
    excSet.add(dateStr);
    return this.update(COLLECTIONS.SCHEDULES, schedule.id, {
      recurrenceExceptions: [...excSet].sort(),
    });
  }

  async remove(collection, id, { skipActivity = false } = {}) {
    const existing = await idb.get(collection, id);
    if (!existing) return false;

    const ts = nowIso();
    const tombstoned = {
      ...existing,
      deleted: true,
      deletedAt: ts,
      updatedAt: ts,
    };
    await idb.put(collection, tombstoned);

    if (SYNCABLE_COLLECTIONS.includes(collection)) {
      await this.markDirty(collection, { operation: 'delete', recordId: id });
      if (!skipActivity && collection !== COLLECTIONS.ACTIVITY_LOG && collection !== COLLECTIONS.SYNC_METADATA) {
        await this.logActivity('deleted', collection, existing);
      }
    }
    this.emitChange(collection, 'delete', tombstoned);
    return true;
  }

  async bulkUpdate(collection, ids, patchFn) {
    const results = [];
    for (const id of ids) {
      const existing = await this.getById(collection, id);
      if (!existing) continue;
      const patch = typeof patchFn === 'function' ? patchFn(existing) : patchFn;
      const updated = await this.update(collection, id, patch, { skipActivity: true });
      results.push(updated);
    }
    if (results.length > 0) {
      await this.logActivity('bulk_updated', collection, { title: `${results.length} items` });
    }
    return results;
  }

  async bulkRemove(collection, ids) {
    let count = 0;
    for (const id of ids) {
      const ok = await this.remove(collection, id, { skipActivity: true });
      if (ok) count++;
    }
    if (count > 0) {
      await this.logActivity('bulk_deleted', collection, { title: `${count} items` });
    }
    return count;
  }

  async logActivity(action, collection, record) {
    try {
      const ts = nowIso();
      const entry = {
        id: generateId('act'),
        title: `${action} ${collection}: ${record?.title || record?.id || ''}`.trim(),
        description: '',
        action,
        targetCollection: collection,
        targetId: record?.id || '',
        status: 'logged',
        createdAt: ts,
        updatedAt: ts,
        deleted: false,
        deletedAt: null,
      };
      await idb.put(COLLECTIONS.ACTIVITY_LOG, entry);
      await this.markDirty(COLLECTIONS.ACTIVITY_LOG, { operation: 'create', recordId: entry.id });

      const all = await this.getAll(COLLECTIONS.ACTIVITY_LOG);
      if (all.length > 250) {
        const sorted = [...all].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        for (const old of sorted.slice(250)) {
          await idb.delete(COLLECTIONS.ACTIVITY_LOG, old.id);
        }
      }
    } catch (err) {
      console.warn('Failed to log activity:', err);
    }
  }

  async markDirty(collection, { operation = 'upsert', recordId = null } = {}) {
    const existing = await idb.get('sync_queue', collection);
    const ts = nowIso();
    this.mutationSeq = Math.max(this.mutationSeq, Number(existing?.seq || 0)) + 1;
    await idb.put('sync_queue', {
      id: collection,
      collection,
      opId: generateId('op'),
      operation,
      recordId: recordId || existing?.recordId || null,
      seq: this.mutationSeq,
      revision: (Number(existing?.revision) || 0) + 1,
      status: 'pending',
      queuedAt: existing?.queuedAt || ts,
      updatedAt: ts,
      attempts: existing?.attempts || 0,
      lastError: null,
      errorCategory: null,
    });
  }

  async recordQueueFailure(collection, { userMessage = '', category = 'unknown_error', retryable = false } = {}) {
    const existing = await idb.get('sync_queue', collection);
    if (!existing) return null;
    const updated = {
      ...existing,
      attempts: (Number(existing.attempts) || 0) + 1,
      status: retryable ? 'pending' : 'failed',
      lastError: userMessage || existing.lastError || 'Sync failed.',
      errorCategory: category || existing.errorCategory || 'unknown_error',
      lastAttemptAt: nowIso(),
    };
    await idb.put('sync_queue', updated);
    return updated;
  }

  async clearDirty(collection) {
    await idb.delete('sync_queue', collection);
  }

  async clearDirtyIfUnmodified(collection, expectedSeq, expectedUpdatedAt, expectedOpId = null) {
    const entry = await idb.get('sync_queue', collection);
    if (!entry) return true;
    const seqMatches = entry.seq === expectedSeq;
    const tsMatches = entry.updatedAt === expectedUpdatedAt;
    const opMatches = expectedOpId ? (!entry.opId || entry.opId === expectedOpId) : true;
    if (seqMatches && tsMatches && opMatches) {
      await idb.delete('sync_queue', collection);
      return true;
    }
    return false;
  }

  async getPendingSyncEntries() {
    return idb.getAll('sync_queue');
  }

  async getPendingSyncCollections() {
    const rows = await idb.getAll('sync_queue');
    return rows.map((r) => r.collection);
  }

  async replaceCollectionFromCloud(collection, records, { clearSyncQueue = true } = {}) {
    await idb.clear(collection);
    if (Array.isArray(records) && records.length > 0) {
      await idb.putMany(collection, records);
    }
    if (clearSyncQueue) {
      await this.clearDirty(collection);
    }
    this.emitChange(collection, 'cloud_refresh', null);
  }

  async exportAllCollections({ includeDeleted = false } = {}) {
    const data = {};
    for (const col of SYNCABLE_COLLECTIONS) {
      data[col] = await this.getAll(col, { includeDeleted });
    }
    return data;
  }

  async importCollections(collectionsMap, { mode = 'merge' } = {}) {
    for (const [col, rows] of Object.entries(collectionsMap)) {
      if (!SYNCABLE_COLLECTIONS.includes(col) || !Array.isArray(rows)) continue;
      if (mode === 'replace') {
        await idb.clear(col);
        if (rows.length > 0) {
          await idb.putMany(col, rows);
        }
      } else {
        for (const row of rows) {
          const existing = await idb.get(col, row.id);
          if (!existing || (row.updatedAt || '') >= (existing.updatedAt || '')) {
            await idb.put(col, row);
          }
        }
      }
      await this.markDirty(col);
      this.emitChange(col, 'import', null);
    }
  }

  async clearAllApplicationData() {
    for (const store of STORE_NAMES) {
      await idb.clear(store);
    }
    const ts = nowIso();
    await idb.put(COLLECTIONS.SETTINGS, {
      ...DEFAULT_PREFERENCES,
      isDefaultPlaceholder: true,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    this.emitChange('all', 'clear', null);
  }
}

export const storage = new StorageService();
