// Local channeling detection from shot samples (no cloud, no
// guessing). A channel shows up mid-extraction as pressure falling
// fast while liquid flow surges -- the puck suddenly offers less
// resistance. We look, after the pressure peak, for a window of
// up to 3 s where:
//   pressure drops >= 1.5 bar, AND
//   liquid flow rises >= 50% (and >= 0.5 g/s), OR resistance
//   (pressure / flow) drops >= 35%.
// Series are median-smoothed (3 samples) so single-sample sensor
// spikes cannot trigger it, and the tail of the shot (pump stop,
// pressure release) is excluded.
//
// Returns null when data is insufficient (too few samples, peak
// pressure under 6 bar, no flow signal, shot too short) -- the UI
// then shows no badge at all rather than a fabricated verdict.
// Otherwise { suspect: boolean, evidence: string[] } with the
// numbers behind the call.

function median3(values) {
  return values.map((value, i) => {
    // Missing readings never enter the median as 0.
    const window = values
      .slice(Math.max(0, i - 1), i + 2)
      .filter(v => Number.isFinite(v))
      .sort((a, b) => a - b);
    if (!window.length) return value;
    return window[Math.floor(window.length / 2)];
  });
}

export function detectChanneling(samples) {
  if (!Array.isArray(samples) || samples.length < 20) return null;
  const pts = samples
    .filter(s => Number.isFinite(s?.t) && Number.isFinite(s?.cp))
    .map(s => ({
      t: s.t / 1000,
      p: s.cp,
      // Liquid flow: scale flow first, puck flow as fallback.
      f: Number.isFinite(s.vf) && s.vf > 0 ? s.vf : Number.isFinite(s.pf) ? s.pf : NaN,
    }))
    .sort((a, b) => a.t - b.t);
  if (pts.length < 20) return null;
  const duration = pts[pts.length - 1].t - pts[0].t;
  if (duration < 15) return null;
  const flowPts = pts.filter(p => Number.isFinite(p.f) && p.f > 0);
  if (flowPts.length < 10) return null;

  const pressure = median3(pts.map(p => p.p));
  const flow = median3(pts.map(p => p.f));
  let peakIdx = 0;
  pressure.forEach((p, i) => {
    if (p > pressure[peakIdx]) peakIdx = i;
  });
  const peak = pressure[peakIdx];
  if (peak < 6) return null;

  // Search after the peak, stopping 2 s before the end so the
  // pump-stop pressure release never counts as a channel.
  const endT = pts[pts.length - 1].t - 2;
  // Peak inside the excluded tail, or no searchable flow after it:
  // insufficient data, not a "steady" verdict.
  const searchable = pts.some(
    (p, i) => i >= peakIdx && p.t <= endT && pressure[i] >= 4 && Number.isFinite(p.f),
  );
  if (pts[peakIdx].t > endT || !searchable) return null;
  let worst = null;
  for (let i = peakIdx; i < pts.length && pts[i].t <= endT; i++) {
    // Zero-flow start (pre-drop / no liquid yet) fakes a surge and
    // infinite resistance drop; require real flow at window start.
    if (pressure[i] < 4 || !Number.isFinite(pts[i].f) || flow[i] < 0.3) continue;
    for (let j = i + 1; j < pts.length && pts[j].t - pts[i].t <= 3 && pts[j].t <= endT; j++) {
      // Missing flow readings must not be read as 0 -> fake surge.
      if (!Number.isFinite(pts[j].f)) continue;
      const drop = pressure[i] - pressure[j];
      if (drop < 1.5) continue;
      const flowBefore = Math.max(flow[i], 0.1);
      const flowRise = flow[j] - flow[i];
      const flowSurge = flowRise >= 0.5 && flow[j] >= flowBefore * 1.5;
      const resistanceBefore = pressure[i] / flowBefore;
      const resistanceAfter = pressure[j] / Math.max(flow[j], 0.1);
      const resistanceDrop =
        resistanceBefore > 0 ? 1 - resistanceAfter / resistanceBefore : 0;
      if (!flowSurge && resistanceDrop < 0.35) continue;
      const score = drop + flowRise;
      if (!worst || score > worst.score) {
        worst = {
          score,
          atSec: pts[j].t,
          drop,
          fromBar: pressure[i],
          toBar: pressure[j],
          flowFrom: flow[i],
          flowTo: flow[j],
          resistanceDrop,
        };
      }
    }
  }

  if (!worst) {
    return {
      suspect: false,
      evidence: [`峰值 ${peak.toFixed(1)} bar 后压力/液流平稳`],
    };
  }
  const evidence = [
    `${worst.atSec.toFixed(0)}s 压力 ${worst.fromBar.toFixed(1)}→${worst.toBar.toFixed(1)} bar（降 ${worst.drop.toFixed(1)}）`,
    `液流 ${worst.flowFrom.toFixed(1)}→${worst.flowTo.toFixed(1)} g/s`,
  ];
  if (worst.resistanceDrop >= 0.35) {
    evidence.push(`阻力降 ${Math.round(worst.resistanceDrop * 100)}%`);
  }
  return { suspect: true, evidence };
}
