// Remembers the last checkpoint reached in the last run (course seed + ledge
// index), so a reload on the game-over screen can still continue from it.

import { CHECKPOINT } from '../config.js';
import { isCheckpointIndex } from './world.js';

export class CheckpointStore {
  constructor(storage, key = CHECKPOINT.storageKey) {
    this.storage = storage;
    this.key = key;
  }

  /** { seed, index } or null if nothing (valid) is stored. */
  load() {
    try {
      const v = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (v && typeof v.seed === 'string' && Number.isInteger(v.index) && isCheckpointIndex(v.index)) return { seed: v.seed, index: v.index };
    } catch {
      /* corrupt: ignore */
    }
    return null;
  }

  save(seed, index) {
    try {
      this.storage.setItem(this.key, JSON.stringify({ seed: String(seed), index }));
    } catch {
      /* storage blocked */
    }
  }

  clear() {
    try {
      this.storage.removeItem(this.key);
    } catch {
      /* storage blocked */
    }
  }
}
