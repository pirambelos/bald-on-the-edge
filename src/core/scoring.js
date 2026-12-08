// Score = highest ledge index reached this run (the start ledge is 0).
// Best score persists through a storage object (localStorage in the browser,
// an in-memory fallback in tests or when storage is blocked).

import { STORAGE_KEY } from '../config.js';

export function createMemoryStorage(initial = {}) {
  const data = Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    getItem: (k) => (Object.hasOwn(data, k) ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
    removeItem: (k) => {
      delete data[k];
    },
    key: (i) => Object.keys(data)[i] ?? null,
    get length() {
      return Object.keys(data).length;
    },
  };
}

export function createBrowserStorage() {
  try {
    const ls = globalThis.localStorage;
    const probe = '__bote_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return createMemoryStorage();
  }
}

export class Scoreboard {
  constructor(storage = createMemoryStorage(), key = STORAGE_KEY) {
    this.storage = storage;
    this.key = key;
    this.score = 0;
    this.newBest = false;
    this.reload();
  }

  /** Read the best again (another profile's storage). */
  reload() {
    let stored = 0;
    try {
      stored = Number.parseInt(this.storage.getItem(this.key) ?? '0', 10);
    } catch {
      stored = 0;
    }
    this.best = Number.isFinite(stored) && stored > 0 ? stored : 0;
  }

  /**
   * Start counting a run. `start` is the ledge it starts on (a checkpoint run
   * starts above 0); with counts = false (a run continued from a checkpoint)
   * the score still rises but the best is never touched.
   */
  reset(start = 0, counts = true) {
    this.score = start;
    this.counts = counts;
    this.newBest = false;
  }

  /** Register reaching ledge `index`. Returns true if the score went up. */
  reach(index) {
    if (index <= this.score) return false;
    this.score = index;
    if (this.counts !== false && this.score > this.best) {
      this.best = this.score;
      this.newBest = true;
      this.save();
    }
    return true;
  }

  save() {
    try {
      this.storage.setItem(this.key, String(this.best));
    } catch {
      /* storage full or blocked: keep the in-memory best */
    }
  }
}
