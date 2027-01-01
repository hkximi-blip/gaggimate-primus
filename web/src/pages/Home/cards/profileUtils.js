// Display-only helpers over the existing profile shape (phases[] with
// phase: 'preinfusion' | 'brew', pump object or 0/1 for standard
// profiles). No new signals: everything derives from profile data the
// favorites card already reads.

export function getSelectedProfile(profiles, selectedProfileId) {
  if (!Array.isArray(profiles) || profiles.length === 0) return null;
  return (
    profiles.find(p => p.id === selectedProfileId) ?? profiles.find(p => p.selected) ?? null
  );
}

export function preinfusionSeconds(profile) {
  const phases = Array.isArray(profile?.phases) ? profile.phases : [];
  const total = phases
    .filter(p => p?.phase === 'preinfusion')
    .reduce((sum, p) => sum + (Number.isFinite(p?.duration) ? p.duration : 0), 0);
  return total > 0 ? total : null;
}

export function profileTargetWeight(profile) {
  const phases = Array.isArray(profile?.phases) ? profile.phases : [];
  for (let i = phases.length - 1; i >= 0; i--) {
    const target = phases[i]?.targets?.find(t => t.type === 'volumetric');
    if (target && Number.isFinite(target.value)) return target.value;
  }
  return null;
}

// Read-only priority badge: derived from the profile's pump targets.
// There is no pressure/flow/weight priority switch signal to bind to.
export function profilePriorityLabel(profile) {
  const phases = Array.isArray(profile?.phases) ? profile.phases : [];
  let pressure = 0;
  let flow = 0;
  for (const phase of phases) {
    if (phase?.pump?.target === 'pressure') pressure++;
    if (phase?.pump?.target === 'flow') flow++;
  }
  if (pressure === 0 && flow === 0) return null;
  return pressure >= flow ? '压力优先' : '流量优先';
}

// Target-curve points for the standby preview: cumulative phase time vs
// target pressure. Standard profiles carry pump as 0/1, so the on-value
// falls back to the machine's current target pressure signal.
export function profileCurvePoints(profile, fallbackPressure) {
  const phases = Array.isArray(profile?.phases) ? profile.phases : [];
  const points = [];
  let time = 0;
  for (const phase of phases) {
    const duration = Number.isFinite(phase?.duration) ? phase.duration : 0;
    if (duration <= 0) continue;
    let value = 0;
    if (phase.pump && typeof phase.pump === 'object') {
      value =
        phase.pump.target === 'flow'
          ? (phase.pump.pressure ?? fallbackPressure ?? 0)
          : (phase.pump.pressure ?? 0);
      if (value < 0) value = fallbackPressure ?? 0;
    } else if (typeof phase.pump === 'number' && phase.pump > 1) {
      // Power mode has no pressure target: scale % onto the bar axis
      // (100% = 9bar reference) so 40% and 100% don't draw identically.
      value = (phase.pump / 100) * 9;
    } else {
      value = phase.pump ? (fallbackPressure ?? 9) : 0;
    }
    const mode = phase.pump && typeof phase.pump === 'object' ? phase.pump.target : phase.pump ? 'power' : 'off';
    points.push({ time, value, phase: phase.phase, name: phase.name, mode });
    time += duration;
    points.push({ time, value, phase: phase.phase, name: phase.name, mode });
  }
  return { points, totalSeconds: time };
}
