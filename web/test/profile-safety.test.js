// Pure-logic regression tests for profile hard-safety validation,
// the shared machine-write gate, and offline draft/import paths.
// Run: node --test test/profile-safety.test.mjs  (from web/)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PROFILE_LIMITS,
  TARGET_VALUE_LIMITS,
  parseStrictNumber,
  validateProfile,
  validationSummary,
} from '../src/pages/ProfileEdit/profileValidation.js';
import {
  localProfileSpec,
  specToProfile,
  validateProfileSpec,
} from '../src/pages/ProfileList/aiProfile.js';
import {
  PROFILE_DRAFTS_STORAGE_KEY,
  findDraft,
  loadDrafts,
  loadLocalCurrentDraftId,
  removeDraft,
  setDraftSavedProfileId,
  setLocalCurrentDraft,
  upsertDraft,
} from '../src/pages/ProfileList/draftsStore.js';
import { clearPerf, loadPerf, perfPressureCap, savePerf } from '../src/utils/perfStore.js';
import { validateProfileLocally } from '../src/pages/ProfileList/feasibility.js';
import { ensureProfileType, mapGaggiuinoCurve, parseProfile } from '../src/pages/ProfileList/utils.js';
import { safeStorage } from '../src/utils/safeStorage.js';
import {
  NOT_CONNECTED_MESSAGE,
  SAVED_DRAFT_NOT_ON_MACHINE_MESSAGE,
  SAVED_DRAFT_OTHER_MACHINE_MESSAGE,
  SYNC_TARGET_CHANGED_AFTER_SAVE_MESSAGE,
  SYNC_TARGET_CHANGED_MESSAGE,
  UNCONFIRMED_SAVE_MESSAGE,
  UNKNOWN_CAPABILITY_CLOSED_LOOP_MESSAGE,
  machineCapabilityErrors,
  prepareNewMachineProfileWrite,
  requestMachineProfileSave,
  requestMachineProfileSelect,
  syncDraftToMachineProfile,
  validateMachineProfileWrite,
} from '../src/utils/profileWriteGate.js';
import { resolveMachineKey } from '../src/utils/machineIdentity.js';

const MAX_PRESSURE_PUMP = { target: 'pressure', pressure: 9, flow: 0 };

function makeProfile(overrides = {}) {
  return {
    label: '测试方案',
    type: 'pro',
    description: '',
    temperature: 93,
    phases: [
      {
        name: '预浸',
        phase: 'preinfusion',
        valve: 1,
        duration: 5,
        temperature: 0,
        transition: { type: 'instant', duration: 0, adaptive: true },
        pump: 100,
        targets: [],
      },
      {
        name: '主萃',
        phase: 'brew',
        valve: 1,
        duration: 25,
        temperature: 0,
        transition: { type: 'instant', duration: 0, adaptive: true },
        pump: { ...MAX_PRESSURE_PUMP },
        targets: [{ type: 'volumetric', operator: 'gte', value: 36 }],
      },
    ],
    ...overrides,
  };
}

function withPhase(index, patch, overrides = {}) {
  const profile = makeProfile(overrides);
  profile.phases = profile.phases.map((p, i) => (i === index ? { ...p, ...patch } : p));
  return profile;
}

function withPump(index, pump, overrides = {}) {
  return withPhase(index, { pump }, overrides);
}

// ---------------------------------------------------------------------------
// 1. Structure / shape
// ---------------------------------------------------------------------------

test('valid pro profile passes and stays normalized', () => {
  const { ok, errors, profile } = validateProfile(makeProfile());
  assert.equal(ok, true, validationSummary(errors));
  assert.equal(profile.type, 'pro');
  assert.equal(profile.phases.length, 2);
  assert.equal(profile.phases[1].pump.pressure, 9);
});

test('numeric strings are coerced to numbers (firmware would read string as 0)', () => {
  const p = withPump(0, '100', { temperature: '93' });
  p.phases[1].duration = '25';
  p.phases[1].pump.pressure = '9';
  const { ok, errors, profile } = validateProfile(p);
  assert.equal(ok, true, validationSummary(errors));
  assert.equal(profile.temperature, 93);
  assert.equal(profile.phases[0].pump, 100);
  assert.equal(profile.phases[1].duration, 25);
  assert.equal(profile.phases[1].pump.pressure, 9);
});

test('rejects non-object profile, missing/non-string label, empty/non-array phases', () => {
  assert.equal(validateProfile(null).ok, false);
  assert.equal(validateProfile({ ...makeProfile(), label: '   ' }).ok, false);
  assert.equal(validateProfile({ ...makeProfile(), label: 123 }).ok, false);
  assert.equal(validateProfile({ ...makeProfile(), label: ['方案'] }).ok, false);
  assert.equal(validateProfile({ ...makeProfile(), label: true }).ok, false);
  assert.equal(validateProfile({ ...makeProfile(), phases: [] }).ok, false);
  assert.equal(validateProfile({ ...makeProfile(), phases: 'nope' }).ok, false);
  const withNullPhase = makeProfile();
  withNullPhase.phases[0] = null;
  assert.equal(validateProfile(withNullPhase).ok, false);
});

test('rejects unknown profile type', () => {
  assert.equal(validateProfile(makeProfile({ type: 'advanced' })).ok, false);
  assert.equal(validateProfile(makeProfile({ type: undefined })).ok, false);
});

test('rejects invalid phase type / valve / non-string or empty name', () => {
  assert.equal(validateProfile(withPhase(0, { phase: 'soak' })).ok, false);
  assert.equal(validateProfile(withPhase(0, { valve: 2 })).ok, false);
  assert.equal(validateProfile(withPhase(0, { valve: undefined })).ok, true, 'valve defaults to open');
  assert.equal(validateProfile(withPhase(0, { name: 123 })).ok, false);
  assert.equal(validateProfile(withPhase(0, { name: '' })).ok, false);
  assert.equal(validateProfile(withPhase(0, { name: '   ' })).ok, false);
  assert.equal(validateProfile(withPhase(0, { name: undefined })).ok, false);
});

test('strict numeric parsing rejects booleans, arrays, blanks and non-decimal strings', () => {
  for (const bad of [true, false, null, undefined, '', '   ', [], [9], ['9'], {}, 'abc', '0x10', '1e3', NaN, Infinity]) {
    assert.ok(Number.isNaN(parseStrictNumber(bad)), `expected ${JSON.stringify(bad)} to be rejected`);
  }
  assert.equal(parseStrictNumber(9), 9);
  assert.equal(parseStrictNumber(' 9.5 '), 9.5);
  assert.equal(parseStrictNumber('.5'), 0.5);
  assert.equal(parseStrictNumber('-1'), -1);

  // Same strictness on real profile fields.
  assert.equal(validateProfile(makeProfile({ temperature: true })).ok, false);
  assert.equal(validateProfile(withPhase(0, { duration: [] })).ok, false);
  assert.equal(validateProfile(withPhase(0, { duration: [5] })).ok, false);
  assert.equal(validateProfile(withPhase(0, { duration: '  ' })).ok, false);
  assert.equal(validateProfile(withPump(0, true)).ok, false);
  assert.equal(validateProfile(withPump(0, '1e2')).ok, false);
  assert.equal(validateProfile(withPump(1, { target: 'pressure', pressure: true, flow: 0 })).ok, false);
  assert.equal(validateProfile(withPump(1, { target: 'pressure', pressure: [9], flow: 0 })).ok, false);
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'volumetric', operator: 'gte', value: true }] })).ok, false);
  // Explicit numeric strings still normalize (imports/old drafts with "93" etc.).
  assert.equal(validateProfile(makeProfile({ temperature: ' 93 ' })).ok, true);
});

// ---------------------------------------------------------------------------
// 2. Numeric ranges
// ---------------------------------------------------------------------------

test('rejects out-of-range temperature / duration / power', () => {
  assert.equal(validateProfile(makeProfile({ temperature: 10 })).ok, false);
  assert.equal(validateProfile(makeProfile({ temperature: 120 })).ok, false);
  assert.equal(validateProfile(withPhase(0, { duration: 0 })).ok, false);
  assert.equal(validateProfile(withPhase(0, { duration: 121 })).ok, false);
  assert.equal(validateProfile(withPump(0, 101)).ok, false);
  assert.equal(validateProfile(withPump(0, -1)).ok, false);
  assert.equal(validateProfile(withPump(0, 50.5)).ok, false, 'firmware parses pump only as int');
});

test('pump advanced object: target enum, ranges, zero-setpoint, hold sentinel', () => {
  assert.equal(validateProfile(withPump(1, { target: 'power', pressure: 9, flow: 0 })).ok, false);
  assert.equal(validateProfile(withPump(1, { target: 'pressure', pressure: 13, flow: 0 })).ok, false);
  assert.equal(validateProfile(withPump(1, { target: 'pressure', pressure: 0, flow: 0 })).ok, false);
  assert.equal(validateProfile(withPump(1, { target: 'flow', pressure: 0, flow: 0 })).ok, false);
  assert.equal(validateProfile(withPump(1, { target: 'flow', pressure: 0, flow: 11 })).ok, false);
  assert.equal(validateProfile(withPump(1, { target: 'pressure', pressure: -1, flow: 0 })).ok, true);
  assert.equal(validateProfile(withPump(1, { target: 'flow', pressure: 0, flow: -1 })).ok, true);
});

test('rejects out-of-range target values per target type', () => {
  // targetValue: pressure > 12 / flow > 10
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'pressure', operator: 'gte', value: 13 }] })).ok, false);
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'flow', operator: 'lte', value: 16 }] })).ok, false);
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'pressure', operator: 'gte', value: 9 }] })).ok, true);
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'flow', operator: 'lte', value: 3 }] })).ok, true);
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'flow', operator: 'lte', value: 12 }] })).ok, true);
});

test('rejects unknown target type / bad operator / malformed target object', () => {
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'weight', operator: 'gte', value: 36 }] })).ok, false);
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'volumetric', operator: 'gt', value: 36 }] })).ok, false);
  assert.equal(validateProfile(withPhase(1, { targets: [{ type: 'volumetric', operator: 'GTE', value: 36 }] })).ok, false);
  assert.equal(validateProfile(withPhase(1, { targets: [null] })).ok, false);
  assert.equal(validateProfile(withPhase(1, { targets: { type: 'volumetric', value: 36 } })).ok, false);
  // operator omitted defaults to gte
  const r = validateProfile(withPhase(1, { targets: [{ type: 'volumetric', value: 36 }] }));
  assert.equal(r.ok, true);
  assert.equal(r.profile.phases[1].targets[0].operator, 'gte');
});

test('rejects invalid transition type / non-boolean adaptive / bad transition shape', () => {
  assert.equal(validateProfile(withPhase(0, { transition: { type: 'bogus', duration: 0, adaptive: true } })).ok, false);
  assert.equal(validateProfile(withPhase(0, { transition: { type: 'linear', duration: 3, adaptive: 'yes' } })).ok, false);
  assert.equal(validateProfile(withPhase(0, { transition: 'linear' })).ok, false);
  assert.equal(validateProfile(withPhase(0, { transition: { type: 'ease-in-out', duration: 61, adaptive: false } })).ok, false);
  assert.equal(validateProfile(withPhase(0, { transition: { type: 'ease-out', duration: 3, adaptive: false } })).ok, true);
});

// ---------------------------------------------------------------------------
// 3. Measured-machine limit (perfPressureCap)
// ---------------------------------------------------------------------------

test('measured max pressure caps phase pressure setpoints', () => {
  try {
    savePerf({ maxBar: 9.8 });
    assert.equal(perfPressureCap(), 9.3);
    assert.equal(validateProfile(withPump(1, { target: 'pressure', pressure: 9.4, flow: 0 })).ok, false);
    assert.equal(validateProfile(withPump(1, { target: 'pressure', pressure: 9.3, flow: 0 })).ok, true);
    // pressure cap also applies to the pressure limit side of a flow phase
    assert.equal(validateProfile(withPump(1, { target: 'flow', pressure: 9.5, flow: 2 })).ok, false);
  } finally {
    clearPerf();
  }
  assert.equal(perfPressureCap(), null);
});

// ---------------------------------------------------------------------------
// 4. Device capability gate + shared machine-write gate
// ---------------------------------------------------------------------------

test('capability gate requires confirmed pressure support for closed-loop phases', () => {
  const withPumpObject = makeProfile();
  const noClosedLoop = withPump(1, 100);
  assert.equal(machineCapabilityErrors(withPumpObject, { pressure: true }).length, 0);
  // Machine-bound write: both explicit "no pressure" and UNKNOWN capability block.
  assert.equal(machineCapabilityErrors(withPumpObject, { pressure: false }).length, 1);
  assert.equal(machineCapabilityErrors(withPumpObject, {}).length, 1);
  assert.equal(machineCapabilityErrors(withPumpObject, undefined).length, 1);
  assert.equal(machineCapabilityErrors(withPumpObject, null).length, 1);
  assert.match(
    validationSummary(machineCapabilityErrors(withPumpObject, undefined)),
    /未能确认当前机器支持压力\/流速控制/,
  );
  assert.equal(UNKNOWN_CAPABILITY_CLOSED_LOOP_MESSAGE.includes('未能确认'), true);
  assert.equal(machineCapabilityErrors(noClosedLoop, { pressure: false }).length, 0);
  assert.equal(machineCapabilityErrors(noClosedLoop, undefined).length, 0);
  // A malformed pump target is reported by validateProfile once, not as an
  // extra capability error.
  const malformedPump = withPump(1, { target: 'power', pressure: 9, flow: 0 });
  assert.equal(machineCapabilityErrors(malformedPump, undefined).length, 0);
  const both = validateMachineProfileWrite(malformedPump, undefined);
  assert.equal(both.ok, false);
  assert.equal(both.errors.filter(e => e.field === 'pump').length, 1, 'no duplicate pump errors');
  assert.equal(both.errors.some(e => e.field === 'capability'), false);
  // Offline draft paths use validateProfile only: capability is unknown there
  // and is checked at sync time, so validateProfile stays capability-agnostic.
  assert.equal(validateProfile(withPumpObject).ok, true);
});

test('machine write gate combines hard validation and capability', () => {
  const ok = validateMachineProfileWrite(makeProfile(), { pressure: true });
  assert.equal(ok.ok, true, validationSummary(ok.errors));

  const bad = validateMachineProfileWrite(withPump(1, { target: 'pressure', pressure: 13, flow: 0 }), {
    pressure: true,
  });
  assert.equal(bad.ok, false);

  const cap = validateMachineProfileWrite(makeProfile(), { pressure: false });
  assert.equal(cap.ok, false);
  assert.match(validationSummary(cap.errors), /不支持压力\/流速控制/);

  const unknown = validateMachineProfileWrite(makeProfile(), undefined);
  assert.equal(unknown.ok, false, 'online write with unknown capability must not silently pass closed-loop');
  assert.match(validationSummary(unknown.errors), /未能确认当前机器支持压力\/流速控制/);

  const malformed = validateMachineProfileWrite({ label: 'x' }, { pressure: true });
  assert.equal(malformed.ok, false);
  assert.equal(validateMachineProfileWrite(null, { pressure: true }).ok, false);
});

test('prepareNewMachineProfileWrite strips machine fields and normalizes before send', () => {
  const raw = {
    ...makeProfile({ label: '  新方案  ' }),
    id: 'old-id',
    selected: true,
    favorite: true,
    image: 'data:image/png;base64,xx',
  };
  raw.phases[0].pump = '100';
  const res = prepareNewMachineProfileWrite(raw, { pressure: true });
  assert.equal(res.ok, true, validationSummary(res.errors));
  assert.equal(res.payload.id, undefined);
  assert.equal(res.payload.selected, undefined);
  assert.equal(res.payload.image, undefined);
  assert.equal(res.payload.label, '新方案');
  assert.equal(res.payload.phases[0].pump, 100);

  const bad = prepareNewMachineProfileWrite(
    withPump(1, { target: 'pressure', pressure: 13, flow: 0 }),
    { pressure: true },
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.payload, null);
  assert.ok(bad.errors.length > 0);
});

test('edit-save gate keeps the profile id (update existing machine profile)', () => {
  const p = { ...makeProfile(), id: 'abc123' };
  const checked = validateMachineProfileWrite(p, { pressure: true });
  assert.equal(checked.ok, true);
  assert.equal(checked.profile.id, 'abc123');
});

// ---------------------------------------------------------------------------
// 5. Taste/feasibility advice is separated from hard safety blocking
// ---------------------------------------------------------------------------

test('feasibility risk (taste advice) does not block the hard machine gate', () => {
  // 30s preinfusion is inside the hard duration range (0.1–120s) but flagged as
  // taste "risk" (预浸过长) by feasibility.
  // (30s preinfusion + 10.5 bar peak + 84°C are all inside the hard limits
  // but accumulate enough taste deductions for a "risk" verdict.)
  const borderline = withPhase(0, { duration: 30 }, { temperature: 84 });
  borderline.phases[1].pump = { target: 'pressure', pressure: 10.5, flow: 0 };
  const feasibility = validateProfileLocally(borderline);
  assert.equal(feasibility.verdictLevel, 'risk');
  const gate = validateMachineProfileWrite(borderline, { pressure: true });
  assert.equal(gate.ok, true, 'taste advice must not block a hard-safe profile');
});

// ---------------------------------------------------------------------------
// 6. AI profile spec → profile → machine gate
// ---------------------------------------------------------------------------

test('AI spec validation rejects malformed / over-limit specs', () => {
  const spec = localProfileSpec({ name: '豆', roastLevel: '中烘', process: '水洗' });
  assert.ok(spec.phases.length >= 2);
  assert.throws(() => validateProfileSpec({ ...spec, phases: [] }));
  assert.throws(() => validateProfileSpec({ ...spec, temperature: 110 }));
  assert.throws(() => validateProfileSpec({ ...spec, phases: [{ ...spec.phases[0], pressure: 13 }] }));
  assert.throws(() => validateProfileSpec({ ...spec, extra: 1 }));
  assert.throws(() => validateProfileSpec({ ...spec, phases: [{ ...spec.phases[0], duration: 0 }] }));
});

test('AI spec → profile passes the unified machine-write gate', () => {
  const spec = localProfileSpec({ name: '豆', roastLevel: '中烘', process: '水洗' });
  const profile = specToProfile(spec);
  // specToProfile creates a new profile: no machine id / selection state,
  // and the save payload never carries an existing id (no overwrite).
  assert.equal(profile.id, undefined);
  assert.equal(profile.selected, undefined);
  const res = prepareNewMachineProfileWrite(profile, { pressure: true });
  assert.equal(res.ok, true, validationSummary(res.errors));
  assert.equal(res.payload.id, undefined);

  try {
    savePerf({ maxBar: 9.8 }); // cap 9.3
    assert.throws(() => validateProfileSpec({ ...spec, phases: [{ ...spec.phases[0], pressure: 9.4 }] }));
    assert.throws(() =>
      validateProfileSpec({
        ...spec,
        phases: spec.phases.map((ph, i) => (i === spec.phases.length - 1 ? { ...ph, pressure: 9.4 } : ph)),
      }),
    );
  } finally {
    clearPerf();
  }
});

// ---------------------------------------------------------------------------
// 7. Offline drafts: save/restore/sanitize/remove
// ---------------------------------------------------------------------------

test('offline draft round-trips and restores (localStorage memory fallback)', () => {
  safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
  const p = makeProfile({ label: '离线草稿' });
  p.draftOnlyField = undefined;
  const bad = upsertDraft(null);
  assert.equal(bad.ok, false);

  const saved = upsertDraft(p);
  assert.equal(saved.ok, true);
  assert.ok(findDraft(saved.draft.draftId));

  // Simulate a page reload: read back from storage.
  const reloaded = loadDrafts();
  const restored = reloaded.find(d => d.draftId === saved.draft.draftId);
  assert.ok(restored);
  assert.equal(restored.profile.label, '离线草稿');
  assert.equal(restored.profile.id, undefined);

  setLocalCurrentDraft(saved.draft.draftId);
  assert.equal(loadLocalCurrentDraftId(), saved.draft.draftId);
  removeDraft(saved.draft.draftId);
  assert.equal(loadLocalCurrentDraftId(), null);
  assert.equal(findDraft(saved.draft.draftId), null);
  safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
});

test('drafts store drops malformed entries on load', () => {
  safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
  const good = {
    draftId: 'draft-good',
    updatedAt: 1,
    profile: { label: '好草稿', type: 'pro', temperature: 93, phases: [] },
  };
  safeStorage.setItem(
    PROFILE_DRAFTS_STORAGE_KEY,
    JSON.stringify([good, null, { profile: null }, { profile: { label: '' } }, { profile: { label: 123 } }]),
  );
  const drafts = loadDrafts();
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].draftId, 'draft-good');
  safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
});

// ---------------------------------------------------------------------------
// 8. Import paths: JSON / Gaggiuino / Meticulous / TCL → validateProfile
// ---------------------------------------------------------------------------

test('import: valid JSON profile passes validation', () => {
  const parsed = parseProfile(JSON.stringify(makeProfile({ label: '导入方案' })));
  assert.equal(parsed.length, 1);
  const checked = validateProfile(parsed[0]);
  assert.equal(checked.ok, true, validationSummary(checked.errors));
});

test('import: malformed JSON is rejected by validation before any write', () => {
  // Unparseable input (and non-TCL text) yields no profile at all.
  assert.deepEqual(parseProfile('{"label": "x"'), []);
  // Structurally invalid JSON parses but must fail validateProfile.
  const junk = parseProfile('{"foo": 1}');
  assert.equal(junk.length, 1);
  assert.equal(validateProfile(junk[0]).ok, false);
});

test('import: Gaggiuino JSON curves (FLAT / LIN_DECR / LIN_INCR / EASE_IN_OUT) map and pass validation', () => {
  const cases = [
    ['FLAT', 'instant'],
    ['LIN_DECR', 'linear'],
    ['LIN_INCR', 'linear'],
    ['EASE_IN_OUT', 'ease-in-out'],
    ['EASE_IN', 'ease-in'],
    ['EASE_OUT', 'ease-out'],
    ['LINEAR', 'linear'],
    ['SOMETHING_UNKNOWN', 'instant'],
  ];
  for (const [curve, expected] of cases) {
    assert.equal(mapGaggiuinoCurve(curve), expected, curve);
    const gag = {
      name: 'GAG',
      waterTemperature: 93,
      phases: [
        {
          name: 'Phase 1',
          target: { time: 5000, curve, end: 9 },
          stopConditions: { time: 5000 },
          restriction: 0,
        },
      ],
    };
    const parsed = parseProfile(JSON.stringify(gag));
    assert.equal(parsed.length, 1);
    const checked = validateProfile(parsed[0]);
    assert.equal(checked.ok, true, `${curve}: ${validationSummary(checked.errors)}`);
    assert.equal(checked.profile.phases[0].phase, 'brew');
    assert.equal(checked.profile.phases[0].valve, 1);
    assert.equal(checked.profile.phases[0].transition.type, expected, curve);
  }
});

test('import: Gaggiuino flat pressure curve is not rejected as an invalid transition', () => {
  const gag = {
    name: 'GAG 9bar flat',
    waterTemperature: 93,
    phases: [
      {
        name: 'Hold',
        target: { time: 25000, curve: 'FLAT', end: 9 },
        stopConditions: { time: 25000 },
        restriction: 0,
      },
    ],
  };
  const checked = validateProfile(parseProfile(JSON.stringify(gag))[0]);
  assert.equal(checked.ok, true, validationSummary(checked.errors));
  assert.equal(checked.profile.phases[0].transition.type, 'instant');
});

test('legacy machine profiles without type get a pro default before copying', () => {
  const legacy = { label: '老方案', temperature: 93, phases: makeProfile().phases };
  const fixed = ensureProfileType(legacy);
  assert.equal(fixed.type, 'pro');
  assert.equal(legacy.type, undefined, 'input object is not mutated');
  assert.equal(validateProfile(fixed).ok, true);
  assert.equal(ensureProfileType({ ...legacy, type: 'standard' }).type, 'standard');
  assert.equal(ensureProfileType({ label: '无阶段' }).type, undefined);
});

test('import: Meticulous JSON converts and passes validation; out-of-range rejected', () => {
  const met = {
    name: 'MET',
    temperature: 93,
    final_weight: 36,
    stages: [
      {
        name: 'fill',
        type: 'pressure',
        dynamics: { over: 'time', interpolation: 'linear', points: [[0, 2], [5, 2]] },
        exit_triggers: [{ type: 'pressure', comparison: '>=', value: 2 }],
      },
      {
        name: 'extract',
        type: 'pressure',
        dynamics: { over: 'time', interpolation: 'linear', points: [[0, 9], [25, 9]] },
        exit_triggers: [{ type: 'time', value: 25 }],
      },
    ],
  };
  const parsed = parseProfile(JSON.stringify(met));
  assert.equal(parsed.length, 1);
  const checked = validateProfile(parsed[0]);
  assert.equal(checked.ok, true, validationSummary(checked.errors));

  const tooHot = { ...met, temperature: 130 };
  const bad = validateProfile(parseProfile(JSON.stringify(tooHot))[0]);
  assert.equal(bad.ok, false);
});

test('cross-entry consistency: edit gate and new-profile paths agree on the same payload', () => {
  const bads = [
    withPump(1, { target: 'pressure', pressure: 13, flow: 0 }),
    withPhase(0, { duration: 0 }),
    withPhase(1, { targets: [{ type: 'weight', operator: 'gte', value: 36 }] }),
    makeProfile({ type: 'x' }),
  ];
  for (const bad of bads) {
    const edit = validateMachineProfileWrite({ ...bad, id: 'abc' }, { pressure: true });
    const created = prepareNewMachineProfileWrite(bad, { pressure: true });
    assert.equal(edit.ok, false);
    assert.equal(created.ok, false);
    assert.equal(created.payload, null);
    assert.equal(validationSummary(edit.errors), validationSummary(created.errors));
  }
  // Capability rejection is identical across paths too.
  const capEdit = validateMachineProfileWrite(makeProfile(), { pressure: false });
  const capNew = prepareNewMachineProfileWrite(makeProfile(), { pressure: false });
  assert.equal(capEdit.ok, false);
  assert.equal(capNew.ok, false);
  assert.equal(validationSummary(capEdit.errors), validationSummary(capNew.errors));

  const good = makeProfile();
  const edit = validateMachineProfileWrite({ ...good, id: 'abc' }, { pressure: true });
  const created = prepareNewMachineProfileWrite(good, { pressure: true });
  assert.equal(edit.ok, true);
  assert.equal(created.ok, true);
  assert.equal(edit.profile.id, 'abc', 'edit keeps the existing machine profile id');
  assert.equal(created.payload.id, undefined, 'new-profile writes never carry an id');
});

// ---------------------------------------------------------------------------
// 9. Entry-level mock regressions (request count / failure paths)
// ---------------------------------------------------------------------------

function mockRequest(handler) {
  const calls = [];
  const request = async payload => {
    calls.push(payload);
    return handler ? handler(payload) : {};
  };
  request.calls = calls;
  return request;
}

test('mock entry: invalid profile sends ZERO requests', async () => {
  const request = mockRequest();
  const res = await requestMachineProfileSave({
    profile: withPump(1, { target: 'pressure', pressure: 13, flow: 0 }),
    capabilities: { pressure: true },
    connected: true,
    request,
  });
  assert.equal(res.ok, false);
  assert.equal(res.blocked, true);
  assert.equal(res.requestSent, false);
  assert.equal(request.calls.length, 0);
});

test('mock entry: valid new profile sends EXACTLY ONE stripped request', async () => {
  const request = mockRequest(() => ({ profile: { id: 'newid' } }));
  const raw = { ...makeProfile({ label: '  新方案  ' }), id: 'old-id', selected: true, image: 'data:image/png;base64,x' };
  raw.phases[0].pump = '100';
  const res = await requestMachineProfileSave({
    profile: raw,
    capabilities: { pressure: true },
    connected: true,
    request,
    mode: 'new',
  });
  assert.equal(res.ok, true);
  assert.equal(request.calls.length, 1);
  assert.equal(request.calls[0].tp, 'req:profiles:save');
  assert.equal(request.calls[0].profile.id, undefined, 'new write must not carry an id');
  assert.equal(request.calls[0].profile.selected, undefined);
  assert.equal(request.calls[0].profile.image, undefined);
  assert.equal(request.calls[0].profile.label, '新方案');
  assert.equal(request.calls[0].profile.phases[0].pump, 100);
});

test('mock entry: edit mode keeps the profile id and sends once', async () => {
  const request = mockRequest(() => ({ profile: { id: 'abc123' } }));
  const res = await requestMachineProfileSave({
    profile: { ...makeProfile(), id: 'abc123' },
    capabilities: { pressure: true },
    connected: true,
    request,
    mode: 'edit',
  });
  assert.equal(res.ok, true);
  assert.equal(request.calls.length, 1);
  assert.equal(request.calls[0].profile.id, 'abc123');
});

test('mock entry: disconnected sends ZERO requests and reports not connected', async () => {
  const request = mockRequest();
  const res = await requestMachineProfileSave({
    profile: makeProfile(),
    capabilities: { pressure: true },
    connected: false,
    request,
  });
  assert.equal(res.ok, false);
  assert.equal(res.blocked, true);
  assert.equal(res.error, NOT_CONNECTED_MESSAGE);
  assert.equal(request.calls.length, 0);
});

test('mock entry: machine reject and network failure report failure (never success)', async () => {
  const rejected = mockRequest(() => ({ error: 'Invalid profile' }));
  const r1 = await requestMachineProfileSave({
    profile: makeProfile(),
    capabilities: { pressure: true },
    connected: true,
    request: rejected,
  });
  assert.equal(r1.ok, false);
  assert.equal(r1.requestSent, true);
  assert.match(r1.error, /机器拒绝/);

  const net = mockRequest(() => {
    throw new Error('连接断开');
  });
  const r2 = await requestMachineProfileSave({
    profile: makeProfile(),
    capabilities: { pressure: true },
    connected: true,
    request: net,
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.requestSent, true);
  assert.match(r2.error, /连接断开/);
});

test('mock entry: online capability unknown blocks closed-loop before any request', async () => {
  const request = mockRequest(() => ({ profile: { id: 'simple-id' } }));
  const res = await requestMachineProfileSave({
    profile: makeProfile(),
    capabilities: undefined,
    connected: true,
    request,
  });
  assert.equal(res.ok, false);
  assert.equal(res.blocked, true);
  assert.equal(request.calls.length, 0);
  assert.match(res.error, /未能确认当前机器支持压力\/流速控制/);

  // A simple power-only profile has no closed-loop phase, so it is unaffected.
  const simple = withPump(1, 100);
  const simpleRes = await requestMachineProfileSave({
    profile: simple,
    capabilities: undefined,
    connected: true,
    request,
  });
  assert.equal(simpleRes.ok, true);
  assert.equal(request.calls.length, 1);
});

test('mock entry: draft sync keeps the draft on blocked / rejected / network failure and removes only on success', async () => {
  const draft = { draftId: 'draft-1', profile: makeProfile({ label: '离线草稿' }) };
  let removed = 0;
  const removeDraftSpy = () => {
    removed += 1;
    return { drafts: [], ok: true };
  };

  // blocked (over hard limit): zero requests, draft kept
  const req1 = mockRequest();
  const r1 = await syncDraftToMachineProfile({
    draft: { ...draft, profile: withPump(1, { target: 'pressure', pressure: 13, flow: 0 }) },
    connected: true,
    capabilities: { pressure: true },
    request: req1,
    removeDraft: removeDraftSpy,
  });
  assert.equal(r1.ok, false);
  assert.equal(r1.blocked, true);
  assert.equal(r1.draftRemoved, false);
  assert.equal(removed, 0);
  assert.equal(req1.calls.length, 0);

  // network failure: draft kept, one attempt
  const req2 = mockRequest(() => {
    throw new Error('断线');
  });
  const r2 = await syncDraftToMachineProfile({
    draft, connected: true, capabilities: { pressure: true }, request: req2, removeDraft: removeDraftSpy,
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.draftRemoved, false);
  assert.equal(removed, 0);
  assert.equal(req2.calls.length, 1);

  // machine reject: draft kept
  const req3 = mockRequest(() => ({ error: 'rejected' }));
  const r3 = await syncDraftToMachineProfile({
    draft, connected: true, capabilities: { pressure: true }, request: req3, removeDraft: removeDraftSpy,
  });
  assert.equal(r3.ok, false);
  assert.equal(r3.draftRemoved, false);
  assert.equal(removed, 0);

  // disconnected: zero requests, draft kept
  const req4 = mockRequest();
  const r4 = await syncDraftToMachineProfile({
    draft, connected: false, capabilities: { pressure: true }, request: req4, removeDraft: removeDraftSpy,
  });
  assert.equal(r4.ok, false);
  assert.equal(r4.draftRemoved, false);
  assert.equal(req4.calls.length, 0);
  assert.equal(removed, 0);

  // success: draft removed exactly once
  const req5 = mockRequest(() => ({ profile: { id: 'p1' } }));
  const r5 = await syncDraftToMachineProfile({
    draft, connected: true, capabilities: { pressure: true }, request: req5, removeDraft: removeDraftSpy,
  });
  assert.equal(r5.ok, true);
  assert.equal(r5.draftRemoved, true);
  assert.equal(removed, 1);
  assert.equal(req5.calls.length, 1);
});

test('mock entry: AI new profile keeps manual-save semantics (no overwrite, no select/activate)', async () => {
  const spec = localProfileSpec({ name: '豆', roastLevel: '中烘', process: '水洗' });
  const profile = specToProfile(spec);
  const request = mockRequest(() => ({ profile: { id: 'newid' } }));
  const res = await requestMachineProfileSave({
    profile, capabilities: { pressure: true }, connected: true, request, mode: 'new',
  });
  assert.equal(res.ok, true);
  assert.equal(request.calls.length, 1);
  assert.equal(request.calls[0].tp, 'req:profiles:save');
  assert.equal(request.calls[0].profile.id, undefined);
  // Never auto-selects the new profile or starts brewing.
  assert.equal(
    request.calls.some(c => c.tp === 'req:profiles:select' || c.tp === 'req:process:activate'),
    false,
  );
});

test('mock entry: taste-risk hard-safe profile still sends exactly one request', async () => {
  const borderline = withPhase(0, { duration: 30 }, { temperature: 84 });
  borderline.phases[1].pump = { target: 'pressure', pressure: 10.5, flow: 0 };
  assert.equal(validateProfileLocally(borderline).verdictLevel, 'risk');
  const request = mockRequest(() => ({ profile: { id: 'taste-ok' } }));
  const res = await requestMachineProfileSave({
    profile: borderline, capabilities: { pressure: true }, connected: true, request,
  });
  assert.equal(res.ok, true);
  assert.equal(request.calls.length, 1);
});

test('hard limits stay inside firmware/schema envelopes', () => {
  // profile.h: MIN_TEMP=0 / MAX_TEMP(parser hard cap)=160, BREW_SAFETY_DURATION_MS=300s.
  assert.ok(PROFILE_LIMITS.temperature.min >= 0 && PROFILE_LIMITS.temperature.max <= 160);
  assert.ok(PROFILE_LIMITS.phaseTemperature.min >= 0 && PROFILE_LIMITS.phaseTemperature.max <= 160);
  assert.ok(PROFILE_LIMITS.duration.min > 0 && PROFILE_LIMITS.duration.max <= 300);
  // schema/profile.json: pump pressure 0..12, flow 0..15; target pressure max 12, flow max 15.
  assert.ok(PROFILE_LIMITS.pressure.max <= 12);
  assert.ok(PROFILE_LIMITS.flow.max <= 15);
  assert.ok(TARGET_VALUE_LIMITS.pressure.max <= 12);
  assert.ok(TARGET_VALUE_LIMITS.flow.max <= 15);
  // firmware profile.h: simple pump is parsed via is<int>() (integers only).
  assert.equal(validateProfile(withPump(0, 100)).ok, true);
  assert.equal(validateProfile(withPump(0, 99.5)).ok, false);
});

// ---------------------------------------------------------------------------
// 9. Error-path summary
// ---------------------------------------------------------------------------

test('validationSummary returns a readable first error', () => {
  const bad = validateProfile(withPump(1, { target: 'pressure', pressure: 13, flow: 0 }));
  assert.equal(bad.ok, false);
  const text = validationSummary(bad.errors);
  assert.ok(text.includes('压力'));
  assert.ok(text.length > 0);
  assert.equal(validationSummary([]), '');
});

// Silence unused import lint in case test file gets copied into src lint.
void PROFILE_LIMITS;
void TARGET_VALUE_LIMITS;
void loadPerf;

// ---------------------------------------------------------------------------
// 10. Second-review P1 fixes: unconfirmed responses, local cleanup failure,
//     no duplicate re-save, and local-current selection captured before removal
// ---------------------------------------------------------------------------

test('mock entry: save response without a confirmed profile id is a failure (never false success)', async () => {
  for (const response of [{}, { profile: {} }, { profile: { id: '' } }, { profile: { id: '  ' } }, { profile: { id: null } }]) {
    const request = mockRequest(() => response);
    const res = await requestMachineProfileSave({
      profile: makeProfile(), capabilities: { pressure: true }, connected: true, request, mode: 'new',
    });
    assert.equal(res.ok, false, JSON.stringify(response));
    assert.equal(res.requestSent, true);
    assert.equal(res.blocked, false);
    assert.equal(res.error, UNCONFIRMED_SAVE_MESSAGE);
    assert.match(res.error, /未确认保存结果/);
  }

  // Edit mode also needs the machine's confirmation.
  const editRequest = mockRequest(() => ({}));
  const editRes = await requestMachineProfileSave({
    profile: { ...makeProfile(), id: 'abc' },
    capabilities: { pressure: true },
    connected: true,
    request: editRequest,
    mode: 'edit',
  });
  assert.equal(editRes.ok, false);
  assert.equal(editRes.error, UNCONFIRMED_SAVE_MESSAGE);

  // A numeric machine id is a valid confirmation.
  const numeric = mockRequest(() => ({ profile: { id: 42 } }));
  const numericRes = await requestMachineProfileSave({
    profile: makeProfile(), capabilities: { pressure: true }, connected: true, request: numeric,
  });
  assert.equal(numericRes.ok, true);
});

test('mock entry: unconfirmed response keeps the draft and never calls removeDraft', async () => {
  const draft = { draftId: 'draft-unconfirmed', profile: makeProfile() };
  let removed = 0;
  const request = mockRequest(() => ({}));
  const res = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
  });
  assert.equal(res.ok, false);
  assert.equal(res.requestSent, true);
  assert.equal(res.draftRemoved, false);
  assert.equal(res.cleanupFailed, false);
  assert.equal(removed, 0, 'draft must survive an unconfirmed save');
  assert.equal(request.calls.length, 1);
});

test('mock entry: machine saved but local cleanup failed is reported, marked and never re-saved', async () => {
  const MACHINE = 'machine-a@gaggimate.local';
  let saveCalls = 0;
  let cleanupCalls = 0;
  let verifyCalls = 0;
  let marked;
  let stored = {
    draftId: 'draft-cleanup',
    profile: makeProfile({ label: '清理失败草稿' }),
  };
  const request = mockRequest(() => {
    saveCalls += 1;
    return { profile: { id: 'p-cleanup' } };
  });
  const removeDraftAlwaysFails = () => {
    cleanupCalls += 1;
    return { drafts: [stored], ok: false };
  };
  const markSynced = (draftId, profileId, machineKey) => {
    marked = { draftId, profileId, machineKey };
    return { drafts: [stored], ok: true };
  };
  const verifyPresent = async profileId => {
    verifyCalls += 1;
    return profileId === 'p-cleanup';
  };

  const first = await syncDraftToMachineProfile({
    draft: stored,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: removeDraftAlwaysFails,
    markSynced,
    machineKey: MACHINE,
  });
  assert.equal(first.ok, true, 'the machine really saved the profile');
  assert.equal(first.requestSent, true);
  assert.equal(first.draftRemoved, false);
  assert.equal(first.cleanupFailed, true);
  assert.equal(first.markedSynced, true);
  assert.deepEqual(marked, { draftId: 'draft-cleanup', profileId: 'p-cleanup', machineKey: MACHINE });
  assert.equal(saveCalls, 1);
  assert.equal(cleanupCalls, 1);

  // Retry with the marked draft on the SAME machine and an existing target:
  // NO second machine save, only cleanup retried.
  stored = { ...stored, savedProfileId: 'p-cleanup', savedMachineKey: MACHINE };
  const second = await syncDraftToMachineProfile({
    draft: stored,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: removeDraftAlwaysFails,
    markSynced,
    machineKey: MACHINE,
    verifySavedProfile: verifyPresent,
  });
  assert.equal(second.ok, true);
  assert.equal(second.alreadySynced, true);
  assert.equal(second.requestSent, false);
  assert.equal(second.draftRemoved, false);
  assert.equal(second.cleanupFailed, true);
  assert.equal(saveCalls, 1, 'retry must not save a duplicate machine profile');
  assert.equal(cleanupCalls, 2);
  assert.equal(verifyCalls, 1, 'must confirm the target profile exists on this machine');

  // Once cleanup succeeds, the marked draft goes away with no machine request.
  const third = await syncDraftToMachineProfile({
    draft: stored,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      cleanupCalls += 1;
      return { drafts: [], ok: true };
    },
    machineKey: MACHINE,
    verifySavedProfile: verifyPresent,
  });
  assert.equal(third.ok, true);
  assert.equal(third.alreadySynced, true);
  assert.equal(third.draftRemoved, true);
  assert.equal(third.cleanupFailed, false);
  assert.equal(saveCalls, 1);
  assert.equal(cleanupCalls, 3);
  assert.equal(verifyCalls, 2);
});

test('mock entry: removeDraft throwing or markSynced failing stays explicit (no false success)', async () => {
  const draft = { draftId: 'draft-throw', profile: makeProfile() };
  const request = mockRequest(() => ({ profile: { id: 'p-throw' } }));
  const r1 = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      throw new Error('storage unavailable');
    },
    markSynced: () => ({ ok: false }),
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.draftRemoved, false);
  assert.equal(r1.cleanupFailed, true);
  assert.equal(r1.markedSynced, false);

  // markSynced throwing is also contained.
  const r2 = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request: mockRequest(() => ({ profile: { id: 'p-2' } })),
    removeDraft: () => ({ ok: false }),
    markSynced: () => {
      throw new Error('storage unavailable');
    },
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.cleanupFailed, true);
  assert.equal(r2.markedSynced, false);
});

test('draft store persists the saved marker, preserves it on load and upsert clears it for edits', () => {
  safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
  try {
    const { draft } = upsertDraft(makeProfile({ label: '待清理' }));
    const marked = setDraftSavedProfileId(draft.draftId, 'p-9', 'machine-a@gaggimate.local');
    assert.equal(marked.ok, true);
    assert.equal(marked.drafts.length, 1);
    assert.equal(marked.drafts[0].savedProfileId, 'p-9');
    assert.equal(marked.drafts[0].savedMachineKey, 'machine-a@gaggimate.local');
    // Survives a reload (sanitizeDraft keeps the marker + machine binding).
    assert.equal(loadDrafts().find(d => d.draftId === draft.draftId)?.savedProfileId, 'p-9');
    assert.equal(
      loadDrafts().find(d => d.draftId === draft.draftId)?.savedMachineKey,
      'machine-a@gaggimate.local',
    );
    // Invalid ids are rejected without writing.
    assert.equal(setDraftSavedProfileId(draft.draftId, '').ok, false);
    assert.equal(loadDrafts().find(d => d.draftId === draft.draftId)?.savedProfileId, 'p-9');
    // Editing/saving the draft creates a fresh draft body with no marker, so a
    // changed draft is validated and synced again instead of silently skipped.
    const edited = upsertDraft(makeProfile({ label: '改过的草稿' }), draft.draftId);
    assert.equal(edited.ok, true);
    assert.equal(edited.draft.savedProfileId, undefined);
    assert.equal(edited.draft.savedMachineKey, undefined);
    assert.equal(loadDrafts().find(d => d.draftId === draft.draftId)?.savedProfileId, undefined);
  } finally {
    safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
  }
});

test('local-current pointer is captured before draft removal (selection semantics preserved)', () => {
  safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
  try {
    const { draft } = upsertDraft(makeProfile({ label: '当前草稿' }));
    setLocalCurrentDraft(draft.draftId);
    // Capture before sync, like the list entry does before calling the helper.
    const wasLocalCurrent = loadLocalCurrentDraftId() === draft.draftId;
    assert.equal(wasLocalCurrent, true);
    const removal = removeDraft(draft.draftId);
    assert.equal(removal.ok, true);
    // Removing the draft clears the pointer, but the captured flag still says it
    // was the local current -> the caller can select the new machine profile.
    assert.equal(loadLocalCurrentDraftId(), null);
    assert.equal(wasLocalCurrent, true);
  } finally {
    safeStorage.removeItem(PROFILE_DRAFTS_STORAGE_KEY);
  }
});

// ---------------------------------------------------------------------------
// 11. Third-review (v5): saved-draft marker is machine-bound and target-verified
// ---------------------------------------------------------------------------

test('resolveMachineKey: reliable identity per app/phone/web mode, unknown otherwise', () => {
  assert.equal(
    resolveMachineKey({ activeMachine: { id: 'm-1', host: '192.168.1.20:8080' }, isApp: true }),
    'm-1@192.168.1.20:8080',
  );
  assert.equal(
    resolveMachineKey({ activeMachine: { id: 'm-1', host: 'GAGGIMATE.LOCAL' }, locationHost: 'x' }),
    'm-1@gaggimate.local',
  );
  assert.equal(
    resolveMachineKey({ activeMachine: { host: 'gaggimate.local' }, isApp: true }),
    'gaggimate.local',
  );
  // App with no selected/saved machine: identity is unknown, never guessed.
  assert.equal(resolveMachineKey({ activeMachine: null, isApp: true }), null);
  // Web served by the machine itself: its origin host identifies the machine.
  assert.equal(resolveMachineKey({ activeMachine: null, locationHost: 'Gaggimate.local' }), 'gaggimate.local');
  assert.equal(resolveMachineKey({ activeMachine: null, locationHost: '' , isApp: false }), null);
  assert.equal(resolveMachineKey(), null);
});

test('mock entry: a saved marker from ANOTHER machine never skips save, cleans or selects', async () => {
  const draft = {
    draftId: 'draft-marker',
    profile: makeProfile(),
    savedProfileId: 'p1',
    savedMachineKey: 'machine-a@gaggimate.local',
  };
  let removed = 0;
  let marked = 0;
  let verified = 0;
  const request = mockRequest(() => ({ profile: { id: 'p1' } }));
  const res = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    markSynced: () => {
      marked += 1;
      return { ok: true };
    },
    machineKey: 'machine-b@gaggimate.local',
    verifySavedProfile: async () => {
      verified += 1;
      return true;
    },
  });
  assert.equal(res.ok, false);
  assert.equal(res.needsReview, true);
  assert.equal(res.reason, 'machine-mismatch');
  assert.equal(res.requestSent, false);
  assert.equal(res.draftRemoved, false);
  assert.equal(res.error, SAVED_DRAFT_OTHER_MACHINE_MESSAGE);
  assert.equal(request.calls.length, 0, 'must not save/overwrite on the other machine');
  assert.equal(removed, 0, 'must not delete the draft');
  assert.equal(marked, 0);
  assert.equal(verified, 0, 'no point checking another machine for this id');
});

test('mock entry: unknown machine identity or legacy marker without binding keeps the draft', async () => {
  const bodies = [
    { draft: { draftId: 'd1', profile: makeProfile(), savedProfileId: 'p1' }, machineKey: 'machine-a@host' },
    {
      draft: { draftId: 'd2', profile: makeProfile(), savedProfileId: 'p1', savedMachineKey: 'machine-a@host' },
      machineKey: null,
    },
    { draft: { draftId: 'd3', profile: makeProfile(), savedProfileId: 'p1' }, machineKey: null },
  ];
  for (const { draft, machineKey } of bodies) {
    let removed = 0;
    const request = mockRequest(() => ({ profile: { id: 'p1' } }));
    const res = await syncDraftToMachineProfile({
      draft,
      connected: true,
      capabilities: { pressure: true },
      request,
      removeDraft: () => {
        removed += 1;
        return { ok: true };
      },
      machineKey,
      verifySavedProfile: async () => true,
    });
    assert.equal(res.ok, false);
    assert.equal(res.needsReview, true);
    assert.equal(res.reason, 'machine-mismatch');
    assert.equal(res.requestSent, false);
    assert.equal(request.calls.length, 0);
    assert.equal(removed, 0);
  }
});

test('mock entry: same machine after reconnect only cleans when the target profile still exists', async () => {
  const MACHINE = 'machine-a@gaggimate.local';
  const draft = {
    draftId: 'draft-reconnect',
    profile: makeProfile(),
    savedProfileId: 'p1',
    savedMachineKey: MACHINE,
  };

  // Target missing on this machine (e.g. deleted or ids belong to another device):
  // keep the draft, send nothing, do not auto-clean.
  let removed = 0;
  const request = mockRequest(() => ({ profile: { id: 'p1' } }));
  const missing = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    machineKey: MACHINE,
    verifySavedProfile: async () => false,
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.needsReview, true);
  assert.equal(missing.reason, 'not-on-machine');
  assert.equal(missing.error, SAVED_DRAFT_NOT_ON_MACHINE_MESSAGE);
  assert.equal(missing.requestSent, false);
  assert.equal(missing.draftRemoved, false);
  assert.equal(request.calls.length, 0);
  assert.equal(removed, 0);

  // Verification itself fails (e.g. list request rejected/timeout after reconnect):
  // still no write, no clean, draft kept.
  const verifyFails = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    machineKey: MACHINE,
    verifySavedProfile: async () => {
      throw new Error('机器拒绝');
    },
  });
  assert.equal(verifyFails.ok, false);
  assert.equal(verifyFails.needsReview, true);
  assert.equal(verifyFails.requestSent, false);
  assert.equal(request.calls.length, 0);
  assert.equal(removed, 0);

  // Same machine, target verified present after reconnect: retry cleanup only.
  const ok = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { drafts: [], ok: true };
    },
    machineKey: MACHINE,
    verifySavedProfile: async () => true,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.alreadySynced, true);
  assert.equal(ok.requestSent, false);
  assert.equal(ok.draftRemoved, true);
  assert.equal(ok.cleanupFailed, false);
  assert.equal(request.calls.length, 0, 'never re-saves a verified already-saved draft');
  assert.equal(removed, 1);
});

test('mock entry: machine-bound marker is written with the current machine key on cleanup failure', async () => {
  const MACHINE = 'machine-a@gaggimate.local';
  const draft = { draftId: 'draft-bound', profile: makeProfile() };
  let marked;
  const res = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request: mockRequest(() => ({ profile: { id: 'p-bound' } })),
    removeDraft: () => ({ ok: false }),
    markSynced: (draftId, profileId, machineKey) => {
      marked = { draftId, profileId, machineKey };
      return { ok: true };
    },
    machineKey: MACHINE,
  });
  assert.equal(res.ok, true);
  assert.equal(res.cleanupFailed, true);
  assert.deepEqual(marked, { draftId: 'draft-bound', profileId: 'p-bound', machineKey: MACHINE });
});

test('select helper: firmware response.error or request failure is never reported as success', async () => {
  const refused = mockRequest(() => ({ error: 'Profile not found' }));
  const r1 = await requestMachineProfileSelect({ id: 'p1', request: refused });
  assert.equal(r1.ok, false);
  assert.match(r1.error, /Profile not found/);

  const thrown = mockRequest(() => {
    throw new Error('WebSocket is not connected');
  });
  const r2 = await requestMachineProfileSelect({ id: 'p1', request: thrown });
  assert.equal(r2.ok, false);
  assert.match(r2.error, /机器未设为当前/);
  assert.match(r2.error, /not connected/);

  const good = mockRequest(() => ({}));
  const r3 = await requestMachineProfileSelect({ id: 'p1', request: good });
  assert.equal(r3.ok, true);
  assert.equal(good.calls.length, 1);
  assert.equal(good.calls[0].tp, 'req:profiles:select');
  assert.equal(good.calls[0].id, 'p1');

  const noId = await requestMachineProfileSelect({ id: '', request: good });
  assert.equal(noId.ok, false);
  assert.equal(good.calls.length, 1, 'invalid id never sends a request');
});

// ---------------------------------------------------------------------------
// 12. Fourth-review (v6): machine + connection generation re-checked across
//     every async boundary (no clean/select/re-save after a switch or reconnect)
// ---------------------------------------------------------------------------

test('mock entry: machine switch during verify never cleans or selects on the new machine', async () => {
  const MACHINE_A = 'machine-a@gaggimate.local';
  let current = MACHINE_A;
  const draft = {
    draftId: 'draft-verify-race',
    profile: makeProfile(),
    savedProfileId: 'p1',
    savedMachineKey: MACHINE_A,
  };
  let removed = 0;
  let marked = 0;
  const request = mockRequest(() => ({ profile: { id: 'p1' } }));
  const res = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    markSynced: () => {
      marked += 1;
      return { ok: true };
    },
    machineKey: MACHINE_A,
    isSameTarget: () => current === MACHINE_A,
    verifySavedProfile: async () => {
      // User switches machine while the verification request is in flight.
      current = 'machine-b@gaggimate.local';
      return true;
    },
  });
  assert.equal(res.ok, false);
  assert.equal(res.needsReview, true);
  assert.equal(res.reason, 'connection-changed');
  assert.equal(res.requestSent, false);
  assert.equal(res.error, SYNC_TARGET_CHANGED_MESSAGE);
  assert.equal(request.calls.length, 0);
  assert.equal(removed, 0, 'must not clean the draft after a target change');
  assert.equal(marked, 0);
});

test('mock entry: reconnect during verify (same machine, new link generation) keeps the draft', async () => {
  const MACHINE = 'machine-a@gaggimate.local';
  let epoch = 1;
  const draft = {
    draftId: 'draft-reconnect-race',
    profile: makeProfile(),
    savedProfileId: 'p1',
    savedMachineKey: MACHINE,
  };
  let removed = 0;
  const request = mockRequest(() => ({ profile: { id: 'p1' } }));
  const res = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    machineKey: MACHINE,
    isSameTarget: () => epoch === 1,
    verifySavedProfile: async () => {
      epoch = 2; // socket reconnected while verifying
      return true;
    },
  });
  assert.equal(res.ok, false);
  assert.equal(res.needsReview, true);
  assert.equal(res.reason, 'connection-changed');
  assert.equal(res.error, SYNC_TARGET_CHANGED_MESSAGE);
  assert.equal(res.requestSent, false);
  assert.equal(request.calls.length, 0);
  assert.equal(removed, 0);
});

test('mock entry: switch during initial save keeps the draft, marks only the old machine, never cleans/saves again', async () => {
  const MACHINE_A = 'machine-a@gaggimate.local';
  let current = MACHINE_A;
  const draft = { draftId: 'draft-save-race', profile: makeProfile() };
  let marked;
  let removed = 0;
  const request = mockRequest(() => {
    // User switches machine while the save request is in flight.
    current = 'machine-b@gaggimate.local';
    return { profile: { id: 'p-new' } };
  });
  const res = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    markSynced: (draftId, profileId, machineKey) => {
      marked = { draftId, profileId, machineKey };
      return { ok: true };
    },
    machineKey: MACHINE_A,
    isSameTarget: () => current === MACHINE_A,
  });
  assert.equal(res.ok, false);
  assert.equal(res.needsReview, true);
  assert.equal(res.reason, 'connection-changed');
  assert.equal(res.requestSent, true);
  assert.equal(res.error, SYNC_TARGET_CHANGED_AFTER_SAVE_MESSAGE);
  assert.equal(res.draftRemoved, false);
  assert.equal(res.cleanupFailed, false);
  assert.equal(res.markedSynced, true);
  assert.deepEqual(marked, { draftId: 'draft-save-race', profileId: 'p-new', machineKey: MACHINE_A });
  assert.equal(request.calls.length, 1, 'exactly the original save, nothing re-sent to the new machine');
  assert.equal(removed, 0, 'draft kept so the new machine cannot cause a wrong delete');
});

test('mock entry: changed/throwing target before start sends nothing; reconnect during save is caught', async () => {
  const MACHINE = 'machine-a@gaggimate.local';
  let epoch = 1;
  const draft = { draftId: 'draft-precheck', profile: makeProfile() };
  let removed = 0;

  // Already changed before sync starts.
  const pre = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request: mockRequest(() => ({ profile: { id: 'p' } })),
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    machineKey: MACHINE,
    isSameTarget: () => false,
  });
  assert.equal(pre.ok, false);
  assert.equal(pre.reason, 'connection-changed');
  assert.equal(pre.requestSent, false);
  assert.equal(removed, 0);

  // The guard itself throws: treated as target changed (fail safe).
  const throwing = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request: mockRequest(() => ({ profile: { id: 'p' } })),
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    machineKey: MACHINE,
    isSameTarget: () => {
      throw new Error('machine lookup failed');
    },
  });
  assert.equal(throwing.ok, false);
  assert.equal(throwing.needsReview, true);
  assert.equal(throwing.reason, 'connection-changed');
  assert.equal(removed, 0);

  // Reconnect (socket generation changes) while the initial save is in flight.
  const request = mockRequest(() => {
    epoch = 2;
    return { profile: { id: 'p-reconnect' } };
  });
  let marked;
  const race = await syncDraftToMachineProfile({
    draft,
    connected: true,
    capabilities: { pressure: true },
    request,
    removeDraft: () => {
      removed += 1;
      return { ok: true };
    },
    markSynced: (draftId, profileId, machineKey) => {
      marked = { draftId, profileId, machineKey };
      return { ok: true };
    },
    machineKey: MACHINE,
    isSameTarget: () => epoch === 1,
  });
  assert.equal(race.ok, false);
  assert.equal(race.needsReview, true);
  assert.equal(race.reason, 'connection-changed');
  assert.equal(race.requestSent, true);
  assert.equal(race.error, SYNC_TARGET_CHANGED_AFTER_SAVE_MESSAGE);
  assert.equal(race.draftRemoved, false);
  assert.equal(removed, 0);
  assert.equal(request.calls.length, 1);
  assert.deepEqual(marked, { draftId: 'draft-precheck', profileId: 'p-reconnect', machineKey: MACHINE });
});
