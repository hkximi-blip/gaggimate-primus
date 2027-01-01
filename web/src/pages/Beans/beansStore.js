// Bean inventory is frontend-local only: the machine exposes no bean
// API, so stock lives in this browser's localStorage and never syncs
// with the machine. Export/import JSON is the way to move devices.
import { safeStorage } from '../../utils/safeStorage.js';
export const BEANS_STORAGE_KEY = 'gaggimate.beans.v1';

const EMPTY_STATE = { beans: [], activeId: null, doseGrams: 18 };

function sanitizeBean(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  const num = value => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  const str = value => (typeof value === 'string' ? value : '');
  const date = value => {
    const m = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])
      ? value
      : '';
  };
  const days = (value, fallback) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newBeanId(),
    name,
    roaster: str(raw.roaster),
    origin: str(raw.origin),
    roastDate: date(raw.roastDate),
    totalGrams: num(raw.totalGrams),
    remainingGrams: num(raw.remainingGrams),
    roastLevel: str(raw.roastLevel),
    process: str(raw.process),
    flavors: str(raw.flavors),
    notes: str(raw.notes),
    // Three-pane layout fields; absent in older saves, so every one
    // falls back instead of dropping the bean (backward compatible).
    batch: str(raw.batch),
    purchaseDate: date(raw.purchaseDate),
    openedDate: date(raw.openedDate),
    restDays: days(raw.restDays, 5),
    tasteDays: days(raw.tasteDays, 30),
  };
}

export function newBeanId() {
  return `bean-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function sanitizeState(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATE };
  const seenIds = new Set();
  const beans = (Array.isArray(raw.beans) ? raw.beans.map(sanitizeBean).filter(Boolean) : []).filter(
    bean => (seenIds.has(bean.id) ? false : (seenIds.add(bean.id), true)),
  );
  const activeId = beans.some(bean => bean.id === raw.activeId) ? raw.activeId : null;
  const dose = Number(raw.doseGrams);
  return {
    beans,
    activeId,
    doseGrams: Number.isFinite(dose) && dose > 0 ? dose : EMPTY_STATE.doseGrams,
  };
}

export function loadBeansState() {
  try {
    const raw = safeStorage.getItem(BEANS_STORAGE_KEY);
    return raw ? sanitizeState(JSON.parse(raw)) : { ...EMPTY_STATE };
  } catch {
    return { ...EMPTY_STATE };
  }
}

export function saveBeansState(state) {
  try {
    const storage = safeStorage;
    if (!storage) return false;
    storage.setItem(BEANS_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false; // caller surfaces this; never pretend it saved
  }
}

// Whole days between the roast date and today (local time); null when
// the roast date is missing or unparsable.
export function restingDays(roastDate, today = new Date()) {
  if (!roastDate) return null;
  const roasted = new Date(`${roastDate}T00:00:00`);
  if (Number.isNaN(roasted.getTime())) return null;
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((startOfToday - roasted) / 86400000);
}

// Freshness phase from roast date: resting until restDays, then the
// tasting window runs until tasteDays after roasting (rest included,
// matching the HOYI reference: day 10 of 养豆5/赏味30 leaves 20 days).
export function beanFreshness(bean, today = new Date()) {
  const days = restingDays(bean.roastDate, today);
  const restDays = bean.restDays > 0 ? bean.restDays : 5;
  const tasteDays = bean.tasteDays > restDays ? bean.tasteDays : restDays + 1;
  if (days === null)
    return { days, restDays, tasteDays, phase: null, label: '未知 · 缺烘焙日期', tasteLeft: null };
  if (days < 0)
    return { days, restDays, tasteDays, phase: null, label: '未知 · 烘焙日期在未来', tasteLeft: null };
  if (days < restDays)
    return {
      days,
      restDays,
      tasteDays,
      phase: 'resting',
      label: `养豆第 ${days} 天`,
      tasteLeft: tasteDays - days,
    };
  if (days <= tasteDays)
    return {
      days,
      restDays,
      tasteDays,
      phase: 'tasting',
      label: '赏味期',
      tasteLeft: tasteDays - days,
    };
  return { days, restDays, tasteDays, phase: 'past', label: '已过赏味', tasteLeft: 0 };
}

// Backup reminder: beans live only in this browser, so track the
// last export (time + content hash) and warn when there is data
// that was never exported, changed since export, or exported
// long ago.
export const BEANS_BACKUP_KEY = 'gaggimate.beansBackup.v1';
const BACKUP_STALE_MS = 30 * 24 * 3600 * 1000;

function beansHash(state) {
  const text = JSON.stringify(state);
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return `${text.length}:${h}`;
}

export function markBeansExported(state) {
  try {
    safeStorage.setItem(
      BEANS_BACKUP_KEY,
      JSON.stringify({ exportedAt: Date.now(), hash: beansHash(state) }),
    );
  } catch {
    // reminder just stays on; export itself already happened
  }
}

// Returns reminder text or null when backup is fresh.
export function beansBackupReminder(state, now = Date.now()) {
  if (!state?.beans?.length) return null;
  let meta = null;
  try {
    meta = JSON.parse(safeStorage.getItem(BEANS_BACKUP_KEY) || 'null');
  } catch {
    meta = null;
  }
  if (!meta?.exportedAt) return '豆仓还没导出备份过，数据只在这台浏览器里，清缓存会丢。';
  if (meta.hash !== beansHash(state)) return '豆仓有未导出的修改，建议导出备份。';
  if (now - meta.exportedAt > BACKUP_STALE_MS) return '豆仓备份已超过 30 天，建议重新导出一份。';
  return null;
}
