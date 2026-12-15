/**
 * Low-level Google Drive API v3 REST Client.
 * Operates strictly within drive.file scope using OAuth Bearer token.
 */
import { googleAuth } from '../auth/google-auth.js';
import { fetchWithTimeout, parseRetryAfterMs } from './sync-errors.js';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3/files';

export class DriveApiError extends Error {
  constructor(message, status = 0, code = '', retryAfterMs = 0) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export function escapeDriveQueryValue(value = '') {
  return String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFetch(url, options = {}) {
  const token = googleAuth.getAccessToken();
  if (!token) {
    throw new DriveApiError('Google authentication required.', 401, 'AUTH_REQUIRED');
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetchWithTimeout(
    url,
    { ...options, headers },
    options.timeoutMs || 20000
  );

  if (response.status === 401) {
    googleAuth.handleTokenExpired();
    throw new DriveApiError('Google session expired. Please reconnect.', 401, 'TOKEN_EXPIRED');
  }

  if (!response.ok) {
    const retryAfterMs = parseRetryAfterMs(response.headers);
    let errMsg = `Drive API error (${response.status})`;
    let errReason = '';
    try {
      const payload = await response.json();
      errMsg = payload?.error?.message || errMsg;
      errReason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || '';
    } catch {
      // ignore non-json error body
    }
    const lower = `${errMsg} ${errReason}`.toLowerCase();
    let code = 'DRIVE_HTTP_ERROR';
    if (response.status === 403) {
      if (lower.includes('insufficient') && (lower.includes('scope') || lower.includes('permission'))) {
        code = 'INSUFFICIENT_SCOPE';
        googleAuth.handlePermissionError(errMsg);
      } else if (lower.includes('disabled') || lower.includes('not been used')) {
        code = 'API_DISABLED';
        errMsg = 'Google Drive API is not enabled in the configured Google Cloud project.';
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
    throw new DriveApiError(errMsg, response.status, code, retryAfterMs);
  }

  return response;
}

export async function listFiles({
  query,
  fields = 'files(id,name,mimeType,modifiedTime,createdTime,headRevisionId,parents)',
  orderBy = '',
  maxPages = 5,
}) {
  const allFiles = [];
  let pageToken = '';
  let page = 0;

  do {
    const params = new URLSearchParams({
      q: query,
      fields: fields.includes('nextPageToken') ? fields : `${fields},nextPageToken`,
      spaces: 'drive',
      pageSize: '100',
    });
    if (orderBy) params.set('orderBy', orderBy);
    if (pageToken) params.set('pageToken', pageToken);

    const res = await driveFetch(`${DRIVE_API_BASE}?${params.toString()}`);
    const data = await res.json();
    if (Array.isArray(data?.files)) {
      allFiles.push(...data.files);
    }
    pageToken = data?.nextPageToken || '';
    page += 1;
  } while (pageToken && page < maxPages);

  return allFiles;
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
  const boundary = `ppa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = {
    name,
    mimeType: 'application/json',
    parents: parentId ? [parentId] : undefined,
  };
  const body = buildMultipartBody(metadata, content, boundary);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}?uploadType=multipart&fields=id,name,modifiedTime,headRevisionId,size`,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const uploaded = await res.json();
  if (!uploaded?.id) {
    throw new DriveApiError('Drive upload succeeded without returning a verified file ID.', 502, 'INCOMPLETE_UPLOAD');
  }
  return uploaded;
}

export async function updateJsonFile(fileId, content) {
  const boundary = `ppa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = {
    mimeType: 'application/json',
  };
  const body = buildMultipartBody(metadata, content, boundary);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,modifiedTime,headRevisionId,size`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const updated = await res.json();
  if (!updated?.id) {
    throw new DriveApiError('Drive backup update did not return a verified file ID.', 502, 'INCOMPLETE_UPLOAD');
  }
  return updated;
}

export async function deleteDriveFile(fileId) {
  await driveFetch(`${DRIVE_API_BASE}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
  return true;
}
