// Daily climb: one course per UTC day (the same for every player), three
// attempts, the best attempt is the day's score, a 7-day history and a streak.
//
// Robust to clocks and time zones:
//  - days are UTC calendar dates computed from epoch milliseconds, so a time
//    zone change never moves the day;
//  - an attempt belongs to the day it started on, even if it ends after midnight;
//  - "today" never goes backwards: it is the later of the clock's UTC date and
//    the latest day already recorded, so setting the clock back across
//    midnight neither reopens a finished day nor scrambles the history;
//  - the streak and history are computed from date keys, not from timestamps.
// The clock is injectable for tests.

import { DAILY } from '../config.js';

const DAY_MS = 86400000;
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** UTC calendar date of an instant, as 'YYYY-MM-DD'. */
export function dayKey(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Midnight UTC at the start of a day key, in epoch ms. */
export function dayStart(key) {
  return Date.parse(`${key}T00:00:00Z`);
}

export function addDays(key, n) {
  return dayKey(dayStart(key) + n * DAY_MS);
}

export const dailySeed = (key) => `${DAILY.seedPrefix}${key}`;
export const isDailySeed = (seed) => String(seed).startsWith(DAILY.seedPrefix);

/** 'HH:MM:SS' for a duration in ms (clamped at zero). */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v) => String(v).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export class DailyStore {
  constructor(storage, { now = () => Date.now(), key = DAILY.storageKey } = {}) {
    this.storage = storage;
    this.now = now;
    this.key = key;
    this.reload();
  }

  /** Read the results again (another profile's storage). */
  reload() {
    this.days = new Map(); // key -> { attempts, best }
    this.latest = null; // latest day key ever seen
    this.#load();
  }

  #load() {
    try {
      const data = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (!data || data.version !== DAILY.formatVersion || typeof data.days !== 'object' || data.days === null) return;
      for (const [k, v] of Object.entries(data.days)) {
        if (!KEY_RE.test(k) || !v) continue;
        const attempts = Number.isInteger(v.attempts) ? Math.min(Math.max(v.attempts, 0), DAILY.attempts) : 0;
        const best = Number.isInteger(v.best) && v.best >= 0 ? v.best : null;
        this.days.set(k, { attempts, best });
      }
      if (typeof data.latest === 'string' && KEY_RE.test(data.latest)) this.latest = data.latest;
    } catch {
      /* corrupt storage: start fresh */
    }
  }

  #save() {
    // forget days older than keepDays before today
    const cutoff = addDays(this.today(), -DAILY.keepDays);
    for (const k of this.days.keys()) if (k < cutoff) this.days.delete(k);
    const data = { version: DAILY.formatVersion, latest: this.latest, days: Object.fromEntries(this.days) };
    try {
      this.storage.setItem(this.key, JSON.stringify(data));
    } catch {
      /* storage blocked: keep it for this session */
    }
  }

  /** Today's day key; never earlier than a day already recorded. */
  today() {
    const clock = dayKey(this.now());
    return this.latest && this.latest > clock ? this.latest : clock;
  }

  /** Milliseconds until the next daily course (the day after today()). */
  msUntilNext() {
    return dayStart(addDays(this.today(), 1)) - this.now();
  }

  day(key) {
    return this.days.get(key) ?? { attempts: 0, best: null };
  }

  attemptsLeft(key = this.today()) {
    return DAILY.attempts - this.day(key).attempts;
  }

  /**
   * Use one of today's attempts. Returns { key, seed, attempt } or null if
   * none are left. The attempt counts from the start, so reloading mid-run
   * does not give it back.
   */
  startAttempt() {
    const key = this.today();
    const d = this.day(key);
    if (d.attempts >= DAILY.attempts) return null;
    d.attempts++;
    this.days.set(key, d);
    if (!this.latest || key > this.latest) this.latest = key;
    this.#save();
    return { key, seed: dailySeed(key), attempt: d.attempts };
  }

  /** Record a finished attempt's score for the day it started on. */
  finishAttempt(key, score) {
    const d = this.day(key);
    if (d.best === null || score > d.best) d.best = score;
    this.days.set(key, d);
    this.#save();
    return d.best;
  }

  /** The last `n` days ending today, oldest first: [{ key, best, attempts }]. */
  history(n = DAILY.historyDays) {
    const today = this.today();
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const key = addDays(today, -i);
      const d = this.day(key);
      out.push({ key, best: d.best, attempts: d.attempts });
    }
    return out;
  }

  /**
   * Consecutive days with at least one attempt, ending today (or yesterday,
   * if today has not been played yet, so the streak isn't lost before you play).
   */
  streak() {
    let key = this.today();
    if (this.day(key).attempts === 0) key = addDays(key, -1);
    let n = 0;
    while (this.day(key).attempts > 0) {
      n++;
      key = addDays(key, -1);
    }
    return n;
  }
}
