/**
 * Google Identity Services (GIS) OAuth 2.0 Manager.
 * - Uses minimum required scopes (drive.file + openid email profile)
 * - Keeps access token strictly in memory (never in LocalStorage, never logged)
 * - Handles token expiration, account display, sign-out, and reconnect
 */
import { APP_CONFIG, getEffectiveGoogleClientId, isGoogleClientConfigured } from '../config.js';
import { idb } from '../database/indexeddb.js';
import { showToast } from '../ui/toast.js';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

class GoogleAuthService {
  constructor() {
    this.accessToken = null; // In-memory only
    this.tokenExpiresAt = 0;
    this.user = null;
    this.reconnectRequired = false;
    this.tokenClient = null;
    this.gisLoaded = false;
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
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt - 15000);
  }

  hasConnectedAccount() {
    return Boolean(this.user?.email);
  }

  getAccessToken() {
    if (!this.accessToken) return null;
    if (Date.now() >= this.tokenExpiresAt - 10000) {
      this.handleTokenExpired();
      return null;
    }
    return this.accessToken;
  }

  handleTokenExpired() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    if (this.user?.email) {
      this.reconnectRequired = true;
    }
    this.emitAuthChange();
    this.updateAuthUI();
  }

  async loadGisScript() {
    if (this.gisLoaded && window.google?.accounts?.oauth2) return;
    if (!navigator.onLine) {
      throw new Error('Internet connection is required to sign in with Google.');
    }
    await new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing) {
        if (window.google?.accounts?.oauth2) {
          this.gisLoaded = true;
          resolve();
          return;
        }
        existing.addEventListener('load', () => {
          this.gisLoaded = true;
          resolve();
        });
        existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services.')));
        return;
      }

      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => {
        this.gisLoaded = true;
        resolve();
      };
      script.onerror = () => reject(new Error('Could not load Google Identity Services script.'));
      document.head.appendChild(script);
    });
  }

  ensureTokenClient() {
    const clientId = getEffectiveGoogleClientId();
    if (!isGoogleClientConfigured()) {
      throw new Error(
        'Google OAuth Client ID is not configured. Configure it in Settings -> Account or js/config.js.'
      );
    }
    this.tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: APP_CONFIG.GOOGLE_SCOPES,
      callback: async (response) => {
        if (response.error) {
          let msg = response.error_description || response.error || 'Google authorization failed.';
          if (response.error === 'access_denied') {
            msg = 'Access denied. If your OAuth app is in Testing mode, add your Google email under OAuth Consent Screen -> Test Users.';
          }
          const err = new Error(msg);
          if (this.pendingReject) this.pendingReject(err);
          this.pendingResolve = null;
          this.pendingReject = null;
          return;
        }
        this.accessToken = response.access_token;
        const expiresIn = Number(response.expires_in || 3599);
        this.tokenExpiresAt = Date.now() + expiresIn * 1000;
        this.reconnectRequired = false;

        try {
          await this.fetchUserProfile();
          this.emitAuthChange();
          this.updateAuthUI();
          if (this.pendingResolve) this.pendingResolve(this.user);
        } catch (err) {
          if (this.pendingReject) this.pendingReject(err);
        } finally {
          this.pendingResolve = null;
          this.pendingReject = null;
        }
      },
      error_callback: (err) => {
        let msg = err?.message || err?.type || 'Google sign-in popup closed or blocked.';
        if (err?.type === 'popup_failed_to_open') {
          msg = 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
        } else if (err?.type === 'popup_closed') {
          msg = 'Sign-in popup was closed before completing authorization.';
        }
        const errorObj = new Error(msg);
        if (this.pendingReject) this.pendingReject(errorObj);
        this.pendingResolve = null;
        this.pendingReject = null;
      },
    });
  }

  async signIn({ prompt = 'select_account' } = {}) {
    await this.loadGisScript();
    this.ensureTokenClient();
    return new Promise((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
      this.tokenClient.requestAccessToken({ prompt });
    });
  }

  async reconnect() {
    return this.signIn({ prompt: this.user?.email ? '' : 'select_account' });
  }

  async fetchUserProfile() {
    if (!this.accessToken) return null;
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!res.ok) {
      throw new Error('Authorized, but failed to fetch Google profile details.');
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
          user: this.user,
        },
      })
    );
  }

  updateAuthUI() {
    const sbAvatar = document.getElementById('sidebar-user-avatar');
    const sbName = document.getElementById('sidebar-user-name');
    const sbEmail = document.getElementById('sidebar-user-email');
    const tbAvatar = document.getElementById('topbar-account-avatar');
    const tbLabel = document.getElementById('topbar-account-label');

    if (this.user?.email) {
      const initials = (this.user.name || this.user.email).slice(0, 2).toUpperCase();
      if (sbName) sbName.textContent = this.user.name || 'Google Account';
      if (sbEmail) sbEmail.textContent = this.reconnectRequired ? `${this.user.email} (Reconnect)` : this.user.email;

      if (sbAvatar) {
        if (this.user.picture) {
          const img = document.createElement('img');
          img.src = this.user.picture;
          img.alt = this.user.name || 'Profile';
          sbAvatar.replaceChildren(img);
        } else {
          sbAvatar.textContent = initials;
        }
      }
      if (tbAvatar) {
        if (this.user.picture) {
          const img = document.createElement('img');
          img.src = this.user.picture;
          img.alt = this.user.name || 'Profile';
          tbAvatar.replaceChildren(img);
        } else {
          tbAvatar.textContent = initials;
        }
      }
      if (tbLabel) {
        tbLabel.textContent = this.isSignedIn()
          ? (this.user.name?.split(' ')[0] || 'Connected')
          : 'Reconnect';
      }
    } else {
      if (sbName) sbName.textContent = 'Local Workspace';
      if (sbEmail) sbEmail.textContent = 'Not signed in';
      if (sbAvatar) sbAvatar.textContent = 'PA';
      if (tbLabel) tbLabel.textContent = 'Sign In';
    }
  }
}

export const googleAuth = new GoogleAuthService();
