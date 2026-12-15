/**
 * Google Identity Services (GIS) OAuth 2.0 Manager.
 * - Uses minimum required scopes (drive.file + openid email profile)
 * - Keeps access token strictly in memory (never in LocalStorage, never logged)
 * - Handles token expiration, account display, sign-out, and reconnect
 */
import { APP_CONFIG, getEffectiveGoogleClientId, isGoogleClientConfigured } from '../config.js';
import { idb } from '../database/indexeddb.js';
import { fetchWithTimeout } from '../cloud/sync-errors.js';
import { isNativePlatform } from '../platform/native-bridge.js';
import { showToast } from '../ui/toast.js';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

class GoogleAuthService {
  constructor() {
    this.accessToken = null; // In-memory only
    this.tokenExpiresAt = 0;
    this.user = null;
    this.reconnectRequired = false;
    this.permissionRequired = false;
    this.missingScopes = [];
    this.lastAuthError = null;
    this.tokenClient = null;
    this.tokenClientKey = '';
    this.gisLoaded = false;
    this.gisLoadPromise = null;
    this.pendingAuthPromise = null;
    this.pendingResolve = null;
    this.pendingReject = null;
  }

  async init() {
    const savedProfile = await idb.get('sync_meta', 'google_user');
    if (savedProfile && savedProfile.email) {
      this.user = savedProfile;
      // Token is not persisted in localStorage; user needs to reconnect if session restarted
      this.reconnectRequired = true;
    }
    this.emitAuthChange();
    this.updateAuthUI();
  }

  isSignedIn() {
    return Boolean(
      this.accessToken &&
      !this.permissionRequired &&
      Date.now() < this.tokenExpiresAt - 15000
    );
  }

  hasConnectedAccount() {
    return Boolean(this.user?.email);
  }

  getAccessToken() {
    if (!this.accessToken || this.permissionRequired) return null;
    if (Date.now() >= this.tokenExpiresAt - 10000) {
      this.handleTokenExpired();
      return null;
    }
    return this.accessToken;
  }

  handleTokenExpired() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.permissionRequired = false;
    if (this.user?.email) {
      this.reconnectRequired = true;
    }
    this.emitAuthChange();
    this.updateAuthUI();
  }

  handlePermissionError(message = '') {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.permissionRequired = true;
    this.reconnectRequired = false;
    this.missingScopes = [DRIVE_FILE_SCOPE];
    this.lastAuthError = message || 'Google Drive permission is required to synchronize.';
    this.emitAuthChange();
    this.updateAuthUI();
  }

  hasGrantedRequiredScopes(response) {
    if (!response) return false;
    if (window.google?.accounts?.oauth2?.hasGrantedAllScopes) {
      try {
        return Boolean(window.google.accounts.oauth2.hasGrantedAllScopes(response, DRIVE_FILE_SCOPE));
      } catch {
        // Fallback to response.scope string check
      }
    }
    if (typeof response.scope === 'string' && response.scope.trim()) {
      const granted = response.scope.trim().split(/\s+/);
      return granted.includes(DRIVE_FILE_SCOPE);
    }
    return true;
  }

  async loadGisScript() {
    if (window.google?.accounts?.oauth2) {
      this.gisLoaded = true;
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const offlineErr = new Error('Internet connection is required to sign in with Google.');
      offlineErr.code = 'OFFLINE';
      throw offlineErr;
    }
    if (this.gisLoadPromise) return this.gisLoadPromise;

    this.gisLoadPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing && existing.dataset.gisStatus === 'error') {
        existing.remove();
      }

      const targetScript = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`) || (() => {
        const script = document.createElement('script');
        script.src = GIS_SCRIPT_URL;
        script.async = true;
        script.defer = true;
        script.dataset.gisStatus = 'loading';
        document.head.appendChild(script);
        return script;
      })();

      if (window.google?.accounts?.oauth2) {
        targetScript.dataset.gisStatus = 'loaded';
        this.gisLoaded = true;
        resolve();
        return;
      }

      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        targetScript.removeEventListener('load', onLoad);
        targetScript.removeEventListener('error', onError);
      };

      const fail = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        this.gisLoaded = false;
        this.gisLoadPromise = null;
        reject(err);
      };

      const onLoad = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (window.google?.accounts?.oauth2) {
          targetScript.dataset.gisStatus = 'loaded';
          this.gisLoaded = true;
          resolve();
        } else {
          targetScript.dataset.gisStatus = 'error';
          this.gisLoadPromise = null;
          reject(new Error('Google Identity Services script loaded, but OAuth client API is unavailable.'));
        }
      };

      const onError = () => {
        targetScript.dataset.gisStatus = 'error';
        fail(new Error('Could not load Google Identity Services script. Check network or content blockers.'));
      };

      const timer = setTimeout(() => {
        targetScript.dataset.gisStatus = 'error';
        const timeoutErr = new Error('Timed out loading Google Sign-In. Please check your connection and try again.');
        timeoutErr.code = 'TIMEOUT';
        fail(timeoutErr);
      }, 12000);

      targetScript.addEventListener('load', onLoad, { once: true });
      targetScript.addEventListener('error', onError, { once: true });
    });

    return this.gisLoadPromise;
  }

  ensureTokenClient() {
    const clientId = getEffectiveGoogleClientId();
    if (!isGoogleClientConfigured()) {
      throw new Error(
        'Google OAuth Client ID is not configured. Configure it in Settings -> Account or js/config.js.'
      );
    }
    const configKey = `${clientId}::${APP_CONFIG.GOOGLE_SCOPES}`;
    if (this.tokenClient && this.tokenClientKey === configKey) return;

    this.tokenClientKey = configKey;
    this.tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: APP_CONFIG.GOOGLE_SCOPES,
      callback: async (response) => {
        const resFn = this.pendingResolve;
        const rejFn = this.pendingReject;
        this.pendingResolve = null;
        this.pendingReject = null;

        if (!response || response.error) {
          let msg = response?.error_description || response?.error || 'Google authorization failed.';
          let code = String(response?.error || 'AUTH_ERROR').toUpperCase();
          let status = 401;
          if (response?.error === 'access_denied') {
            status = 403;
            code = 'ACCESS_DENIED';
            msg = 'Access denied. If your OAuth app is in Testing mode, verify Test Users in Google Cloud Console and grant requested permissions.';
          } else if (response?.error === 'interaction_required' || response?.error === 'login_required' || response?.error === 'consent_required') {
            code = 'INTERACTION_REQUIRED';
            msg = 'Google requires an interactive sign-in confirmation. Click Reconnect Google to continue.';
          }
          this.lastAuthError = msg;
          if (this.user?.email) this.reconnectRequired = true;
          this.emitAuthChange();
          this.updateAuthUI();
          const err = new Error(msg);
          err.code = code;
          err.status = status;
          if (rejFn) rejFn(err);
          return;
        }

        if (!this.hasGrantedRequiredScopes(response)) {
          this.accessToken = null;
          this.tokenExpiresAt = 0;
          this.permissionRequired = true;
          this.reconnectRequired = false;
          this.missingScopes = [DRIVE_FILE_SCOPE];
          const scopeErr = new Error(
            'Google Drive file permission (drive.file) was not granted. Please allow Drive & Sheets access to synchronize.'
          );
          scopeErr.code = 'SCOPE_MISSING';
          scopeErr.status = 403;
          this.lastAuthError = scopeErr.message;
          this.emitAuthChange();
          this.updateAuthUI();
          if (rejFn) rejFn(scopeErr);
          return;
        }

        this.accessToken = response.access_token;
        const expiresIn = Number(response.expires_in || 3599);
        this.tokenExpiresAt = Date.now() + expiresIn * 1000;
        this.reconnectRequired = false;
        this.permissionRequired = false;
        this.missingScopes = [];
        this.lastAuthError = null;

        try {
          await this.fetchUserProfile();
          this.emitAuthChange();
          this.updateAuthUI();
          if (resFn) resFn(this.user);
        } catch (err) {
          this.lastAuthError = err?.message || 'Failed to load profile.';
          if (rejFn) rejFn(err);
        }
      },
      error_callback: (err) => {
        const rejFn = this.pendingReject;
        this.pendingResolve = null;
        this.pendingReject = null;

        let msg = err?.message || err?.type || 'Google sign-in popup closed or blocked.';
        let code = 'POPUP_BLOCKED';
        if (err?.type === 'popup_failed_to_open') {
          if (isNativePlatform()) {
            code = 'NATIVE_WEBVIEW_OAUTH';
            msg =
              'Google OAuth popups are blocked in embedded Android WebViews (disallowed_useragent). Local data remains safe; open Personal PA in Chrome/PWA on Android for Google Sync or use JSON Export/Import.';
          } else {
            msg = 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
          }
        } else if (err?.type === 'popup_closed') {
          code = 'POPUP_CLOSED';
          msg = 'Sign-in popup was closed before completing authorization.';
        }
        this.lastAuthError = msg;
        if (this.user?.email) this.reconnectRequired = true;
        this.emitAuthChange();
        this.updateAuthUI();
        const errorObj = new Error(msg);
        errorObj.code = code;
        if (rejFn) rejFn(errorObj);
      },
    });
  }

  async signIn({ prompt = 'select_account', hint = '' } = {}) {
    if (this.pendingAuthPromise) {
      return this.pendingAuthPromise;
    }

    const task = (async () => {
      await this.loadGisScript();
      this.ensureTokenClient();
      return new Promise((resolve, reject) => {
        this.pendingResolve = resolve;
        this.pendingReject = reject;
        const reqOpts = { prompt };
        if (hint && prompt === '') {
          reqOpts.login_hint = hint;
        } else if (this.user?.email && prompt === 'consent') {
          reqOpts.login_hint = this.user.email;
        }
        try {
          this.tokenClient.requestAccessToken(reqOpts);
        } catch (err) {
          this.pendingResolve = null;
          this.pendingReject = null;
          if (isNativePlatform()) {
            err.code = 'NATIVE_WEBVIEW_OAUTH';
          }
          reject(err);
        }
      });
    })();

    this.pendingAuthPromise = task;
    try {
      return await task;
    } finally {
      this.pendingAuthPromise = null;
    }
  }

  async reconnect({ forceConsent = false } = {}) {
    const prompt = forceConsent || this.permissionRequired
      ? 'consent'
      : (this.user?.email ? '' : 'select_account');
    try {
      return await this.signIn({ prompt, hint: this.user?.email || '' });
    } catch (err) {
      // If silent prompt='' requires interactive consent or login, retry once with select_account if not a native WebView / popup block
      if (prompt === '' && err?.code === 'INTERACTION_REQUIRED') {
        return this.signIn({ prompt: 'select_account', hint: this.user?.email || '' });
      }
      throw err;
    }
  }

  async fetchUserProfile() {
    if (!this.accessToken) return null;
    const res = await fetchWithTimeout(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      { headers: { Authorization: `Bearer ${this.accessToken}` } },
      12000
    );
    if (res.status === 401) {
      this.handleTokenExpired();
      const err = new Error('Google session expired while fetching profile.');
      err.status = 401;
      err.code = 'TOKEN_EXPIRED';
      throw err;
    }
    if (!res.ok) {
      const err = new Error('Authorized, but failed to fetch Google profile details.');
      err.status = res.status;
      throw err;
    }
    const info = await res.json();
    this.user = {
      id: 'google_user',
      sub: info.sub || '',
      name: info.name || info.email || 'Google User',
      email: info.email || '',
      picture: info.picture || '',
      updatedAt: new Date().toISOString(),
    };
    await idb.put('sync_meta', this.user);
    return this.user;
  }

  async signOut() {
    const token = this.accessToken;
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.reconnectRequired = false;
    this.permissionRequired = false;
    this.missingScopes = [];
    this.lastAuthError = null;
    this.user = null;
    await idb.delete('sync_meta', 'google_user');

    if (token && window.google?.accounts?.oauth2?.revoke) {
      try {
        await new Promise((res) => window.google.accounts.oauth2.revoke(token, res));
      } catch {
        // ignore revocation errors on sign out
      }
    }
    this.emitAuthChange();
    this.updateAuthUI();
    showToast({ title: 'Signed out', message: 'Google account disconnected. Local data remains available.', type: 'info' });
  }

  emitAuthChange() {
    window.dispatchEvent(
      new CustomEvent('auth:changed', {
        detail: {
          signedIn: this.isSignedIn(),
          reconnectRequired: this.reconnectRequired,
          permissionRequired: this.permissionRequired,
          missingScopes: this.missingScopes,
          user: this.user,
        },
      })
    );
  }

  updateAuthUI() {
    const authState = {
      reconnectRequired: this.reconnectRequired,
      permissionRequired: this.permissionRequired,
    };
    import('../ui/avatars.js')
      .then(({ syncProfileChrome }) => syncProfileChrome(this.user, authState))
      .catch(() => {
        const sbName = document.getElementById('sidebar-user-name');
        const sbEmail = document.getElementById('sidebar-user-email');
        const tbLabel = document.getElementById('topbar-account-label');
        if (this.user?.email) {
          if (sbName) sbName.textContent = this.user.name || 'Google Account';
          const statusSuffix = this.permissionRequired
            ? ' (Permission Needed)'
            : this.reconnectRequired
            ? ' (Reconnect)'
            : '';
          if (sbEmail) sbEmail.textContent = `${this.user.email}${statusSuffix}`;
          if (tbLabel) {
            tbLabel.textContent = this.permissionRequired
              ? 'Grant Access'
              : this.isSignedIn()
              ? (this.user.name?.split(' ')[0] || 'Connected')
              : 'Reconnect';
          }
        } else {
          if (sbName) sbName.textContent = 'Local Workspace';
          if (sbEmail) sbEmail.textContent = 'Not signed in';
          if (tbLabel) tbLabel.textContent = 'Profile';
        }
      });
  }
}

export const googleAuth = new GoogleAuthService();
