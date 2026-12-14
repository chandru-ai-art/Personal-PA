/**
 * Local Database Integrity Verification Service
 * - Validates records across all SYNCABLE_COLLECTIONS before Google Sheets push
 * - Checks for missing/duplicate IDs, missing timestamps, and schema validity
 * - Non-destructive: reports anomalies without silently deleting user data
 */
import { COLLECTIONS, SYNCABLE_COLLECTIONS } from '../utils/constants.js';
import { validateRecord } from '../utils/validation.js';
import { storage } from './storage-service.js';

const SKIP_STRICT_VALIDATION = new Set([
  COLLECTIONS.SETTINGS,
  COLLECTIONS.ACTIVITY_LOG,
  COLLECTIONS.SYNC_METADATA,
]);

export function verifyRecordsIntegrity(collectionsMap = {}) {
  const issues = [];
  const collectionCounts = {};
  let totalRecords = 0;

  for (const col of SYNCABLE_COLLECTIONS) {
    const rows = Array.isArray(collectionsMap[col]) ? collectionsMap[col] : [];
    collectionCounts[col] = rows.length;
    totalRecords += rows.length;

    const seenIds = new Set();
    for (const rec of rows) {
      if (!rec || typeof rec !== 'object' || !rec.id || typeof rec.id !== 'string') {
        issues.push({ collection: col, id: null, severity: 'error', message: 'Record missing valid string id.' });
        continue;
      }
      if (seenIds.has(rec.id)) {
        issues.push({ collection: col, id: rec.id, severity: 'error', message: `Duplicate record id "${rec.id}".` });
      }
      seenIds.add(rec.id);

      // Skip strict field validation on soft-deleted tombstones or system metadata collections
      if (rec.deleted || rec.deletedAt || SKIP_STRICT_VALIDATION.has(col)) {
        continue;
      }

      const res = validateRecord(col, rec);
      if (!res.valid) {
        issues.push({
          collection: col,
          id: rec.id,
          severity: 'error',
          message: res.errors.join(' '),
        });
      }
    }
  }

  // Soft referential warnings for Study Companion
  const subjectIds = new Set(
    (collectionsMap[COLLECTIONS.STUDY_SUBJECTS] || [])
      .filter((s) => !s.deleted && !s.deletedAt)
      .map((s) => s.id)
  );
  for (const topic of collectionsMap[COLLECTIONS.STUDY_TOPICS] || []) {
    if (!topic.deleted && !topic.deletedAt && topic.subjectId && !subjectIds.has(topic.subjectId)) {
      issues.push({
        collection: COLLECTIONS.STUDY_TOPICS,
        id: topic.id,
        severity: 'warning',
        message: `Topic "${topic.title}" references deleted/missing subject "${topic.subjectId}".`,
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  return {
    ok: errorCount === 0,
    totalRecords,
    errorCount,
    warningCount: issues.length - errorCount,
    issues,
    collectionCounts,
  };
}

export async function verifyLocalDatabaseIntegrity() {
  const snapshot = await storage.exportAllCollections({ includeDeleted: true });
  return verifyRecordsIntegrity(snapshot);
}
