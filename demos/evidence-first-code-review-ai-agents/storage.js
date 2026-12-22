// localStorage wrapped in try/catch: private modes, sandboxed frames and
// disabled storage throw on access. Nothing here ever leaves the browser.

export function createStore(win = window) {
  let storage = null;
  try {
    storage = win.localStorage;
    const probe = '__efr_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
  } catch {
    storage = null;
  }

  return {
    available: storage !== null,
    get(key, fallback = null) {
      if (!storage) return fallback;
      try {
        const raw = storage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      if (!storage) return false;
      try {
        storage.setItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      if (!storage) return;
      try {
        storage.removeItem(key);
      } catch {
        // Ignore: nothing to clean up.
      }
    },
  };
}
