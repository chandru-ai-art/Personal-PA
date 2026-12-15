/**
 * Extension-Local IndexedDB Persistence (ppa_study_ext_db)
 * - Strictly isolated inside the extension's own origin
 * - Persists offline event queue, study sessions, and synced subjects cache
 */

const EXT_DB_NAME = 'ppa_study_ext_db';
const EXT_DB_VERSION = 1;

let dbPromise = null;

function openExtDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(EXT_DB_NAME, EXT_DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('ext_event_queue')) {
        const q = db.createObjectStore('ext_event_queue', { keyPath: 'eventId' });
        q.createIndex('status', 'status', { unique: false });
        q.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('ext_sessions')) {
        const s = db.createObjectStore('ext_sessions', { keyPath: 'id' });
        s.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('ext_subjects_cache')) {
        db.createObjectStore('ext_subjects_cache', { keyPath: 'id' });
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => {
      dbPromise = null;
      reject(e.target.error || new Error('Failed to open extension IndexedDB'));
    };
  });
  return dbPromise;
}

export async function enqueueEvent(eventRecord) {
  if (!eventRecord?.eventId) throw new Error('eventId is required');
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_event_queue', 'readwrite');
    const store = tx.objectStore('ext_event_queue');
    const getReq = store.get(eventRecord.eventId);
    getReq.onsuccess = () => {
      if (getReq.result) {
        resolve(getReq.result);
        return;
      }
      const record = {
        ...eventRecord,
        status: eventRecord.status || 'pending',
        retryCount: Number(eventRecord.retryCount || 0),
        createdAt: eventRecord.createdAt || new Date().toISOString(),
        lastAttemptAt: null,
      };
      store.put(record);
      tx.oncomplete = () => resolve(record);
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPendingEvents(limit = 100) {
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_event_queue', 'readonly');
    const idx = tx.objectStore('ext_event_queue').index('status');
    const req = idx.getAll('pending');
    req.onsuccess = () => {
      const rows = (req.result || []).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      resolve(rows.slice(0, limit));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getQueueCounts() {
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_event_queue', 'readonly');
    const req = tx.objectStore('ext_event_queue').getAll();
    req.onsuccess = () => {
      const all = req.result || [];
      const pending = all.filter((r) => r.status === 'pending').length;
      const acked = all.filter((r) => r.status === 'acked').length;
      resolve({ pending, acked, total: all.length });
    };
    req.onerror = () => reject(req.error);
  });
}

export async function markEventsAcked(eventIds = []) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) return 0;
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_event_queue', 'readwrite');
    const store = tx.objectStore('ext_event_queue');
    let count = 0;
    const now = new Date().toISOString();
    for (const id of eventIds) {
      const req = store.get(id);
      req.onsuccess = () => {
        if (req.result) {
          store.put({ ...req.result, status: 'acked', ackedAt: now });
          count += 1;
        }
      };
    }
    tx.oncomplete = () => resolve(count);
    tx.onerror = () => reject(tx.error);
  });
}

export async function markEventsAttempted(eventIds = []) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) return;
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_event_queue', 'readwrite');
    const store = tx.objectStore('ext_event_queue');
    const now = new Date().toISOString();
    for (const id of eventIds) {
      const req = store.get(id);
      req.onsuccess = () => {
        if (req.result && req.result.status === 'pending') {
          store.put({
            ...req.result,
            retryCount: Number(req.result.retryCount || 0) + 1,
            lastAttemptAt: now,
          });
        }
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveExtSession(session) {
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_sessions', 'readwrite');
    tx.objectStore('ext_sessions').put(session);
    tx.oncomplete = () => resolve(session);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getRecentExtSessions(limit = 20) {
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_sessions', 'readonly');
    const req = tx.objectStore('ext_sessions').getAll();
    req.onsuccess = () => {
      const sorted = (req.result || []).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      resolve(sorted.slice(0, limit));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveSubjectsCache(subjects = []) {
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_subjects_cache', 'readwrite');
    const store = tx.objectStore('ext_subjects_cache');
    store.clear();
    for (const s of subjects) {
      if (s && s.id) store.put({ id: String(s.id), title: String(s.title || 'Subject'), color: String(s.color || '#6366F1') });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getSubjectsCache() {
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ext_subjects_cache', 'readonly');
    const req = tx.objectStore('ext_subjects_cache').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function clearExtData() {
  const db = await openExtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['ext_event_queue', 'ext_sessions'], 'readwrite');
    tx.objectStore('ext_event_queue').clear();
    tx.objectStore('ext_sessions').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
