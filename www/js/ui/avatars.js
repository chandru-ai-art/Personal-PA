/**
 * User Profile & Avatar System (Google photo, Initial fallback, 6 custom SVG presets).
 * Persists custom local profile settings in IndexedDB store `sync_meta` (`id: 'local_profile'`)
 * so Google Sheets sync schema remains untouched.
 */
import { idb } from '../database/indexeddb.js';
import { el } from '../utils/helpers.js';
import { nowIso } from '../utils/dates.js';
import { createIcon } from './icons.js';
import { openModal, closeDialog } from './dialogs.js';
import { showToast } from './toast.js';

const PROFILE_ID = 'local_profile';
const PROFILE_STORAGE_KEY = 'personal_pa_local_profile_v1';

export const AVATAR_PRESETS = [
  { id: 'orbit', label: 'Orbit', src: './assets/avatars/avatar-orbit.svg' },
  { id: 'sprout', label: 'Sprout', src: './assets/avatars/avatar-sprout.svg' },
  { id: 'prism', label: 'Prism', src: './assets/avatars/avatar-prism.svg' },
  { id: 'horizon', label: 'Horizon', src: './assets/avatars/avatar-horizon.svg' },
  { id: 'owl', label: 'Owl', src: './assets/avatars/avatar-owl.svg' },
  { id: 'compass', label: 'Compass', src: './assets/avatars/avatar-compass.svg' },
];

export const DEFAULT_LOCAL_PROFILE = {
  id: PROFILE_ID,
  displayName: '',
  role: 'Personal Workspace',
  avatarType: 'auto', // 'auto' | 'initials' | 'preset' | 'google'
  avatarId: 'orbit',
  updatedAt: '',
};

export function getInitials(name = '', email = '') {
  const cleanName = String(name || '').trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  const cleanEmail = String(email || '').trim();
  if (cleanEmail) {
    return cleanEmail.slice(0, 2).toUpperCase();
  }
  return 'PA';
}

export function getCachedLocalProfile() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_LOCAL_PROFILE, ...JSON.parse(raw), id: PROFILE_ID };
      }
    }
  } catch {
    // ignore storage parse failure
  }
  return { ...DEFAULT_LOCAL_PROFILE };
}

export async function getLocalProfile() {
  try {
    const stored = await idb.get('sync_meta', PROFILE_ID);
    if (stored) {
      const merged = { ...DEFAULT_LOCAL_PROFILE, ...stored, id: PROFILE_ID };
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(merged));
        }
      } catch {
        // ignore quota errors
      }
      return merged;
    }
  } catch {
    // fallback to localStorage cache
  }
  return getCachedLocalProfile();
}

export async function saveLocalProfile(patch = {}) {
  const current = await getLocalProfile();
  const next = {
    ...current,
    ...patch,
    id: PROFILE_ID,
    displayName: String(patch.displayName ?? current.displayName ?? '').trim().slice(0, 48),
    role: String(patch.role ?? current.role ?? 'Personal Workspace').trim().slice(0, 48) || 'Personal Workspace',
    avatarType: ['auto', 'initials', 'preset', 'google'].includes(patch.avatarType ?? current.avatarType)
      ? (patch.avatarType ?? current.avatarType)
      : 'auto',
    avatarId: AVATAR_PRESETS.some((p) => p.id === (patch.avatarId ?? current.avatarId))
      ? (patch.avatarId ?? current.avatarId)
      : 'orbit',
    updatedAt: nowIso(),
  };

  try {
    await idb.put('sync_meta', next);
  } catch (err) {
    console.warn('IndexedDB profile save fallback:', err);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('profile:changed', { detail: next }));
  }
  return next;
}

export function resolveAvatarVisual({ profile = DEFAULT_LOCAL_PROFILE, authUser = null } = {}) {
  const effectiveName = (profile?.displayName || authUser?.name || '').trim() || 'Local Workspace';
  const effectiveEmail = authUser?.email || '';
  const photoUrl = authUser?.picture || '';
  const type = profile?.avatarType || 'auto';
  const preset = AVATAR_PRESETS.find((item) => item.id === profile?.avatarId) || AVATAR_PRESETS[0];

  if (type === 'preset') {
    return { mode: 'image', src: preset.src, alt: effectiveName, initials: getInitials(effectiveName, effectiveEmail) };
  }
  if ((type === 'google' || type === 'auto') && photoUrl) {
    return { mode: 'image', src: photoUrl, alt: effectiveName, initials: getInitials(effectiveName, effectiveEmail) };
  }
  return { mode: 'initials', src: '', alt: effectiveName, initials: getInitials(effectiveName, effectiveEmail) };
}

export function renderAvatarNode({ profile, authUser, size = 36, className = '' } = {}) {
  const resolved = resolveAvatarVisual({ profile, authUser });
  const fontSize = Math.max(11, Math.round(size * 0.36));
  const node = el('span', {
    className: `profile-avatar-node ${className}`.trim(),
    style: `width:${size}px;height:${size}px;font-size:${fontSize}px`,
    title: resolved.alt,
  });

  if (resolved.mode === 'image' && resolved.src) {
    const img = el('img', {
      src: resolved.src,
      alt: `${resolved.alt} avatar`,
      loading: 'lazy',
      decoding: 'async',
    });
    img.addEventListener('error', () => {
      node.textContent = resolved.initials;
    }, { once: true });
    node.appendChild(img);
  } else {
    node.textContent = resolved.initials;
  }
  return node;
}

export async function syncProfileChrome(authUser = null, { reconnectRequired = false, permissionRequired = false } = {}) {
  const profile = await getLocalProfile();
  const displayName = (profile.displayName || authUser?.name || '').trim() || 'Local Workspace';
  const authSuffix = authUser?.email
    ? (permissionRequired ? ' (Permission Needed)' : reconnectRequired ? ' (Reconnect)' : '')
    : '';
  const subtitle = authUser?.email ? `${authUser.email}${authSuffix}` : (profile.role || 'Not signed in');

  const sbAvatar = document.getElementById('sidebar-user-avatar');
  const sbName = document.getElementById('sidebar-user-name');
  const sbEmail = document.getElementById('sidebar-user-email');
  const tbAvatar = document.getElementById('topbar-account-avatar');
  const tbLabel = document.getElementById('topbar-account-label');
  const menuAvatar = document.getElementById('profile-menu-avatar');
  const menuName = document.getElementById('profile-menu-name');
  const menuRole = document.getElementById('profile-menu-role');

  if (sbName) sbName.textContent = displayName;
  if (sbEmail) sbEmail.textContent = subtitle;
  if (tbLabel) {
    tbLabel.textContent = authUser?.email && permissionRequired
      ? 'Grant Access'
      : authUser?.email && reconnectRequired
      ? 'Reconnect'
      : profile.displayName || authUser?.name?.split(' ')[0] || 'Profile';
  }
  if (menuName) menuName.textContent = displayName;
  if (menuRole) menuRole.textContent = authUser?.email ? `${profile.role} · ${subtitle}` : profile.role;

  if (sbAvatar) sbAvatar.replaceChildren(renderAvatarNode({ profile, authUser, size: 32 }));
  if (tbAvatar) tbAvatar.replaceChildren(renderAvatarNode({ profile, authUser, size: 28 }));
  if (menuAvatar) menuAvatar.replaceChildren(renderAvatarNode({ profile, authUser, size: 40 }));

  return { profile, displayName, subtitle };
}

export async function openProfileEditorModal({ authUser = null, onSaved = null } = {}) {
  const profile = await getLocalProfile();
  let selectedType = profile.avatarType || 'auto';
  let selectedId = profile.avatarId || 'orbit';

  const nameInput = el('input', {
    className: 'input',
    type: 'text',
    id: 'profile-display-name',
    maxlength: '48',
    placeholder: authUser?.name || 'Your name (e.g., Alex)',
    value: profile.displayName || authUser?.name || '',
  });
  const roleInput = el('input', {
    className: 'input',
    type: 'text',
    id: 'profile-role-input',
    maxlength: '48',
    placeholder: 'Personal Workspace, Student, Product Lead...',
    value: profile.role || 'Personal Workspace',
  });
  const previewWrap = el('div', { style: 'display:flex;align-items:center;gap:12px' });
  const optionsWrap = el('div', { className: 'avatar-picker-grid' });
  const formError = el('p', { className: 'field-error', hidden: true });

  const refreshPreviewAndOptions = () => {
    const draft = {
      ...profile,
      displayName: nameInput.value.trim(),
      role: roleInput.value.trim() || 'Personal Workspace',
      avatarType: selectedType,
      avatarId: selectedId,
    };
    previewWrap.replaceChildren(
      renderAvatarNode({ profile: draft, authUser, size: 52 }),
      el('div', {}, [
        el('div', { className: 'font-semibold', textContent: draft.displayName || authUser?.name || 'Local Workspace' }),
        el('div', { className: 'text-xs text-secondary', textContent: draft.role }),
      ])
    );

    const cards = [];
    if (authUser?.picture) {
      cards.push(
        el('button', {
          type: 'button',
          className: `avatar-option-card ${selectedType === 'google' || (selectedType === 'auto' && authUser?.picture) ? 'active' : ''}`,
          onClick: () => { selectedType = 'google'; refreshPreviewAndOptions(); },
        }, [
          renderAvatarNode({ profile: { ...draft, avatarType: 'google' }, authUser, size: 36 }),
          el('span', { textContent: 'Google' }),
        ])
      );
    }

    cards.push(
      el('button', {
        type: 'button',
        className: `avatar-option-card ${selectedType === 'initials' || (selectedType === 'auto' && !authUser?.picture) ? 'active' : ''}`,
        onClick: () => { selectedType = 'initials'; refreshPreviewAndOptions(); },
      }, [
        renderAvatarNode({ profile: { ...draft, avatarType: 'initials' }, authUser, size: 36 }),
        el('span', { textContent: 'Initials' }),
      ])
    );

    for (const preset of AVATAR_PRESETS) {
      const active = selectedType === 'preset' && selectedId === preset.id;
      cards.push(
        el('button', {
          type: 'button',
          className: `avatar-option-card ${active ? 'active' : ''}`,
          onClick: () => {
            selectedType = 'preset';
            selectedId = preset.id;
            refreshPreviewAndOptions();
          },
        }, [
          el('img', { src: preset.src, alt: preset.label, width: 36, height: 36 }),
          el('span', { textContent: preset.label }),
        ])
      );
    }
    optionsWrap.replaceChildren(...cards);
  };

  nameInput.addEventListener('input', refreshPreviewAndOptions);
  roleInput.addEventListener('input', refreshPreviewAndOptions);
  refreshPreviewAndOptions();

  const form = el('form', { className: 'form-stack', novalidate: true }, [
    previewWrap,
    el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', for: 'profile-display-name', textContent: 'Display Name' }),
      nameInput,
    ]),
    el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', for: 'profile-role-input', textContent: 'Workspace Label / Role' }),
      roleInput,
    ]),
    el('div', { className: 'form-group' }, [
      el('span', { className: 'form-label', textContent: 'Avatar Style' }),
      optionsWrap,
    ]),
    formError,
  ]);

  const handleSave = async () => {
    const cleanName = nameInput.value.trim();
    if (!cleanName) {
      formError.textContent = 'Please enter a display name.';
      formError.hidden = false;
      nameInput.focus();
      return;
    }
    const saved = await saveLocalProfile({
      displayName: cleanName,
      role: roleInput.value.trim() || 'Personal Workspace',
      avatarType: selectedType,
      avatarId: selectedId,
    });
    await syncProfileChrome(authUser);
    closeDialog();
    showToast({ title: 'Profile updated', message: `Signed in view updated for ${saved.displayName}.`, type: 'success' });
    if (typeof onSaved === 'function') await onSaved(saved);
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await handleSave();
  });

  openModal({
    title: 'Edit Profile & Avatar',
    size: 'md',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-secondary', textContent: 'Cancel', onClick: () => closeDialog() }),
      el('button', { type: 'button', className: 'btn btn-primary', textContent: 'Save Profile', onClick: handleSave }),
    ],
  });
}
