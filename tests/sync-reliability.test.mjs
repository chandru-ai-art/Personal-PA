import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  classifySyncError,
  computeBackoffDelayMs,
  fetchWithTimeout,
  parseRetryAfterMs,
  redactSensitiveText,
} from '../js/cloud/sync-errors.js';
import { COLLECTIONS, SHEET_TABS, SYNCABLE_COLLECTIONS } from '../js/utils/constants.js';

function ensureBrowserGlobals() {
  if (!globalThis.window) {
    const listeners = new Map();
    globalThis.window = {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(evt) {
        for (const fn of listeners.get(evt?.type) || []) fn(evt);
        return true;
      },
      innerWidth: 1280,
    };
  }
  if (typeof globalThis.CustomEvent === 'undefined') {
    globalThis.CustomEvent = class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    };
  }
  if (!globalThis.document) {
    globalThis.document = {
      visibilityState: 'visible',
      addEventListener() {},
      getElementById() { return null; },
      querySelector() { return null; },
    };
  }
  const navProxy = new Proxy(globalThis.navigator || {}, {
    get(target, prop) {
      if (prop === 'onLine') return navProxy._onLine;
      const val = Reflect.get(target, prop);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
  navProxy._onLine = true;
  Object.defineProperty(globalThis, 'navigator', {
    value: navProxy,
    writable: true,
    configurable: true,
  });
}

function createInMemoryIdb(storeNames) {
  const stores = new Map();
  for (const s of storeNames) stores.set(s, new Map());
  return {
    stores,
    open: async () => true,
    getAll: async (store) => Array.from((stores.get(store) || new Map()).values()).map((r) => structuredClone(r)),
    get: async (store, id) => {
      const val = stores.get(store)?.get(id);
      return val ? structuredClone(val) : null;
    },
    put: async (store, rec) => {
      if (!stores.has(store)) stores.set(store, new Map());
      stores.get(store).set(rec.id, structuredClone(rec));
      return rec;
    },
    putMany: async (store, recs) => {
      if (!stores.has(store)) stores.set(store, new Map());
      for (const r of recs) stores.get(store).set(r.id, structuredClone(r));
      return recs;
    },
    delete: async (store, id) => {
      stores.get(store)?.delete(id);
      return true;
    },
    clear: async (store) => {
      stores.get(store)?.clear();
      return true;
    },
  };
}

ensureBrowserGlobals();

test('sync-errors redacts tokens/secrets, classifies HTTP & OAuth errors, and computes jittered backoff', () => {
  const redacted = redactSensitiveText(
    'Failed Bearer ya29.abc-DEF_123 for https://x?access_token=secret123&eyJhbGciOi.payload.sig'
  );
  assert.ok(!redacted.includes('ya29.abc-DEF_123'));
  assert.ok(!redacted.includes('secret123'));
  assert.ok(!redacted.includes('eyJhbGciOi'));
  assert.ok(redacted.includes('[REDACTED]'));

  assert.equal(classifySyncError(new Error('net'), { online: false }).targetState, 'offline');
  assert.equal(classifySyncError({ status: 401, message: 'Unauthorized' }, { online: true }).retryable, false);
  assert.equal(classifySyncError({ status: 401, message: 'Unauthorized' }, { online: true }).targetState, 'reconnect_required');

  const scopeErr = classifySyncError({ status: 403, code: 'INSUFFICIENT_SCOPE', message: 'insufficient authentication scopes' }, { online: true });
  assert.equal(scopeErr.category, 'permission_required');
  assert.equal(scopeErr.targetState, 'permission_required');
  assert.equal(scopeErr.retryable, false);

  const webViewErr = classifySyncError({ code: 'NATIVE_WEBVIEW_OAUTH', message: 'disallowed_useragent' }, { online: true });
  assert.equal(webViewErr.category, 'native_webview_oauth');
  assert.equal(webViewErr.retryable, false);
  assert.match(webViewErr.userMessage, /WebView/i);

  const rateErr = classifySyncError({ status: 429, retryAfterMs: 9000, message: 'Rate limit exceeded' }, { online: true });
  assert.equal(rateErr.category, 'rate_limited');
  assert.equal(rateErr.retryable, true);

  assert.equal(classifySyncError({ status: 400, message: 'Bad range' }, { online: true }).retryable, false);
  assert.equal(classifySyncError({ status: 404, message: 'Missing' }, { online: true }).retryable, false);
  assert.equal(classifySyncError({ status: 503, message: 'Unavailable' }, { online: true }).retryable, true);
  assert.equal(classifySyncError({ code: 'TIMEOUT', message: 'Timed out' }, { online: true }).retryable, true);

  const mockHeaders = new Headers({ 'Retry-After': '7' });
  assert.equal(parseRetryAfterMs(mockHeaders), 7000);
  assert.equal(computeBackoffDelayMs(1, 9000, () => 0.5), 9000);
  assert.equal(computeBackoffDelayMs(2, 0, () => 0.5), 4000);
});

test('fetchWithTimeout aborts hanging requests cleanly with TIMEOUT code', async () => {
  const hangingFetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  await assert.rejects(
    () => fetchWithTimeout('https://example.com/slow', {}, 500, hangingFetch),
    (err) => err.code === 'TIMEOUT'
  );
});

test('IndexedDB put/delete/clear resolve ONLY on tx.oncomplete and reject on tx.onabort', async () => {
  const { idb } = await import('../js/database/indexeddb.js');

  let txOnComplete = null;
  let txOnAbort = null;
  let resolvedEarly = false;

  const fakeTx = {
    objectStore: () => ({
      put: () => {
        const req = {};
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
      delete: () => ({}),
      clear: () => ({}),
    }),
    set oncomplete(fn) { txOnComplete = fn; },
    get oncomplete() { return txOnComplete; },
    set onerror(_fn) {},
    set onabort(fn) { txOnAbort = fn; },
    get onabort() { return txOnAbort; },
    error: new Error('Transaction aborted by disk quota'),
  };

  idb.db = { transaction: () => fakeTx };

  const putPromise = idb.put('todos', { id: 't1', title: 'Test' }).then(() => {
    resolvedEarly = true;
  });

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(resolvedEarly, false, 'put() must NOT resolve before tx.oncomplete fires');
  txOnComplete();
  await putPromise;
  assert.equal(resolvedEarly, true);

  const abortPromise = idb.delete('todos', 't1');
  await new Promise((r) => setTimeout(r, 5));
  txOnAbort();
  await assert.rejects(() => abortPromise, /quota/i);

  idb.db = null;
  idb.openPromise = null;
});

test('ConflictManager detects record-level collisions accurately and preserves disjoint offline edits', async () => {
  const { conflictManager } = await import('../js/cloud/conflict-manager.js');

  const lastSyncedAt = '2026-12-15T10:00:00.000Z';
  const localRecords = [
    { id: 't_shared', title: 'Same', status: 'pending', updatedAt: '2026-12-15T09:00:00.000Z' },
    { id: 't_local_new', title: 'Phone Edit', status: 'pending', updatedAt: '2026-12-15T10:05:00.000Z' },
  ];
  const remoteRecords = [
    { id: 't_shared', title: 'Same', status: 'pending', updatedAt: '2026-12-15T09:00:00.000Z' },
    { id: 't_remote_new', title: 'Laptop Edit', status: 'completed', updatedAt: '2026-12-15T10:06:00.000Z' },
  ];

  // Disjoint edits -> 0 record collisions -> safe auto-merge keeps both!
  const disjoint = conflictManager.detectRecordConflicts(localRecords, remoteRecords, lastSyncedAt);
  assert.equal(disjoint.length, 0);

  const mergedDisjoint = conflictManager.mergeRecords(localRecords, remoteRecords, lastSyncedAt);
  assert.equal(mergedDisjoint.length, 3);
  assert.ok(mergedDisjoint.some((r) => r.id === 't_local_new'));
  assert.ok(mergedDisjoint.some((r) => r.id === 't_remote_new'));

  // Same record modified concurrently on both local and remote after lastSyncedAt -> real conflict
  const collidingLocal = [{ id: 't1', title: 'Edit A', updatedAt: '2026-12-15T10:10:00.000Z' }];
  const collidingRemote = [{ id: 't1', title: 'Edit B', updatedAt: '2026-12-15T10:12:00.000Z' }];
  const detected = conflictManager.detectRecordConflicts(collidingLocal, collidingRemote, lastSyncedAt);
  assert.equal(detected.length, 1);
  assert.equal(detected[0].id, 't1');
});

test('GoogleAuth verifies drive.file scope strictly and blocks missing Drive permissions', async () => {
  const { googleAuth } = await import('../js/auth/google-auth.js');
  googleAuth.user = null;
  googleAuth.accessToken = null;
  googleAuth.permissionRequired = false;
  googleAuth.reconnectRequired = false;

  globalThis.window.google = {
    accounts: {
      oauth2: {
        hasGrantedAllScopes: (resp, scope) => String(resp.scope || '').split(' ').includes(scope),
      },
    },
  };

  assert.equal(
    googleAuth.hasGrantedRequiredScopes({ scope: 'openid email profile' }),
    false
  );
  assert.equal(
    googleAuth.hasGrantedRequiredScopes({ scope: 'https://www.googleapis.com/auth/drive.file openid email' }),
    true
  );

  googleAuth.handlePermissionError('Scope missing');
  assert.equal(googleAuth.permissionRequired, true);
  assert.equal(googleAuth.isSignedIn(), false);
  assert.equal(googleAuth.getAccessToken(), null);

  // Reset cleanly
  googleAuth.permissionRequired = false;
  googleAuth.lastAuthError = null;
  delete globalThis.window.google;
});

test('Google Sheets & Drive Folder preserve cached IDs on non-404 errors and write before clearing shrunk rows', async () => {
  const { idb } = await import('../js/database/indexeddb.js');
  const { googleAuth } = await import('../js/auth/google-auth.js');
  const { sheetsService, rowToRecord } = await import('../js/services/sheets-service.js');
  const { driveFiles } = await import('../js/cloud/drive-files.js');
  const { backupManager } = await import('../js/cloud/backup-manager.js');

  const mem = createInMemoryIdb([
    ...SYNCABLE_COLLECTIONS,
    'sync_meta',
    'sync_queue',
    'backups',
    'notifications',
  ]);
  const origMethods = {
    open: idb.open,
    getAll: idb.getAll,
    get: idb.get,
    put: idb.put,
    putMany: idb.putMany,
    delete: idb.delete,
    clear: idb.clear,
  };
  Object.assign(idb, {
    open: mem.open,
    getAll: mem.getAll,
    get: mem.get,
    put: mem.put,
    putMany: mem.putMany,
    delete: mem.delete,
    clear: mem.clear,
  });

  const origFetch = globalThis.fetch;
  try {
    googleAuth.accessToken = 'ya29.mock_access_token';
    googleAuth.tokenExpiresAt = Date.now() + 3600000;
    googleAuth.permissionRequired = false;
    googleAuth.reconnectRequired = false;

    await idb.put('sync_meta', { id: 'sheets_manifest', spreadsheetId: 'sheet_123', lastKnownModifiedTime: 't1' });
    await idb.put('sync_meta', { id: 'drive_backup_manifest', backupsFolderId: 'folder_123', folderName: 'Personal-PA-Backups' });

    // Simulate 500 error from Drive metadata check -> cached IDs MUST NOT be wiped!
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'Backend Error' } }), { status: 500 });

    await assert.rejects(() => sheetsService.ensureSpreadsheet(), (err) => err.status === 500);
    await assert.rejects(() => driveFiles.ensureBackupsFolder(), (err) => err.status === 500);
    assert.equal((await sheetsService.getManifest()).spreadsheetId, 'sheet_123');
    assert.equal((await driveFiles.getManifest()).backupsFolderId, 'folder_123');

    // Verify rowToRecord does not fabricate nowIso() for missing updatedAt
    const parsedEmptyTs = rowToRecord(COLLECTIONS.TODOS, ['tod_1', 'Read book']);
    assert.equal(parsedEmptyTs.updatedAt, '');
    assert.equal(parsedEmptyTs.createdAt, '');

    // Verify batchWriteCollections runs batchUpdate BEFORE batchClear and never exceeds prevCount
    const callOrder = [];
    globalThis.fetch = async (url, opts) => {
      const sUrl = String(url);
      if (sUrl.includes('values:batchUpdate')) {
        callOrder.push('batchUpdate');
        return new Response(JSON.stringify({ totalUpdatedRows: 2, responses: [{}] }), { status: 200 });
      }
      if (sUrl.includes('values:batchClear')) {
        callOrder.push('batchClear');
        const body = JSON.parse(opts.body);
        assert.ok(body.ranges[0].endsWith('O5'), `Expected bounded clear range ending in prevCount O5, got ${body.ranges[0]}`);
        return new Response(JSON.stringify({ clearedRanges: body.ranges }), { status: 200 });
      }
      if (sUrl.includes('/drive/v3/files/sheet_123')) {
        return new Response(JSON.stringify({ id: 'sheet_123', modifiedTime: 't2', trashed: false }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    await sheetsService.batchWriteCollections(
      'sheet_123',
      { [COLLECTIONS.TODOS]: [{ id: 't1', title: 'One', createdAt: 't', updatedAt: 't' }] },
      { [COLLECTIONS.TODOS]: 5 }
    );
    assert.deepEqual(callOrder, ['batchUpdate', 'batchClear']);

    // Verify BackupManager surfaces Drive upload failure without deleting local backup snapshot
    await idb.put(COLLECTIONS.TODOS, { id: 't1', title: 'Backup Task', status: 'pending', updatedAt: '2026-12-15T10:00:00.000Z' });
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'Forbidden folder' } }), { status: 403 });

    const bkp = await backupManager.createBackup({ reason: 'manual', uploadToDrive: true });
    assert.equal(bkp.driveStatus, 'error');
    assert.ok(bkp.driveUploadError.includes('permission'));
    const persistedBkp = await idb.get('backups', bkp.id);
    assert.ok(persistedBkp?.snapshot?.collections?.todos?.length === 1);
    const driveMeta = await idb.get('sync_meta', 'last_drive_backup');
    assert.equal(driveMeta.status, 'error');
  } finally {
    globalThis.fetch = origFetch;
    Object.assign(idb, origMethods);
    googleAuth.accessToken = null;
    googleAuth.tokenExpiresAt = 0;
  }
});

test('SyncManager keeps sync_queue dirty when remote write fails and clears queue after verified push', async () => {
  const { idb } = await import('../js/database/indexeddb.js');
  const { storage } = await import('../js/database/storage-service.js');
  const { googleAuth } = await import('../js/auth/google-auth.js');
  const { SyncManager } = await import('../js/cloud/sync-manager.js');

  const mem = createInMemoryIdb([
    ...SYNCABLE_COLLECTIONS,
    'sync_meta',
    'sync_queue',
    'backups',
    'notifications',
  ]);
  const origMethods = {
    open: idb.open,
    getAll: idb.getAll,
    get: idb.get,
    put: idb.put,
    putMany: idb.putMany,
    delete: idb.delete,
    clear: idb.clear,
  };
  Object.assign(idb, {
    open: mem.open,
    getAll: mem.getAll,
    get: mem.get,
    put: mem.put,
    putMany: mem.putMany,
    delete: mem.delete,
    clear: mem.clear,
  });

  const origFetch = globalThis.fetch;
  try {
    googleAuth.accessToken = 'ya29.mock_access_token';
    googleAuth.tokenExpiresAt = Date.now() + 3600000;
    googleAuth.permissionRequired = false;
    googleAuth.reconnectRequired = false;
    await idb.put('sync_meta', { id: 'sheets_manifest', spreadsheetId: 'sheet_sync_1', lastKnownModifiedTime: 't1', tabs: {} });

    const created = await storage.create(COLLECTIONS.TODOS, { title: 'Offline Task' }, { skipActivity: true });
    const kept = await storage.create(COLLECTIONS.TODOS, { title: 'Kept Task' }, { skipActivity: true });
    assert.ok(created.id && kept.id);
    let pending = await storage.getPendingSyncCollections();
    assert.ok(pending.includes(COLLECTIONS.TODOS));

    const mgr = new SyncManager();
    let failWrites = true;
    let failDriveUpload = true;

    globalThis.fetch = async (url, opts = {}) => {
      const sUrl = String(url);
      if (sUrl.includes('upload/drive/v3/files')) {
        if (failDriveUpload) {
          return new Response(JSON.stringify({ error: { message: 'Drive upload 503' } }), { status: 503 });
        }
        return new Response(JSON.stringify({ id: 'bkp_drive_1', name: 'daily.json', modifiedTime: 't2' }), { status: 200 });
      }
      if (sUrl.includes('/drive/v3/files/sheet_sync_1')) {
        return new Response(JSON.stringify({ id: 'sheet_sync_1', modifiedTime: 't1', trashed: false }), { status: 200 });
      }
      if (sUrl.includes('/drive/v3/files?') && String(opts.method || 'GET') === 'GET') {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (sUrl.includes('/drive/v3/files?') && opts.method === 'POST') {
        return new Response(JSON.stringify({ id: 'folder_drive_1', name: 'Personal-PA-Backups' }), { status: 200 });
      }
      if (sUrl.includes('values:batchGet')) {
        const valueRanges = SYNCABLE_COLLECTIONS.map(() => ({
          values: [['id', 'title']],
        }));
        return new Response(JSON.stringify({ valueRanges }), { status: 200 });
      }
      if (sUrl.includes('fields=spreadsheetId')) {
        return new Response(
          JSON.stringify({
            spreadsheetId: 'sheet_sync_1',
            spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet_sync_1/edit',
            sheets: SYNCABLE_COLLECTIONS.map((col, idx) => ({ properties: { title: SHEET_TABS[col], sheetId: idx + 1 } })),
          }),
          { status: 200 }
        );
      }
      if (sUrl.includes('values:batchUpdate')) {
        if (failWrites) {
          return new Response(JSON.stringify({ error: { message: 'Temporary 503' } }), { status: 503 });
        }
        return new Response(JSON.stringify({ totalUpdatedRows: 5, responses: [{}] }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    // 1. Failing forcePullMerge write must preserve dirty queue entry!
    await assert.rejects(() => mgr.syncNow({ forcePullMerge: true }), (err) => err.status === 503);
    mgr.clearRetryTimer();
    pending = await storage.getPendingSyncCollections();
    assert.ok(pending.includes(COLLECTIONS.TODOS), 'sync_queue entry MUST remain dirty after failed push');

    // 2. Sheets succeeds while Drive backup fails -> state MUST be 'partial', NOT fake 'synced'!
    failWrites = false;
    const partialRes = await mgr.syncNow({ forcePullMerge: true, manual: true });
    assert.equal(partialRes.ok, true);
    assert.equal(partialRes.state, 'partial');
    assert.equal(mgr.driveState, 'error');
    pending = await storage.getPendingSyncCollections();
    assert.equal(pending.length, 0);

    // 3. Soft deletion tombstone pushes & Drive backup succeeds -> state is 'synced' & deleted item stays deleted!
    failDriveUpload = false;
    await storage.remove(COLLECTIONS.TODOS, created.id, { skipActivity: true });
    const tombstonedLocal = await storage.getAll(COLLECTIONS.TODOS, { includeDeleted: true });
    const tomb = tombstonedLocal.find((r) => r.id === created.id);
    assert.equal(tomb.deleted, true);
    assert.ok(tomb.deletedAt);
    const deleteSync = await mgr.syncNow({ manual: true });
    assert.equal(deleteSync.ok, true);
    assert.equal(deleteSync.state, 'synced');
    assert.equal(mgr.driveState, 'ok');
    const activeAfterDelete = await storage.getAll(COLLECTIONS.TODOS);
    assert.equal(activeAfterDelete.length, 1);
    assert.equal(activeAfterDelete[0].id, kept.id);

    // 4. Permanent 403 error does NOT schedule automatic retry timer
    await storage.create(COLLECTIONS.TODOS, { title: 'Permission Test' }, { skipActivity: true });
    globalThis.fetch = async (url) => {
      const sUrl = String(url);
      if (sUrl.includes('/drive/v3/files/sheet_sync_1')) {
        return new Response(JSON.stringify({ id: 'sheet_sync_1', modifiedTime: 't1', trashed: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { message: 'Forbidden on sheet' } }), { status: 403 });
    };
    await mgr.syncNow({ manual: true });
    assert.equal(mgr.state, 'permission_required');
    assert.equal(mgr.retryTimer, null, 'Permanent 403 must NOT schedule background retry timer');

    mgr.clearRetryTimer();
  } finally {
    globalThis.fetch = origFetch;
    Object.assign(idb, origMethods);
    googleAuth.accessToken = null;
    googleAuth.tokenExpiresAt = 0;
  }
});

test('Sync pill markup, icon helpers, and profile chrome contract remain intact', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const iconsJs = fs.readFileSync(new URL('../js/ui/icons.js', import.meta.url), 'utf8');
  const avatarsJs = fs.readFileSync(new URL('../js/ui/avatars.js', import.meta.url), 'utf8');

  assert.ok(html.includes('id="sync-status-btn"'));
  assert.ok(html.includes('id="sync-status-icon"'));
  assert.ok(html.includes('id="sync-status-label"'));
  assert.ok(html.includes('id="sync-pending-badge"'));
  assert.ok(iconsJs.includes('wifiOff:'));
  assert.ok(iconsJs.includes('alertCircle:'));
  assert.ok(avatarsJs.includes('permissionRequired'));
  assert.ok(avatarsJs.includes('reconnectRequired'));
});
