// Player settings: remappable keyboard and gamepad controls (solo and the two
// race players), the charge mode, and the accessibility switches (reduced
// motion, captions, larger text, high contrast). Validated on load and saved
// on every change; listeners hear every change so it applies at once.

import { SETTINGS } from '../config.js';
import { isClimber, DEFAULT_CLIMBER } from './climber.js';
import { isQuality } from './quality.js';
import { createMemoryStorage } from './scoring.js';

const clone = (v) => JSON.parse(JSON.stringify(v));
const isCode = (v) => typeof v === 'string' && /^[A-Za-z0-9]{1,24}$/.test(v);
const isButton = (v) => Number.isInteger(v) && v >= 0 && v < 32;

export function defaultSettings() {
  return {
    keys: clone(SETTINGS.keys),
    pad: clone(SETTINGS.pad),
    raceKeys: clone(SETTINGS.raceKeys),
    chargeMode: SETTINGS.chargeModes[0],
    reducedMotion: false,
    captions: false,
    largeText: false,
    highContrast: false,
    language: null, // null: the browser's language (strings.js pickLanguage)
    climbers: [DEFAULT_CLIMBER, DEFAULT_CLIMBER], // the climber of the solo game / race player 1, and of race player 2
    quality: null, // graphics level (core/quality.js), null until chosen
    qualitySource: null, // 'user' (picked in Settings) | 'auto' (chosen on the first launch) | null
  };
}

/** A valid settings object from anything (stored data): unknown or broken entries keep their default. */
export function sanitizeSettings(raw) {
  const out = defaultSettings();
  if (!raw || typeof raw !== 'object') return out;
  if (raw.keys && typeof raw.keys === 'object') {
    for (const action of Object.keys(out.keys)) {
      const v = raw.keys[action];
      if (Array.isArray(v) && v.length >= 1 && v.length <= 3 && v.every(isCode)) out.keys[action] = [...v];
    }
  }
  if (raw.pad && typeof raw.pad === 'object') {
    for (const action of Object.keys(out.pad)) if (isButton(raw.pad[action])) out.pad[action] = raw.pad[action];
  }
  if (Array.isArray(raw.raceKeys)) {
    out.raceKeys.forEach((p, i) => {
      const r = raw.raceKeys[i];
      if (!r || typeof r !== 'object') return;
      for (const action of Object.keys(p)) if (isCode(r[action])) p[action] = r[action];
    });
  }
  if (SETTINGS.chargeModes.includes(raw.chargeMode)) out.chargeMode = raw.chargeMode;
  for (const f of SETTINGS.flags) if (typeof raw[f] === 'boolean') out[f] = raw[f];
  if (SETTINGS.languages.includes(raw.language)) out.language = raw.language;
  if (isQuality(raw.quality) && ['user', 'auto'].includes(raw.qualitySource)) {
    out.quality = raw.quality;
    out.qualitySource = raw.qualitySource;
  }
  if (Array.isArray(raw.climbers)) out.climbers = out.climbers.map((d, i) => (isClimber(raw.climbers[i]) ? raw.climbers[i] : d));
  return out;
}

/**
 * Codes (or buttons) used by more than one action of a group.
 * @param {Object<string, string|number|Array>} map  action -> code / codes / button
 * @returns {Array<{ code, actions: string[] }>}
 */
export function conflicts(map) {
  const users = new Map();
  for (const [action, v] of Object.entries(map)) {
    for (const code of Array.isArray(v) ? v : [v]) {
      if (!users.has(code)) users.set(code, []);
      if (!users.get(code).includes(action)) users.get(code).push(action);
    }
  }
  return [...users.entries()].filter(([, a]) => a.length > 1).map(([code, actions]) => ({ code, actions }));
}

/** The race players' keys as one group (both players play at once). */
export function raceKeyMap(raceKeys) {
  const map = {};
  raceKeys.forEach((p, i) => {
    for (const [action, code] of Object.entries(p)) map[`p${i + 1}.${action}`] = code;
  });
  return map;
}

export class SettingsStore {
  constructor(storage = createMemoryStorage(), key = SETTINGS.storageKey) {
    this.storage = storage;
    this.key = key;
    this.listeners = [];
    this.#read();
  }

  #read() {
    let raw = null;
    try {
      const d = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (d && d.version === SETTINGS.formatVersion) raw = d.settings;
    } catch {
      /* corrupt: defaults */
    }
    this.s = sanitizeSettings(raw);
  }

  /** Read the settings again (another profile's storage) and tell every listener. */
  reload() {
    this.#read();
    for (const fn of this.listeners) fn(this.s);
  }

  get values() {
    return this.s;
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  #changed() {
    try {
      this.storage.setItem(this.key, JSON.stringify({ version: SETTINGS.formatVersion, settings: this.s }));
    } catch {
      /* not kept */
    }
    for (const fn of this.listeners) fn(this.s);
  }

  /** The player picks a graphics level (never overridden by the automatic choice). */
  setQuality(level) {
    if (!isQuality(level)) return false;
    this.s.quality = level;
    this.s.qualitySource = 'user';
    this.#changed();
    return true;
  }

  /** The automatic choice (core/quality.js decideQuality); refused once the player has picked one. */
  setAutoQuality(level) {
    if (!isQuality(level) || this.s.qualitySource === 'user') return false;
    this.s.quality = level;
    this.s.qualitySource = 'auto';
    this.#changed();
    return true;
  }

  /** Choose the climber of player 0 (solo, race player 1) or 1 (race player 2). */
  setClimber(player, id) {
    if (!isClimber(id) || !(player in this.s.climbers)) return false;
    this.s.climbers[player] = id;
    this.#changed();
    return true;
  }

  /** Bind a solo keyboard action to one key (replacing its keys). */
  remapKey(action, code) {
    if (!(action in this.s.keys) || !isCode(code)) return false;
    this.s.keys[action] = [code];
    this.#changed();
    return true;
  }

  /** Bind a gamepad action to a button. */
  remapPad(action, button) {
    if (!(action in this.s.pad) || !isButton(button)) return false;
    this.s.pad[action] = button;
    this.#changed();
    return true;
  }

  /** Bind a race player's action (left / right / charge) to a key. */
  remapRaceKey(player, action, code) {
    const p = this.s.raceKeys[player];
    if (!p || !(action in p) || !isCode(code)) return false;
    p[action] = code;
    this.#changed();
    return true;
  }

  /** Back to the default controls (the other options stay). */
  resetControls() {
    const d = defaultSettings();
    this.s.keys = d.keys;
    this.s.pad = d.pad;
    this.s.raceKeys = d.raceKeys;
    this.#changed();
  }

  set(name, value) {
    if (name === 'language') {
      if (value !== null && !SETTINGS.languages.includes(value)) return false;
      this.s.language = value;
      this.#changed();
      return true;
    }
    if (name === 'chargeMode' ? !SETTINGS.chargeModes.includes(value) : !SETTINGS.flags.includes(name) || typeof value !== 'boolean') return false;
    this.s[name] = value;
    this.#changed();
    return true;
  }

  /** Every clash, per group that is used at the same time: solo keys, gamepad, race keys. */
  get conflicts() {
    return {
      keys: conflicts(this.s.keys),
      pad: conflicts(this.s.pad),
      race: conflicts(raceKeyMap(this.s.raceKeys)),
    };
  }
}
