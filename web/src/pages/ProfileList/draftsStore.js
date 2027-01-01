// Local profile drafts: curve editing does not depend on the
// machine. Drafts live in this browser's localStorage, can be
// created/edited/AI-generated offline, exported as JSON, and
// synced to the machine (req:profiles:save) once connected.
// A draft profile never carries a machine id or selection state,
// so syncing always creates a new machine profile.

import { safeStorage } from '../../utils/safeStorage.js';
export const PROFILE_DRAFTS_STORAGE_KEY = 'gaggimate.profileDrafts.v1';
// Local "current" draft: chosen offline, shown on the home
// dashboard as the pending profile. It is NOT the machine's
// selected profile and cannot brew until synced + selected.
export const LOCAL_CURRENT_DRAFT_KEY = 'gaggimate.localCurrentDraft.v1';

export function newDraftId() {
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function stripMachineFields(profile) {
  if (!profile || typeof profile !== 'object') return null;
  const { id, selected, image, ...rest } = profile;
  if (typeof rest.label !== 'string' || !rest.label.trim()) return null;
  return {
    ...rest,
    label: rest.label.trim().slice(0, 60),
    phases: Array.isArray(rest.phases) ? rest.phases : [],
  };
}

function validProfileId(id) {
  return (typeof id === 'string' && id.trim() !== '') || (typeof id === 'number' && Number.isFinite(id));
}

function validMachineKey(key) {
  return typeof key === 'string' && key.trim() !== '';
}

function sanitizeDraft(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const profile = stripMachineFields(raw.profile);
  if (!profile) return null;
  const draft = {
    draftId: typeof raw.draftId === 'string' && raw.draftId ? raw.draftId : newDraftId(),
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    profile,
  };
  // Marks a draft whose machine save already succeeded but whose local cleanup
  // failed: syncing again retries the cleanup instead of saving a duplicate.
  if (validProfileId(raw.savedProfileId)) {
    draft.savedProfileId = raw.savedProfileId;
    // The marker is only trustworthy together with the machine it was saved
    // to; a marker without a machine key stays "unknown identity".
    if (validMachineKey(raw.savedMachineKey)) draft.savedMachineKey = raw.savedMachineKey;
  }
  return draft;
}

export function loadDrafts() {
  try {
    const raw = safeStorage.getItem(PROFILE_DRAFTS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return (Array.isArray(parsed) ? parsed : []).map(sanitizeDraft).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveDrafts(drafts) {
  try {
    safeStorage.setItem(
      PROFILE_DRAFTS_STORAGE_KEY,
      JSON.stringify(drafts),
    );
    return true;
  } catch {
    return false;
  }
}

// Insert or replace one draft; returns { drafts, draft, ok }.
export function upsertDraft(profile, draftId) {
  const clean = stripMachineFields(profile);
  if (!clean) return { drafts: loadDrafts(), draft: null, ok: false };
  const draft = {
    draftId: draftId || newDraftId(),
    updatedAt: Date.now(),
    profile: clean,
  };
  const drafts = [draft, ...loadDrafts().filter(d => d.draftId !== draft.draftId)];
  // Read back: only report success when the draft is really in
  // storage (private-mode / partitioned iframes can accept the
  // write call yet drop it).
  const ok =
    saveDrafts(drafts) &&
    loadDrafts().some(d => d.draftId === draft.draftId && d.updatedAt === draft.updatedAt);
  return { drafts: ok ? drafts : loadDrafts(), draft, ok };
}

export function removeDraft(draftId) {
  const drafts = loadDrafts().filter(d => d.draftId !== draftId);
  const ok = saveDrafts(drafts);
  // Only clear the local-current pointer once the deletion stuck.
  if (ok && loadLocalCurrentDraftId() === draftId) setLocalCurrentDraft(null);
  return { drafts, ok };
}

// Records on a draft that its machine save already succeeded (the local
// cleanup failed). The next sync then only retries the cleanup instead of
// sending req:profiles:save again and creating a duplicate machine profile.
export function setDraftSavedProfileId(draftId, profileId, machineKey) {
  if (!validProfileId(profileId)) return { drafts: loadDrafts(), ok: false };
  const key = validMachineKey(machineKey) ? machineKey : undefined;
  const drafts = loadDrafts().map(d =>
    d.draftId === draftId ? { ...d, savedProfileId: profileId, savedMachineKey: key } : d,
  );
  const ok =
    saveDrafts(drafts) &&
    loadDrafts().some(
      d =>
        d.draftId === draftId &&
        d.savedProfileId === profileId &&
        d.savedMachineKey === key,
    );
  return { drafts: ok ? drafts : loadDrafts(), ok };
}

export function findDraft(draftId) {
  return loadDrafts().find(d => d.draftId === draftId) ?? null;
}

export function loadLocalCurrentDraftId() {
  try {
    const id = safeStorage.getItem(LOCAL_CURRENT_DRAFT_KEY);
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

// Returns true only when the choice is really persisted (read back).
export function setLocalCurrentDraft(draftId) {
  try {
    if (draftId) safeStorage.setItem(LOCAL_CURRENT_DRAFT_KEY, draftId);
    else safeStorage.removeItem(LOCAL_CURRENT_DRAFT_KEY);
    return loadLocalCurrentDraftId() === (draftId ?? null);
  } catch {
    return false;
  }
}

// The locally-current draft, or null. A stale id (draft deleted in
// another tab) is cleared instead of haunting the dashboard.
export function getLocalCurrentDraft() {
  const id = loadLocalCurrentDraftId();
  if (!id) return null;
  const draft = findDraft(id);
  if (!draft) setLocalCurrentDraft(null);
  return draft;
}
