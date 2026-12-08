/**
 * Low-level Google Drive API v3 REST Client.
 * Operates strictly within drive.file scope using OAuth Bearer token.
 */
import { googleAuth } from '../auth/google-auth.js';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3/files';

export class DriveApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.code = code;
  }
}

async function driveFetch(url, options = {}) {
  const token = googleAuth.getAccessToken();
  if (!token) {
    throw new DriveApiError('Google authentication required.', 401, 'AUTH_REQUIRED');
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...options, headers });

  if (response.status === 401) {
    googleAuth.handleTokenExpired();
    throw new DriveApiError('Google session expired. Please reconnect.', 401, 'TOKEN_EXPIRED');
  }

  if (!response.ok) {
    let errMsg = `Drive API error (${response.status})`;
    try {
      const payload = await response.json();
      errMsg = payload?.error?.message || errMsg;
    } catch {
      // ignore non-json error body
    }
    throw new DriveApiError(errMsg, response.status, 'DRIVE_HTTP_ERROR');
  }

  return response;
}

export async function listFiles({ query, fields = 'files(id,name,mimeType,modifiedTime,headRevisionId,parents)' }) {
  const params = new URLSearchParams({
    q: query,
    fields,
    spaces: 'drive',
    pageSize: '100',
  });
  const res = await driveFetch(`${DRIVE_API_BASE}?${params.toString()}`);
  const data = await res.json();
  return data.files || [];
}

export async function createFolder(name, parentId = null) {
  const metadata = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) metadata.parents = [parentId];

  const res = await driveFetch(`${DRIVE_API_BASE}?fields=id,name,mimeType,modifiedTime`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  return res.json();
}

export async function getFileMetadata(fileId) {
  const params = new URLSearchParams({
    fields: 'id,name,modifiedTime,headRevisionId,trashed,size',
  });
  const res = await driveFetch(`${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?${params.toString()}`);
  return res.json();
}

export async function downloadJsonFile(fileId) {
  const res = await driveFetch(`${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?alt=media`);
  return res.json();
}

function buildMultipartBody(metadata, jsonContent, boundary) {
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;
  return (
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(jsonContent, null, 2) +
    closeDelimiter
  );
}

export async function createJsonFile({ name, parentId, content }) {
  const boundary = `ppa_boundary_${Date.now().toString(36)}`;
  const metadata = {
    name,
    mimeType: 'application/json',
    parents: parentId ? [parentId] : undefined,
  };
  const body = buildMultipartBody(metadata, content, boundary);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}?uploadType=multipart&fields=id,name,modifiedTime,headRevisionId`,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  return res.json();
}

export async function updateJsonFile(fileId, content) {
  const boundary = `ppa_boundary_${Date.now().toString(36)}`;
  const metadata = {
    mimeType: 'application/json',
  };
  const body = buildMultipartBody(metadata, content, boundary);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,modifiedTime,headRevisionId`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  return res.json();
}

export async function deleteDriveFile(fileId) {
  await driveFetch(`${DRIVE_API_BASE}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
  return true;
}
