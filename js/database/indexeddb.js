/**
 * IndexedDB Low-Level Wrapper for Personal PA Offline-First Storage (v2).
 */
import { APP_CONFIG } from '../config.js';

export const STORE_NAMES = [
  'schedules',
  'todos',
  'events',
  'projects',
  'notes',
  'habits',
  'habit_logs',
  'goals',
  'time_logs',
  'settings',
  'activity_log',
  'sync_metadata',
  'notifications',
  'sync_queue',
  'sync_meta',
  'backups',
  'study_subjects',
  'study_topics',
  'study_sessions',
  'study_goals',
  'study_activity_logs',
];

class IndexedDBAdapter {
  constructor() {
    this.db = null;
    this.openPromise = null;
  }

  open() {
    if (this.db) return Promise.resolve(this.db);
    if (this.openPromise) return this.openPromise;

    this.openPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not supported in this browser.'));
        return;
      }

      const request = indexedDB.open(APP_CONFIG.DB_NAME, APP_CONFIG.DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        for (const storeName of STORE_NAMES) {
          if (!db.objectStoreNames.contains(storeName)) {
            const store = db.createObjectStore(storeName, { keyPath: 'id' });
            if ([
              'schedules', 'todos', 'events', 'projects', 'notes', 'habits', 'habit_logs', 'goals', 'time_logs',
              'study_subjects', 'study_topics', 'study_sessions', 'study_goals', 'study_activity_logs',
            ].includes(storeName)) {
              store.createIndex('updatedAt', 'updatedAt', { unique: false });
              store.createIndex('status', 'status', { unique: false });
            }
            if (storeName === 'study_topics') {
              store.createIndex('subjectId', 'subjectId', { unique: false });
            }
            if (storeName === 'study_sessions') {
              store.createIndex('date', 'date', { unique: false });
              store.createIndex('subjectId', 'subjectId', { unique: false });
            }
            if (storeName === 'study_goals') {
              store.createIndex('period', 'period', { unique: false });
            }
            if (storeName === 'study_activity_logs') {
              store.createIndex('date', 'date', { unique: false });
              store.createIndex('source', 'source', { unique: false });
            }
            if (storeName === 'time_logs') {
              store.createIndex('date', 'date', { unique: false });
              store.createIndex('category', 'category', { unique: false });
            }
            if (storeName === 'habit_logs') {
              store.createIndex('habitId', 'habitId', { unique: false });
              store.createIndex('date', 'date', { unique: false });
            }
            if (storeName === 'sync_queue') {
              store.createIndex('collection', 'collection', { unique: false });
            }
          }
        }
      };

      request.onblocked = () => {
        console.warn('IndexedDB upgrade paused because another tab has the database open.');
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        this.db.onversionchange = () => {
          this.db?.close();
          this.db = null;
          this.openPromise = null;
        };
        this.db.onclose = () => {
          this.db = null;
          this.openPromise = null;
        };
        resolve(this.db);
      };

      request.onerror = (event) => {
        this.openPromise = null;
        reject(event.target.error || new Error('Failed to open IndexedDB.'));
      };
    });

    return this.openPromise;
  }

  async getAll(storeName) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB read transaction aborted.'));
    });
  }

  async get(storeName, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB read transaction aborted.'));
    });
  }

  async put(storeName, record) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write transaction aborted.'));
      const req = tx.objectStore(storeName).put(record);
      req.onerror = () => reject(req.error || new Error('IndexedDB put failed.'));
    });
  }

  async putMany(storeName, records) {
    if (!Array.isArray(records) || records.length === 0) return [];
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve(records);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB batch write transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB batch write transaction aborted.'));
      const store = tx.objectStore(storeName);
      for (const rec of records) {
        store.put(rec);
      }
    });
  }

  async delete(storeName, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB delete transaction aborted.'));
      const req = tx.objectStore(storeName).delete(id);
      req.onerror = () => reject(req.error || new Error('IndexedDB delete failed.'));
    });
  }

  async clear(storeName) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB clear transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB clear transaction aborted.'));
      const req = tx.objectStore(storeName).clear();
      req.onerror = () => reject(req.error || new Error('IndexedDB clear failed.'));
    });
  }
}

export const idb = new IndexedDBAdapter();
