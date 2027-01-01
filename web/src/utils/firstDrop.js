// First-drop detection from the cup-weight series.
//
// 首滴 = the onset of the weight rise (the visible knee of the
// weight curve), confirmed by the reading crossing 0.5 g and
// staying there. Reporting the 0.5 g crossing itself puts the
// marker well after the knee (weight needs time to accumulate
// 0.5 g), so once a crossing is confirmed we walk back to where
// the rise actually started and interpolate that moment.
// A single-sample spike (cup bumped, scale jitter) must not
// count: the crossing is only accepted when the following samples
// confirm it -- at least two of the next three readings (or all of
// them, near the end of the shot) stay at or above 0.4 g, and the
// weight later reaches at least 2 g so a stray splash on an empty
// scale never becomes a "first drop".
//
// Returns null (no marker, no capsule -- never fabricate) when:
// - there is no scale data / weight stays at zero the whole shot;
// - the series already starts above the threshold (cup not tared:
//   the crossing was never observed, so the time is unknowable);
// - no sustained crossing exists.
//
// points: [{ x: seconds, y: grams }] sorted by x (extra fields ok).
const THRESHOLD_G = 0.5;
const CONFIRM_FLOOR_G = 0.4;
const MIN_FINAL_G = 2;
// Onset level: at/below this the cup is still effectively empty,
// so the knee sits where the series leaves this band.
const ONSET_G = 0.05;

// Walk back from a confirmed crossing to the start of the rise
// and linearly interpolate the moment the weight left ONSET_G,
// so the marker lands on the weight curve's knee instead of
// 0.5 g later. Same points the chart draws -- no smoothing or
// resampling in between, so marker and curve stay aligned.
const MAX_WALKBACK_S = 6;

function onsetSec(pts, crossIdx) {
  let j = crossIdx;
  // Cap the walk-back: a baseline sitting above ONSET_G (imperfect
  // tare, e.g. 0.2 g all through pre-infusion) must not drag the
  // onset back to the start of the recording.
  while (
    j > 0 &&
    pts[j - 1].y > ONSET_G &&
    // Rising: previous reading lower, or flat 0.1 g step of a slow
    // drip whose level a plateau earlier (up to 2.5 s) was lower. A flat
    // offset baseline fails both and stops the walk-back.
    (pts[j - 1].y < pts[j].y - 0.005 ||
      (pts[j - 1].y <= pts[j].y + 0.02 &&
        pts.slice(0, j).filter(q => pts[j].x - q.x <= 2.5 && q.y < pts[j].y - 0.05).length > 0)) &&
    pts[crossIdx].x - pts[j - 1].x <= MAX_WALKBACK_S
  )
    j--;
  if (j === 0) return pts[0].x;
  const a = pts[j - 1];
  const b = pts[j];
  // Walk-back stopped above the onset band (flat offset baseline
  // or window cap): the knee is b itself, never extrapolate the
  // 0.1 g line backwards through points that never were near it.
  if (a.y > ONSET_G || b.y <= a.y || b.x <= a.x) return b.x;
  const frac = Math.min(1, Math.max(0, (ONSET_G - a.y) / (b.y - a.y)));
  return a.x + frac * (b.x - a.x);
}

export function detectFirstDropSec(points) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const pts = points.filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y));
  if (pts.length < 2) return null;
  // Starts above threshold: untared cup, crossing unobserved.
  if (pts[0].y >= THRESHOLD_G) return null;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i - 1].y > THRESHOLD_G || pts[i].y <= THRESHOLD_G) continue;
    // The 2 g floor must be reached after this crossing -- an
    // earlier cup bump must not vouch for a later splash.
    const peakAfter = pts.slice(i).reduce((max, p) => Math.max(max, p.y), 0);
    if (peakAfter < MIN_FINAL_G) continue;
    // Sustained confirmation against scale spikes: at least two
    // of the next three readings stay up; a crossing too close to
    // the end of the recording to confirm is not reported.
    const next = pts.slice(i + 1, i + 4);
    if (next.length < 2) continue;
    const confirmed = next.filter(p => p.y >= CONFIRM_FLOOR_G).length;
    if (confirmed >= 2) return onsetSec(pts, i);
    // Spike: keep scanning for a later real crossing.
  }
  return null;
}

// Convenience for raw shot samples ({ t: ms, v: grams }).
export function firstDropSecFromSamples(samples) {
  if (!Array.isArray(samples)) return null;
  return detectFirstDropSec(
    samples
      .filter(s => Number.isFinite(s?.t) && Number.isFinite(s?.v))
      .map(s => ({ x: s.t / 1000, y: s.v }))
      .sort((a, b) => a.x - b.x),
  );
}
