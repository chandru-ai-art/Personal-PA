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

      request.onsuccess = (event) => {
        this.db = event.target.result;
        this.db.onversionchange = () => {
          this.db?.close();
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
      req.onerror = () => reject(req.error);
    });
  }

  async get(storeName, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async put(storeName, record) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error);
    });
  }

  async putMany(storeName, records) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve(records);
      tx.onerror = () => reject(tx.error);
    });
  }

  async delete(storeName, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async clear(storeName) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }
}

export const idb = new IndexedDBAdapter();
