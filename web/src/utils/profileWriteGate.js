// Shared hard-safety gate for every profile write that targets the
// machine. Editor save, draft sync (editor + list), import, AI save and
// duplicate all go through this module so they enforce the same rules:
//   1. structure + numeric ranges + measured-machine pressure cap
//      (validateProfile in ProfileEdit/profileValidation.js)
//   2. actual device capabilities: a closed-loop pressure/flow phase needs a
//      machine that positively reports pressure control. On a machine-bound
//      write, unknown capabilities are NOT treated as "probably fine".
// Taste / feasibility advice (ProfileList/feasibility.js) is shown as
// advice only and is intentionally NOT part of this gate.
//
// Offline paths (saving/editing a local draft, offline import) use
// validateProfile directly: the target machine capability is unknown and
// must not be guessed; it is checked again when the draft is synced.
import { validationSummary, validateProfile } from '../pages/ProfileEdit/profileValidation.js';
import { stripMachineFields } from '../pages/ProfileList/draftsStore.js';

export const UNSUPPORTED_CLOSED_LOOP_MESSAGE =
  '这台机器不支持压力/流速控制，方案含压力/流速阶段，不能写入机器';
export const UNKNOWN_CAPABILITY_CLOSED_LOOP_MESSAGE =
  '未能确认当前机器支持压力/流速控制（未连接或能力未知），含压力/流速阶段的方案不能写入机器';
export const NOT_CONNECTED_MESSAGE = '未连接咖啡机，连接后再试。';
export const UNCONFIRMED_SAVE_MESSAGE = '机器未确认保存结果（缺少方案编号）';
export const SAVED_DRAFT_OTHER_MACHINE_MESSAGE =
  '该草稿之前已同步到另一台机器，或当前机器身份无法确认；草稿保留，本次不会保存或设为当前。请先确认要同步到哪台机器。';
export const SAVED_DRAFT_NOT_ON_MACHINE_MESSAGE =
  '之前同步到这台机器的方案已不存在或无法确认；草稿保留，本次不会保存或设为当前。';
export const SYNC_TARGET_CHANGED_MESSAGE =
  '同步过程中切换了机器或连接已变化；草稿保留，本次不会清理草稿或设为当前。';
export const SYNC_TARGET_CHANGED_AFTER_SAVE_MESSAGE =
  '保存返回时机器或连接已变化；方案可能已保存到原机器，草稿保留，本次不会清理草稿或设为当前。';

function validProfileId(id) {
  return (typeof id === 'string' && id.trim() !== '') || (typeof id === 'number' && Number.isFinite(id));
}

function validMachineKey(key) {
  return typeof key === 'string' && key.trim() !== '';
}

// removeDraft/markSynced return { ok } in the app; a plain void callback that
// returns without throwing counts as done.
function callbackSucceeded(value) {
  if (value && typeof value === 'object' && 'ok' in value) return value.ok === true;
  return true;
}

// Re-check the machine + connection captured when the sync started. A throwing
// or non-true callback counts as "not the same target" (fail safe).
function targetUnchanged(isSameTarget) {
  if (typeof isSameTarget !== 'function') return true;
  try {
    return isSameTarget() === true;
  } catch {
    return false;
  }
}

function targetChangedResult(error, extra = {}) {
  return {
    ok: false,
    blocked: false,
    needsReview: true,
    reason: 'connection-changed',
    requestSent: false,
    error,
    errors: [],
    payload: null,
    response: null,
    draftRemoved: false,
    cleanupFailed: false,
    alreadySynced: false,
    markedSynced: false,
    ...extra,
  };
}

// Capability errors for a profile already shape-checked by validateProfile.
// Used on machine-bound writes only: closed-loop phases are allowed only when
// capabilities.pressure is explicitly true.
export function machineCapabilityErrors(profile, capabilities) {
  if (!profile || typeof profile !== 'object') return [];
  const phases = Array.isArray(profile.phases) ? profile.phases : [];
  // Only valid closed-loop phases (pressure/flow targets) need the capability;
  // a malformed pump object is already reported by validateProfile, so don't
  // stack an extra capability error on top of it.
  const needsClosedLoop = phases.some(phase => {
    const pump = phase && phase.pump;
    return (
      pump &&
      typeof pump === 'object' &&
      (pump.target === 'pressure' || pump.target === 'flow')
    );
  });
  if (!needsClosedLoop) return [];
  if (capabilities && capabilities.pressure === true) return [];
  return [
    {
      phaseIndex: null,
      field: 'capability',
      message: capabilities && capabilities.pressure === false
        ? UNSUPPORTED_CLOSED_LOOP_MESSAGE
        : UNKNOWN_CAPABILITY_CLOSED_LOOP_MESSAGE,
    },
  ];
}

// Hard validation + capability check for a machine-bound write. Returns the
// normalized profile so callers send exactly what was validated (the editor
// edit path keeps the profile id to update the existing machine profile).
export function validateMachineProfileWrite(profile, capabilities) {
  const checked = validateProfile(profile);
  const capabilityErrors = machineCapabilityErrors(checked.profile ?? profile, capabilities);
  const errors = [...checked.errors, ...capabilityErrors];
  return { ok: errors.length === 0, errors, profile: checked.profile };
}

// New-profile machine writes (draft sync, import, AI save, duplicate):
// validate first, then strip machine-owned fields (id / selected / image)
// so the machine always creates a new profile and never overwrites by id.
export function prepareNewMachineProfileWrite(profile, capabilities) {
  const checked = validateMachineProfileWrite(profile, capabilities);
  if (!checked.ok) {
    return { ok: false, errors: checked.errors, payload: null, profile: checked.profile };
  }
  const payload = stripMachineFields(checked.profile);
  if (!payload || !Array.isArray(payload.phases)) {
    return {
      ok: false,
      errors: [{ phaseIndex: null, field: 'profile', message: '方案数据不完整' }],
      payload: null,
      profile: checked.profile,
    };
  }
  return { ok: true, errors: [], payload, profile: checked.profile };
}

// One machine profile save, gated and executed in one pure helper so every
// entry point and the mock tests share exactly the same request behaviour.
//   mode: 'new'  - new profile: strip id/selected/image, never overwrite.
//         'edit' - update an existing machine profile: keep the profile id.
// Returns { ok, blocked, requestSent, error, errors, payload, response }.
export async function requestMachineProfileSave({
  profile,
  capabilities,
  connected,
  request,
  mode = 'new',
}) {
  if (!connected) {
    return {
      ok: false, blocked: true, requestSent: false, error: NOT_CONNECTED_MESSAGE,
      errors: [], payload: null,
    };
  }
  const checked = mode === 'edit'
    ? validateMachineProfileWrite(profile, capabilities)
    : prepareNewMachineProfileWrite(profile, capabilities);
  if (!checked.ok) {
    return {
      ok: false, blocked: true, requestSent: false, error: validationSummary(checked.errors),
      errors: checked.errors, payload: null,
    };
  }
  const payload = mode === 'edit' ? checked.profile : checked.payload;
  if (!payload) {
    return {
      ok: false, blocked: true, requestSent: false, error: '方案数据不完整',
      errors: [], payload: null,
    };
  }
  let response;
  try {
    response = await request({ tp: 'req:profiles:save', profile: payload });
  } catch (error) {
    return {
      ok: false, blocked: false, requestSent: true,
      error: error?.message ?? '机器未连接或拒绝。', errors: [], payload,
    };
  }
  if (response?.error) {
    return {
      ok: false, blocked: false, requestSent: true,
      error: '机器拒绝保存该方案。', errors: [], payload,
    };
  }
  // A save only counts as successful when the machine confirms the profile it
  // created/updated. A malformed or empty response must not look like success
  // (and must not delete a draft that the machine never acknowledged).
  if (!validProfileId(response?.profile?.id)) {
    return {
      ok: false, blocked: false, requestSent: true,
      error: UNCONFIRMED_SAVE_MESSAGE, errors: [], payload,
    };
  }
  return {
    ok: true, blocked: false, requestSent: true, error: '', errors: [],
    payload, response,
  };
}

// Machine "use this profile" request. The firmware reports failures through
// response.error (not a rejected promise), so callers must check it to avoid
// reporting success when the machine actually refused.
export async function requestMachineProfileSelect({ id, request }) {
  if (!validProfileId(id)) {
    return { ok: false, error: '缺少方案编号', response: null };
  }
  try {
    const response = await request({ tp: 'req:profiles:select', id });
    if (response?.error) {
      return { ok: false, error: `机器未设为当前：${response.error}`, response };
    }
    return { ok: true, error: '', response };
  } catch (error) {
    return {
      ok: false,
      error: `机器未设为当前：${error?.message ?? '未连接或拒绝。'}`,
      response: null,
    };
  }
}

// Sync a local draft to the machine: re-validates with the current connection
// and capabilities at send time, and removes the draft ONLY after a successful,
// confirmed save. Failure keeps the draft and never reports success.
//   - removeDraft returns { drafts, ok } in the app; ok:false (or a throw) is a
//     local-cleanup failure AFTER the machine already saved the profile, so the
//     result distinguishes it (cleanupFailed) and keeps the draft.
//   - markSynced records the machine profile id on the draft so the next sync
//     retries only the cleanup instead of saving a duplicate (avoid re-save).
//   - A draft already carrying savedProfileId skips req:profiles:save ONLY when
//     the marker is bound to the SAME reliable machineKey and verifySavedProfile
//     confirms that profile still exists on this machine. Missing/mismatched
//     identity or a missing target keeps the draft, sends nothing, and never
//     auto-selects (needsReview:true), so another machine's same-numbered id is
//     never treated as this draft's profile.
//   - isSameTarget() captures the machine + connection generation at sync start;
//     it is re-checked before requesting/verifying AND after each async step
//     (verify result, save response) and before cleanup. If it turns false, the
//     flow stops: the draft is kept, nothing is cleaned/selected on the new
//     machine, and a save already confirmed on the original machine is only
//     marked against the original machineKey (never re-saved to the new one).
export async function syncDraftToMachineProfile({
  draft,
  connected,
  capabilities,
  request,
  removeDraft,
  markSynced,
  machineKey,
  verifySavedProfile,
  isSameTarget,
}) {
  if (!targetUnchanged(isSameTarget)) {
    return targetChangedResult(SYNC_TARGET_CHANGED_MESSAGE);
  }
  const savedProfileId = draft?.savedProfileId;
  const hasSavedMarker = validProfileId(savedProfileId);
  if (hasSavedMarker) {
    const sameMachine =
      validMachineKey(machineKey) &&
      validMachineKey(draft.savedMachineKey) &&
      draft.savedMachineKey === machineKey;
    if (!sameMachine) {
      return {
        ok: false,
        blocked: false,
        needsReview: true,
        reason: 'machine-mismatch',
        requestSent: false,
        error: SAVED_DRAFT_OTHER_MACHINE_MESSAGE,
        errors: [],
        payload: null,
        response: null,
        draftRemoved: false,
        cleanupFailed: false,
        alreadySynced: false,
        markedSynced: false,
      };
    }
    let verified = false;
    if (typeof verifySavedProfile === 'function') {
      try {
        verified = (await verifySavedProfile(savedProfileId)) === true;
      } catch {
        verified = false;
      }
    }
    // The machine/connection may have changed while the verification request
    // was in flight: verify applied to the OLD target, so clean/select nothing.
    if (!targetUnchanged(isSameTarget)) {
      return targetChangedResult(SYNC_TARGET_CHANGED_MESSAGE);
    }
    if (!verified) {
      return {
        ok: false,
        blocked: false,
        needsReview: true,
        reason: 'not-on-machine',
        requestSent: false,
        error: SAVED_DRAFT_NOT_ON_MACHINE_MESSAGE,
        errors: [],
        payload: null,
        response: null,
        draftRemoved: false,
        cleanupFailed: false,
        alreadySynced: false,
        markedSynced: false,
      };
    }
  }
  const alreadySynced = hasSavedMarker;
  const result = alreadySynced
    ? {
        ok: true,
        blocked: false,
        requestSent: false,
        error: '',
        errors: [],
        payload: null,
        response: { profile: { id: savedProfileId } },
        alreadySynced: true,
      }
    : await requestMachineProfileSave({
        profile: draft?.profile,
        capabilities,
        connected,
        request,
        mode: 'new',
      });
  if (!result.ok) {
    return {
      ...result,
      draftRemoved: false,
      cleanupFailed: false,
      alreadySynced: false,
      markedSynced: false,
      needsReview: false,
    };
  }
  const profileId = result.response?.profile?.id;
  // The save/verify response belongs to the target captured at sync start; if
  // the user switched machine or the link changed while waiting, do NOT clean
  // the draft or let the caller select on the new target. A save confirmed on
  // the original machine is only marked against that original machineKey.
  if (!targetUnchanged(isSameTarget)) {
    let markedSynced = false;
    if (!alreadySynced && typeof markSynced === 'function' && validProfileId(profileId)) {
      try {
        markedSynced = callbackSucceeded(markSynced(draft.draftId, profileId, machineKey));
      } catch {
        markedSynced = false;
      }
    }
    return {
      ...result,
      ok: false,
      blocked: false,
      needsReview: true,
      reason: 'connection-changed',
      error: alreadySynced ? SYNC_TARGET_CHANGED_MESSAGE : SYNC_TARGET_CHANGED_AFTER_SAVE_MESSAGE,
      draftRemoved: false,
      cleanupFailed: false,
      alreadySynced,
      markedSynced,
    };
  }
  let draftRemoved = false;
  const cleanupAttempted = typeof removeDraft === 'function';
  if (cleanupAttempted) {
    try {
      draftRemoved = callbackSucceeded(removeDraft(draft.draftId));
    } catch {
      // Storage may be unavailable; the draft stays on disk for a retry.
      draftRemoved = false;
    }
  }
  const cleanupFailed = cleanupAttempted && !draftRemoved;
  let markedSynced = false;
  if (cleanupFailed && !alreadySynced && typeof markSynced === 'function') {
    try {
      // Persist the machine binding together with the profile id.
      markedSynced = callbackSucceeded(markSynced(draft.draftId, profileId, machineKey));
    } catch {
      markedSynced = false;
    }
  }
  return {
    ...result,
    draftRemoved,
    cleanupFailed,
    alreadySynced,
    markedSynced,
    needsReview: false,
  };
}
