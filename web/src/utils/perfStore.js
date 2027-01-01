// Machine capability measured by the performance wizard (blind-basket
// max pressure / t90, open-path flow vs scale). Stored on this device
// only via safeStorage (memory fallback when storage is restricted),
// never synced to the machine. Key kept as Claude's coffee.perf.v1.
import { safeStorage } from './safeStorage.js';

const KEY = 'coffee.perf.v1';

export function loadPerf() {
  try {
    const raw = JSON.parse(safeStorage.getItem(KEY));
    if (!raw || typeof raw !== 'object') return { flows: {} };
    const num = v => (Number.isFinite(v) && v > 0 ? v : undefined);
    const flows = {};
    if (raw.flows && typeof raw.flows === 'object') {
      for (const [k, v] of Object.entries(raw.flows)) {
        if (v && Number.isFinite(v.actual)) flows[k] = { actual: v.actual, est: v.est };
      }
    }
    return { maxBar: num(raw.maxBar), t90: num(raw.t90), flows, restUntil: raw.restUntil || 0, blindCount: raw.blindCount || 0, date: raw.date };
  } catch {
    return { flows: {} };
  }
}

export function savePerf(patch) {
  const next = { ...loadPerf(), ...patch, date: new Date().toISOString() };
  safeStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function clearPerf() {
  safeStorage.removeItem(KEY);
}

// Curve pressure cap from measured max: only when the machine proved
// it can reach a sane brew pressure; a low reading means check leaks,
// not cap curves to a broken value.
export function perfPressureCap(perf = loadPerf()) {
  return perf.maxBar >= 8.5 ? Math.floor(Math.min(9.5, perf.maxBar - 0.5) * 10) / 10 : null;
}

export function perfSummary(perf = loadPerf()) {
  const parts = [];
  if (perf.maxBar) parts.push(`最高 ${perf.maxBar.toFixed(1)} bar`);
  if (perf.t90) parts.push(`建压约 ${perf.t90.toFixed(1)} s`);
  Object.entries(perf.flows || {}).forEach(([set, v]) =>
    parts.push(`设 ${set} → 实测 ${v.actual.toFixed(1)} ml/s`));
  return parts.join(' · ');
}

export function perfAiHint(perf = loadPerf()) {
  const summary = perfSummary(perf);
  if (!summary) return '';
  const cap = perfPressureCap(perf);
  return `本机实测（低压开放水路流量，不代表 6–9 bar，不要推测高压流量）：${summary}。${cap ? `任何阶段压力不得超过 ${cap} bar。` : ''}`;
}
