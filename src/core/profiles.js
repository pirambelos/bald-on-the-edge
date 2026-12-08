// Local player profiles. Each profile keeps its own copy of everything the
// game stores (bests, ghosts, achievements and outfits, history, daily
// results, tutorial, climber, settings, sound): the stores keep their usual
// keys and read and write them through `storage`, a view that maps every game
// key onto the active profile's (PROFILES.dataPrefix + id + '.' + suffix).
//
// Migration: on the first launch with profiles (no index yet) every key from
// before moves into a first profile named PROFILES.firstName; a value that is
// corrupt (PROFILES.legacy says what each should look like) is dropped, so its
// store starts empty. The index is written before the old keys are removed,
// so the old keys are never read again, even if removing them fails.

import { PROFILES } from '../config.js';

const isCount = (v) => /^\d+$/.test(v);
const VALID = {
  count: isCount,
  flag: (v) => v === '0' || v === '1',
  number: (v) => v.trim() !== '' && Number.isFinite(Number(v)),
  text: () => true,
  json: (v) => {
    try {
      JSON.parse(v);
      return true;
    } catch {
      return false;
    }
  },
};

/** Is a stored value from before profiles sound? (unknown keys are kept as they are) */
export function legacyValueOk(suffix, value) {
  if (typeof value !== 'string') return false;
  const kind = PROFILES.legacy[suffix];
  return kind ? VALID[kind](value) : true;
}

/** A profile name: trimmed, control characters removed; null unless 1..maxName characters. */
export function cleanProfileName(name) {
  const s = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .trim();
  const n = [...s].length;
  return n >= 1 && n <= PROFILES.maxName ? s : null;
}

/** Every key in a storage (localStorage or createMemoryStorage). */
export function storageKeys(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k !== null) keys.push(k);
  }
  return keys;
}

export class ProfilesStore {
  constructor(storage) {
    this.base = storage;
    this.listeners = [];
    this.migrated = []; // the old keys moved into the first profile on this launch
    this.dropped = []; // old keys whose value was corrupt
    this.#load();
    /** The active profile's storage, for every store of the game. */
    this.storage = this.view(() => this.activeId);
  }

  // --- the index -------------------------------------------------------------

  #load() {
    let d = null;
    try {
      d = JSON.parse(this.base.getItem(PROFILES.indexKey) ?? 'null');
    } catch {
      d = undefined; // unreadable index: rebuilt below from the profile keys
    }
    if (d === null) return this.#migrate();
    const list = [];
    if (d && d.version === PROFILES.formatVersion && Array.isArray(d.list)) {
      for (const p of d.list) {
        const name = cleanProfileName(p?.name);
        if (typeof p?.id === 'string' && /^p\d+$/.test(p.id) && name && !list.some((q) => q.id === p.id) && list.length < PROFILES.max) list.push({ id: p.id, name });
      }
    }
    if (!list.length) list.push(...this.#recover());
    this.list = list;
    this.next = Math.max(Number.isInteger(d?.next) ? d.next : 1, ...list.map((p) => Number(p.id.slice(1)) + 1));
    this.activeId = list.some((p) => p.id === d?.active) ? d.active : list[0].id;
    this.#save();
  }

  /** A lost index: the profiles whose data is still there (else one empty profile). */
  #recover() {
    const ids = new Set();
    try {
      for (const k of storageKeys(this.base)) {
        const m = k.startsWith(PROFILES.dataPrefix) && /^(p\d+)\./.exec(k.slice(PROFILES.dataPrefix.length));
        if (m) ids.add(m[1]);
      }
    } catch {
      /* not enumerable */
    }
    const list = [...ids].slice(0, PROFILES.max).map((id, i) => ({ id, name: i ? `${PROFILES.firstName} ${i + 1}` : PROFILES.firstName }));
    return list.length ? list : [{ id: 'p1', name: PROFILES.firstName }];
  }

  /** First launch with profiles: everything stored before goes into the first profile. */
  #migrate() {
    const id = 'p1';
    this.list = [{ id, name: PROFILES.firstName }];
    this.activeId = id;
    this.next = 2;
    let old = [];
    try {
      old = storageKeys(this.base).filter((k) => k.startsWith(PROFILES.prefix) && k !== PROFILES.indexKey && !k.startsWith(PROFILES.dataPrefix));
      for (const k of old) {
        const suffix = k.slice(PROFILES.prefix.length);
        const value = this.base.getItem(k);
        if (legacyValueOk(suffix, value)) {
          this.base.setItem(this.#key(id, suffix), value);
          this.migrated.push(k);
        } else this.dropped.push(k);
      }
    } catch {
      /* unreadable storage: the profile starts empty */
    }
    this.#save(); // from here on the old keys are never read
    for (const k of old) {
      try {
        this.base.removeItem(k);
      } catch {
        /* blocked: left behind, never read */
      }
    }
  }

  #save() {
    try {
      this.base.setItem(PROFILES.indexKey, JSON.stringify({ version: PROFILES.formatVersion, active: this.activeId, next: this.next, list: this.list }));
    } catch {
      /* not kept */
    }
  }

  #changed(kind) {
    this.#save();
    for (const fn of this.listeners) fn(kind, this);
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  // --- keys and storage views -----------------------------------------------------

  #key(id, suffix) {
    return `${PROFILES.dataPrefix}${id}.${suffix}`;
  }

  /** The game key `key` as stored for profile `id` (other keys are left as they are). */
  keyFor(id, key) {
    return key.startsWith(PROFILES.prefix) ? this.#key(id, key.slice(PROFILES.prefix.length)) : key;
  }

  /** A storage that reads and writes profile `id`'s data (a function: whichever id it gives at the time). */
  view(id) {
    const at = typeof id === 'function' ? id : () => id;
    const base = this.base;
    return {
      getItem: (k) => base.getItem(this.keyFor(at(), k)),
      setItem: (k, v) => base.setItem(this.keyFor(at(), k), v),
      removeItem: (k) => base.removeItem(this.keyFor(at(), k)),
    };
  }

  #dataKeys(id) {
    const head = `${PROFILES.dataPrefix}${id}.`;
    return storageKeys(this.base).filter((k) => k.startsWith(head));
  }

  // --- the profiles ------------------------------------------------------------------

  get active() {
    return this.list.find((p) => p.id === this.activeId);
  }

  get(id) {
    return this.list.find((p) => p.id === id) ?? null;
  }

  get canCreate() {
    return this.list.length < PROFILES.max;
  }

  get canDelete() {
    return this.list.length > 1;
  }

  /** A new, empty profile (not switched to). Null if the name is not 1..16 characters or there are 4. */
  create(name) {
    const clean = cleanProfileName(name);
    if (!clean || !this.canCreate) return null;
    const p = { id: `p${this.next++}`, name: clean };
    this.list.push(p);
    this.#changed('create');
    return { ...p };
  }

  rename(id, name) {
    const p = this.get(id);
    const clean = cleanProfileName(name);
    if (!p || !clean) return false;
    p.name = clean;
    this.#changed('rename');
    return true;
  }

  /** Make `id` the active profile (the game then reloads its stores). */
  switchTo(id) {
    if (!this.get(id)) return false;
    if (id === this.activeId) return true;
    this.activeId = id;
    this.#changed('switch');
    return true;
  }

  /**
   * Delete a profile and all of its data. The last profile cannot be deleted;
   * deleting the active one switches to the first other. Returns
   * { ok, switched }.
   */
  remove(id) {
    if (!this.get(id) || !this.canDelete) return { ok: false, switched: false };
    for (const k of this.#dataKeys(id)) {
      try {
        this.base.removeItem(k);
      } catch {
        /* blocked */
      }
    }
    this.list = this.list.filter((p) => p.id !== id);
    const switched = id === this.activeId;
    if (switched) this.activeId = this.list[0].id;
    this.#changed(switched ? 'switch' : 'delete');
    return { ok: true, switched };
  }

  /** Everything stored for one profile: { id, name, data: { suffix: value } } (null if no such profile). */
  exportProfile(id = this.activeId) {
    const p = this.get(id);
    if (!p) return null;
    const head = `${PROFILES.dataPrefix}${id}.`;
    const data = {};
    for (const k of this.#dataKeys(id).sort()) data[k.slice(head.length)] = this.base.getItem(k);
    return { id: p.id, name: p.name, data };
  }
}
