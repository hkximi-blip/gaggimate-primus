// Profile groups are frontend-local only: the machine profile format
// has no group field, so grouping lives in this browser's localStorage
// (profile id -> group id) and never syncs with the machine. Moving to
// another browser/device means regrouping there.
import { safeStorage } from '../../utils/safeStorage.js';
export const PROFILE_GROUPS_STORAGE_KEY = 'gaggimate.profileGroups.v1';

const EMPTY_STATE = { groups: [], assignments: {} };

export function newGroupId() {
  return `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeGroup(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newGroupId(),
    name: name.slice(0, 24),
  };
}

export function sanitizeGroupsState(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATE };
  const groups = [];
  const seenNames = new Set();
  for (const group of Array.isArray(raw.groups) ? raw.groups.map(sanitizeGroup) : []) {
    if (!group || seenNames.has(group.name)) continue;
    seenNames.add(group.name);
    groups.push(group);
  }
  const groupIds = new Set(groups.map(g => g.id));
  const assignments = {};
  if (raw.assignments && typeof raw.assignments === 'object') {
    for (const [profileId, groupId] of Object.entries(raw.assignments)) {
      if (typeof profileId === 'string' && profileId && groupIds.has(groupId)) {
        assignments[profileId] = groupId;
      }
    }
  }
  return { groups, assignments };
}

export function loadGroupsState() {
  try {
    const raw = safeStorage.getItem(PROFILE_GROUPS_STORAGE_KEY);
    return raw ? sanitizeGroupsState(JSON.parse(raw)) : { ...EMPTY_STATE };
  } catch {
    return { ...EMPTY_STATE };
  }
}

export function saveGroupsState(state) {
  try {
    const storage = safeStorage;
    if (!storage) return false;
    storage.setItem(PROFILE_GROUPS_STORAGE_KEY, JSON.stringify(sanitizeGroupsState(state)));
    return true;
  } catch {
    return false;
  }
}
