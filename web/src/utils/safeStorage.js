// Storage that never throws. Some preview/sandbox iframes block
// localStorage entirely — even reading window.localStorage raises
// a SecurityError, which used to hang the app on its loading
// screen. Probe once; when real storage is unavailable, fall back
// to an in-memory map so every page still opens and works for
// this session. `storagePersistent` lets the UI say plainly that
// data will not survive a refresh.

function probe(kind) {
  try {
    const store = globalThis.window?.[kind];
    if (!store) return null;
    const testKey = '__gaggimate_storage_probe__';
    store.setItem(testKey, '1');
    const ok = store.getItem(testKey) === '1';
    store.removeItem(testKey);
    return ok ? store : null;
  } catch {
    return null;
  }
}

function makeStorage(kind) {
  const real = probe(kind);
  const memory = new Map();
  // If real storage starts failing mid-session (quota, revoked),
  // degrade to memory instead of throwing into page code.
  let degraded = !real;
  return {
    get persistent() {
      return !degraded;
    },
    getItem(key) {
      if (!degraded) {
        try {
          return real.getItem(key);
        } catch {
          degraded = true;
        }
      }
      return memory.has(key) ? memory.get(key) : null;
    },
    setItem(key, value) {
      if (!degraded) {
        try {
          real.setItem(key, String(value));
          return;
        } catch {
          degraded = true;
        }
      }
      memory.set(key, String(value));
    },
    removeItem(key) {
      if (!degraded) {
        try {
          real.removeItem(key);
          return;
        } catch {
          degraded = true;
        }
      }
      memory.delete(key);
    },
    keys() {
      if (!degraded) {
        try {
          return Object.keys(real);
        } catch {
          degraded = true;
        }
      }
      return [...memory.keys()];
    },
  };
}

export const safeStorage = makeStorage('localStorage');
export const safeSessionStorage = makeStorage('sessionStorage');

// True when local data (beans, drafts, AI key…) really persists.
export function storagePersistent() {
  return safeStorage.persistent;
}
