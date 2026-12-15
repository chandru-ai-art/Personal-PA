/**
 * Shared Synchronization Error Classification, Redaction, Timeout & Backoff Helpers.
 * - Translates technical HTTP / OAuth / Network errors into safe, actionable user messages
 * - Redacts OAuth Bearer tokens, query secrets, and URL credentials from logs & diagnostics
 * - Classifies retryable vs permanent failures to prevent futile infinite retry loops
 */

export function redactSensitiveText(input = '') {
  return String(input || '')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:access_token|token|key|secret|code)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\bya29\.[A-Za-z0-9\-._~+/]+/g, '[REDACTED_TOKEN]')
    .replace(/\beyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g, '[REDACTED_JWT]');
}

export function parseRetryAfterMs(headers) {
  if (!headers || typeof headers.get !== 'function') return 0;
  const raw = headers.get('Retry-After');
  if (!raw) return 0;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(120000, Math.max(1000, Math.round(secs * 1000)));
  }
  const ts = Date.parse(raw);
  if (Number.isFinite(ts)) {
    const diff = ts - Date.now();
    return diff > 0 ? Math.min(120000, diff) : 0;
  }
  return 0;
}

export function computeBackoffDelayMs(attempt = 1, retryAfterMs = 0, randomFn = Math.random) {
  const safeAttempt = Math.max(1, Number(attempt) || 1);
  const exp = Math.min(60000, 2000 * Math.pow(2, safeAttempt - 1));
  const rand = typeof randomFn === 'function' ? randomFn() : 0.5;
  const jitter = Math.round(exp * 0.25 * (rand * 2 - 1));
  return Math.max(1000, Number(retryAfterMs) || 0, exp + jitter);
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 20000, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }
  const controller = new AbortController();
  const externalSignal = options.signal;
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(500, timeoutMs));

  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (timedOut || err?.name === 'AbortError') {
      const timeoutErr = new Error('Synchronization request timed out. Your local data remains saved safely.');
      timeoutErr.code = 'TIMEOUT';
      timeoutErr.status = 0;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function classifySyncError(err, { online = typeof navigator === 'undefined' ? true : navigator.onLine !== false } = {}) {
  const status = Number(err?.status || 0);
  const code = String(err?.code || '').toUpperCase();
  const rawMsg = redactSensitiveText(err?.message || '');
  const lower = rawMsg.toLowerCase();

  if (!online || code === 'OFFLINE' || lower.includes('err_internet_disconnected') || (err instanceof TypeError && !online)) {
    return {
      category: 'offline',
      retryable: false,
      targetState: 'offline',
      status: 0,
      code: 'OFFLINE',
      userMessage: 'Your changes are saved on this device. They will sync when the connection returns.',
    };
  }

  if (
    status === 401 ||
    code === 'AUTH_REQUIRED' ||
    code === 'TOKEN_EXPIRED' ||
    code === 'INTERACTION_REQUIRED' ||
    lower.includes('token expired') ||
    lower.includes('invalid credentials') ||
    lower.includes('login_required')
  ) {
    return {
      category: 'auth_expired',
      retryable: false,
      targetState: 'reconnect_required',
      status: status || 401,
      code: code || 'AUTH_REQUIRED',
      userMessage: 'Google authorization has expired. Reconnect your Google account to continue synchronization.',
    };
  }

  if (code === 'NATIVE_WEBVIEW_OAUTH' || lower.includes('disallowed_useragent')) {
    return {
      category: 'native_webview_oauth',
      retryable: false,
      targetState: 'reconnect_required',
      status,
      code: 'NATIVE_WEBVIEW_OAUTH',
      userMessage:
        'Google OAuth popups are restricted in embedded Android WebViews. Your local data remains safe; use Export/Import JSON or open Personal PA in Chrome/PWA for Google OAuth sign-in.',
    };
  }

  if (code === 'POPUP_BLOCKED' || code === 'POPUP_CLOSED' || lower.includes('popup_failed_to_open') || lower.includes('popup was blocked') || lower.includes('popup was closed')) {
    return {
      category: 'popup_blocked',
      retryable: false,
      targetState: 'reconnect_required',
      status,
      code: code || 'POPUP_BLOCKED',
      userMessage: rawMsg || 'Google sign-in window could not complete. Allow popups for this site and try reconnecting.',
    };
  }

  if (
    status === 403 ||
    code === 'INSUFFICIENT_SCOPE' ||
    code === 'SCOPE_MISSING' ||
    code === 'API_DISABLED' ||
    code === 'ACCESS_DENIED' ||
    lower.includes('insufficient authentication scopes') ||
    lower.includes('insufficient permission') ||
    lower.includes('permission') ||
    lower.includes('access_denied')
  ) {
    let userMessage = 'Your Google connection does not have permission to access this spreadsheet or backup folder.';
    if (code === 'INSUFFICIENT_SCOPE' || code === 'SCOPE_MISSING' || lower.includes('scope') || lower.includes('drive.file')) {
      userMessage = 'Google Drive file permission (drive.file) was not granted. Reconnect Google and allow Drive access to synchronize.';
    } else if (code === 'API_DISABLED' || lower.includes('not been used') || lower.includes('disabled')) {
      userMessage = 'Google Sheets or Drive API is not enabled in the configured Google Cloud project.';
    } else if (lower.includes('rate limit') || lower.includes('quota')) {
      return {
        category: 'rate_limited',
        retryable: true,
        targetState: 'error',
        status: 429,
        code: 'RATE_LIMITED',
        retryAfterMs: Number(err?.retryAfterMs || 0),
        userMessage: 'Google API quota limit reached. Synchronization will retry automatically shortly.',
      };
    }
    return {
      category: 'permission_required',
      retryable: false,
      targetState: 'permission_required',
      status: status || 403,
      code: code || 'FORBIDDEN',
      userMessage,
    };
  }

  if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('quota')) {
    return {
      category: 'rate_limited',
      retryable: true,
      targetState: 'error',
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterMs: Number(err?.retryAfterMs || 0),
      userMessage: 'Google API rate limit reached. Synchronization will retry automatically in a moment.',
    };
  }

  if (status === 404) {
    return {
      category: 'resource_not_found',
      retryable: false,
      targetState: 'error',
      status: 404,
      code: code || 'NOT_FOUND',
      userMessage: 'The Google Sheet or Drive folder could not be found. Check your Drive files or reconnect to provision a target.',
    };
  }

  if (status === 400 || code === 'INTEGRITY_ERROR' || lower.includes('integrity check blocked')) {
    return {
      category: 'bad_request',
      retryable: false,
      targetState: 'error',
      status: status || 400,
      code: code || 'BAD_REQUEST',
      userMessage: rawMsg || 'Some local or spreadsheet data did not match the expected structure. Your local data remains safe.',
    };
  }

  if (status >= 500 && status <= 599) {
    return {
      category: 'server_error',
      retryable: true,
      targetState: 'error',
      status,
      code: code || 'SERVER_ERROR',
      retryAfterMs: Number(err?.retryAfterMs || 0),
      userMessage: 'Google services are temporarily unavailable. Your local data remains safe and sync will retry automatically.',
    };
  }

  if (
    code === 'TIMEOUT' ||
    err?.name === 'AbortError' ||
    err?.name === 'TypeError' ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('timed out')
  ) {
    return {
      category: 'timeout',
      retryable: true,
      targetState: 'error',
      status: status || 0,
      code: code || 'NETWORK_TIMEOUT',
      retryAfterMs: 0,
      userMessage: 'Synchronization lost connection or timed out. Your changes are saved locally and will retry automatically.',
    };
  }

  return {
    category: 'unknown_error',
    retryable: false,
    targetState: 'error',
    status,
    code: code || 'SYNC_ERROR',
    userMessage: rawMsg || 'Some records could not be synchronized. Your local data remains safe.',
  };
}

export function sanitizeErrorForDiagnostics(err, context = '') {
  const info = classifySyncError(err);
  return {
    timestamp: new Date().toISOString(),
    context: String(context || 'sync'),
    category: info.category,
    status: info.status || 0,
    code: info.code || '',
    retryable: Boolean(info.retryable),
    message: redactSensitiveText(err?.message || info.userMessage).slice(0, 320),
  };
}
