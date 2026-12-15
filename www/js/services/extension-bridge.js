/**
 * Personal PA Web-Side Extension Communication Bridge
 * - Enforces strict window.origin checks and message envelope validation
 * - Idempotently ingests activity logs & study sessions from Chrome MV3 extension
 * - Never exposes Google OAuth tokens or shares IndexedDB directly
 */
import { COLLECTIONS } from '../utils/constants.js';
import { cleanText, isValidDateStr, isValidTimeStr } from '../utils/validation.js';
import { todayDateStr } from '../utils/dates.js';

export const WEB_TO_EXT_CHANNEL = 'ppa-web-to-ext';
export const EXT_TO_WEB_CHANNEL = 'ppa-ext-to-web';

export function isValidBridgeOrigin(eventOrigin, expectedOrigin) {
  if (!eventOrigin || !expectedOrigin) return false;
  if (eventOrigin !== expectedOrigin) return false;
  try {
    const u = new URL(eventOrigin);
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'));
  } catch {
    return false;
  }
}

export function sanitizeExtensionEvent(evt) {
  if (!evt || typeof evt !== 'object' || Array.isArray(evt)) return null;
  const eventId = cleanText(evt.eventId || '', 140);
  const kind = evt.kind;
  const p = evt.payload;
  if (!eventId || !p || typeof p !== 'object' || Array.isArray(p)) return null;

  if (kind === 'activity_log') {
    const id = cleanText(p.id || eventId, 140);
    const date = isValidDateStr(p.date) ? p.date : todayDateStr();
    const durationSeconds = Math.max(0, Math.round(Number(p.durationSeconds || 0)));
    if (!id || durationSeconds <= 0) return null;
    return {
      eventId,
      collection: COLLECTIONS.STUDY_ACTIVITY_LOGS,
      record: {
        id,
        source: ['web', 'youtube', 'manual'].includes(p.source) ? p.source : 'web',
        domain: cleanText(p.domain || '', 200),
        urlOrVideoId: cleanText(p.urlOrVideoId || '', 500),
        title: cleanText(p.title || p.domain || 'Study Activity', 200),
        channelOrCategory: cleanText(p.channelOrCategory || 'Custom Learning', 120),
        subjectId: cleanText(p.subjectId || '', 120),
        date,
        startTime: p.startTime && isValidTimeStr(p.startTime) ? p.startTime : '',
        durationSeconds,
        productive: p.productive !== false,
        status: 'logged',
      },
    };
  }

  if (kind === 'study_session') {
    const id = cleanText(p.id || eventId, 140);
    const date = isValidDateStr(p.date) ? p.date : todayDateStr();
    const durationSeconds = Math.max(0, Math.round(Number(p.durationSeconds || 0)));
    if (!id || durationSeconds <= 0) return null;
    return {
      eventId,
      collection: COLLECTIONS.STUDY_SESSIONS,
      record: {
        id,
        title: cleanText(p.title || 'Extension Study Session', 200),
        subjectId: cleanText(p.subjectId || '', 120),
        topicId: cleanText(p.topicId || '', 120),
        mode: ['stopwatch', 'countdown', 'pomodoro', 'manual'].includes(p.mode) ? p.mode : 'pomodoro',
        date,
        startTime: p.startTime && isValidTimeStr(p.startTime) ? p.startTime : '',
        endTime: p.endTime && isValidTimeStr(p.endTime) ? p.endTime : '',
        durationSeconds,
        plannedSeconds: Math.max(0, Math.round(Number(p.plannedSeconds || 0))),
        breaksTaken: Math.max(0, Math.round(Number(p.breaksTaken || 0))),
        notes: cleanText(p.notes || '', 2000),
        status: 'completed',
      },
    };
  }

  return null;
}

export async function ingestExtensionEventsBatch(events, { getById, createRecord, processedSet = new Set() } = {}) {
  const ackedEventIds = [];
  let insertedCount = 0;

  if (!Array.isArray(events)) {
    return { ackedEventIds, insertedCount };
  }

  for (const rawEvt of events) {
    const parsed = sanitizeExtensionEvent(rawEvt);
    if (!parsed) continue;

    if (processedSet.has(parsed.eventId)) {
      ackedEventIds.push(parsed.eventId);
      continue;
    }

    const existing = await getById(parsed.collection, parsed.record.id);
    if (existing) {
      processedSet.add(parsed.eventId);
      ackedEventIds.push(parsed.eventId);
      continue;
    }

    await createRecord(parsed.collection, parsed.record);
    processedSet.add(parsed.eventId);
    ackedEventIds.push(parsed.eventId);
    insertedCount += 1;
  }

  return { ackedEventIds, insertedCount };
}

class ExtensionBridge {
  constructor() {
    this.connected = false;
    this.extensionVersion = null;
    this.lastSyncedAt = null;
    this.processedEventIds = new Set();
    this.initialized = false;
  }

  async init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      if (!isValidBridgeOrigin(event.origin, window.location.origin)) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || msg.channel !== EXT_TO_WEB_CHANNEL) return;

      if (msg.type === 'EXT_READY') {
        this.connected = true;
        this.extensionVersion = msg.version || '3.0.0';
        this.requestSync();
        window.dispatchEvent(new CustomEvent('extension:status', { detail: { connected: true, version: this.extensionVersion } }));
      } else if (msg.type === 'EVENTS_BATCH') {
        this.connected = true;
        this.handleBatch(msg.events || [], msg.requestId || '').catch((err) => {
          console.warn('Extension batch ingestion error:', err);
        });
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.requestSync();
    });
    window.addEventListener('focus', () => this.requestSync());
    window.addEventListener('data:changed', (e) => {
      if (e?.detail?.collection === COLLECTIONS.STUDY_SUBJECTS) {
        this.pushSubjectsToExtension().catch(() => {});
      }
    });

    this.requestSync();
  }

  requestSync() {
    if (typeof window === 'undefined') return;
    window.postMessage({
      channel: WEB_TO_EXT_CHANNEL,
      type: 'PULL_EVENTS',
      requestId: `req_${Date.now()}`,
    }, window.location.origin);
  }

  async pushSubjectsToExtension() {
    const { storage } = await import('../database/storage-service.js');
    const subjects = await storage.getAll(COLLECTIONS.STUDY_SUBJECTS);
    window.postMessage({
      channel: WEB_TO_EXT_CHANNEL,
      type: 'ACK_EVENTS',
      ackedEventIds: [],
      subjects: subjects.map((s) => ({ id: s.id, title: s.title, color: s.color })),
    }, window.location.origin);
  }

  async handleBatch(events, requestId) {
    const [{ idb }, { storage }] = await Promise.all([
      import('../database/indexeddb.js'),
      import('../database/storage-service.js'),
    ]);

    const { ackedEventIds, insertedCount } = await ingestExtensionEventsBatch(events, {
      getById: (col, id) => idb.get(col, id),
      createRecord: (col, rec) => storage.create(col, rec, { skipActivity: true }),
      processedSet: this.processedEventIds,
    });

    const subjects = await storage.getAll(COLLECTIONS.STUDY_SUBJECTS);
    window.postMessage({
      channel: WEB_TO_EXT_CHANNEL,
      type: 'ACK_EVENTS',
      requestId,
      ackedEventIds,
      subjects: subjects.map((s) => ({ id: s.id, title: s.title, color: s.color })),
    }, window.location.origin);

    if (ackedEventIds.length > 0) {
      this.lastSyncedAt = new Date().toISOString();
      window.dispatchEvent(new CustomEvent('extension:synced', {
        detail: { ackedCount: ackedEventIds.length, insertedCount, lastSyncedAt: this.lastSyncedAt },
      }));
    }
  }
}

export const extensionBridge = new ExtensionBridge();
