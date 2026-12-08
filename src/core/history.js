// Run history and lifetime statistics.
//
// HistoryStore keeps the last HISTORY.maxRuns runs (newest first) with their
// date, course, mode, ledge reached, time and how they ended, and lifetime
// totals (runs, jumps, ledges climbed, falls by cause, rope swings, rocks
// dodged, the best run per biome) that outlive the dropped runs. The newest
// HISTORY.maxReplays runs keep a replay: the run as a challenge code (course
// and every input), so the fall replay can be rebuilt exactly by running it
// again (rerun). Everything fits a fixed storage budget: replays, then the
// oldest runs, are dropped first. Clearing needs an explicit confirmation.

import { HISTORY, PHYSICS } from '../config.js';
import { createMemoryStorage } from './scoring.js';
import { zoneAt } from './biome.js';
import { isClimber, DEFAULT_CLIMBER } from './climber.js';

const CAUSES = ['missed', 'bonked', 'slipped', 'crumbled', 'rocked', 'goat', 'unknown'];

export function emptyTotals() {
  return { runs: 0, jumps: 0, ledges: 0, swings: 0, dodged: 0, falls: {}, best: {} };
}

const isCount = (v) => Number.isInteger(v) && v >= 0;

/** A clean history entry from anything (stored data), or null. */
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  if (!isCount(e.id) || !Number.isFinite(e.date) || typeof e.seed !== 'string' || !HISTORY.modes.includes(e.mode)) return null;
  if (!isCount(e.score) || !isCount(e.startIndex ?? 0) || !Number.isFinite(e.time) || typeof e.cause !== 'string') return null;
  return {
    id: e.id,
    date: e.date,
    seed: e.seed,
    mode: e.mode,
    startIndex: e.startIndex ?? 0,
    score: e.score,
    time: e.time,
    cause: e.cause,
    winner: isCount(e.winner) ? e.winner : null,
    jumps: isCount(e.jumps) ? e.jumps : 0,
    swings: isCount(e.swings) ? e.swings : 0,
    dodged: isCount(e.dodged) ? e.dodged : 0,
    code: typeof e.code === 'string' ? e.code : null,
    climber: isClimber(e.climber) ? e.climber : DEFAULT_CLIMBER,
    climber2: isClimber(e.climber2) ? e.climber2 : null, // the race: player 2's
  };
}

export class HistoryStore {
  constructor(storage = createMemoryStorage(), { key = HISTORY.storageKey, maxRuns = HISTORY.maxRuns, maxReplays = HISTORY.maxReplays, budget = HISTORY.budget } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxRuns = maxRuns;
    this.maxReplays = maxReplays;
    this.budget = budget;
    this.reload();
  }

  /** Read the history again (another profile's storage). */
  reload() {
    this.runs = [];
    this.totals = emptyTotals();
    this.nextId = 1;
    this.#load();
  }

  #load() {
    try {
      const d = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (!d || d.version !== HISTORY.formatVersion) return;
      this.runs = (Array.isArray(d.runs) ? d.runs : []).map(cleanEntry).filter(Boolean).slice(0, this.maxRuns);
      const t = d.totals ?? {};
      const tot = emptyTotals();
      for (const k of ['runs', 'jumps', 'ledges', 'swings', 'dodged']) if (isCount(t[k])) tot[k] = t[k];
      if (t.falls && typeof t.falls === 'object') for (const c of Object.keys(t.falls)) if (isCount(t.falls[c])) tot.falls[c] = t.falls[c];
      if (t.best && typeof t.best === 'object') {
        for (const [z, b] of Object.entries(t.best)) if (b && isCount(b.score) && Number.isFinite(b.date)) tot.best[z] = { score: b.score, date: b.date, seed: String(b.seed ?? ''), mode: String(b.mode ?? 'normal') };
      }
      this.totals = tot;
      this.nextId = Math.max(0, ...this.runs.map((r) => r.id)) + 1;
    } catch {
      /* unreadable: start empty */
    }
  }

  #serialize() {
    return JSON.stringify({ version: HISTORY.formatVersion, runs: this.runs, totals: this.totals });
  }

  #save() {
    // the storage budget: drop replays from the oldest run up, then the oldest runs
    let data = this.#serialize();
    for (let i = this.runs.length - 1; data.length > this.budget && i >= 0; i--) {
      if (this.runs[i].code) {
        this.runs[i].code = null;
        data = this.#serialize();
      }
    }
    while (data.length > this.budget && this.runs.length > 1) {
      this.runs.pop();
      data = this.#serialize();
    }
    try {
      this.storage.setItem(this.key, data);
    } catch {
      /* storage full or blocked: kept for this session */
    }
    return data.length;
  }

  /**
   * Add a finished run (newest first) and count it in the lifetime totals.
   * @param {object} r  { date, seed, mode, startIndex, score, time (s), cause, winner?, jumps, swings, dodged, code? }
   */
  record(r) {
    const e = cleanEntry({ ...r, id: this.nextId++ });
    if (!e) return null;
    this.runs.unshift(e);
    if (this.runs.length > this.maxRuns) this.runs.length = this.maxRuns;
    this.runs.forEach((run, i) => {
      if (i >= this.maxReplays) run.code = null; // only the newest keep a replay
    });
    const t = this.totals;
    t.runs++;
    t.jumps += e.jumps;
    t.ledges += Math.max(0, e.score - e.startIndex);
    t.swings += e.swings;
    t.dodged += e.dodged;
    if (e.mode !== 'race') {
      const cause = CAUSES.includes(e.cause) ? e.cause : 'unknown';
      t.falls[cause] = (t.falls[cause] ?? 0) + 1;
      const zone = zoneAt(e.score);
      const best = t.best[zone];
      if (!best || e.score > best.score) t.best[zone] = { score: e.score, date: e.date, seed: e.seed, mode: e.mode };
    }
    this.#save();
    return e;
  }

  /** The ledge reached over the kept runs, oldest first (the chart). */
  get chart() {
    return this.runs.map((r) => r.score).reverse();
  }

  /** Bytes (characters) the history takes in storage. */
  get size() {
    return this.#serialize().length;
  }

  /** Forget every run and the lifetime totals - only with `confirmed` (the screen asks first). */
  clear(confirmed) {
    if (confirmed !== true) return false;
    this.runs = [];
    this.totals = emptyTotals();
    this.#save();
    return true;
  }
}

/**
 * The list as shown: filtered by mode and ending, sorted.
 * @param {object} q  { sort: 'date' | 'score' | 'time', dir: 'desc' | 'asc', mode: 'all' | mode, cause: 'all' | cause }
 */
export function queryRuns(runs, { sort = 'date', dir = 'desc', mode = 'all', cause = 'all' } = {}) {
  const key = sort === 'score' ? (r) => r.score : sort === 'time' ? (r) => r.time : (r) => r.date;
  const sign = dir === 'asc' ? 1 : -1;
  return runs
    .filter((r) => (mode === 'all' || r.mode === mode) && (cause === 'all' || r.cause === cause))
    .sort((a, b) => sign * (key(a) - key(b)) || sign * (a.id - b.id));
}

/** The mode of a solo run as the history lists it. */
export function runMode({ challenge = false, daily = false, startIndex = 0 }) {
  if (challenge) return 'challenge';
  if (daily) return 'daily';
  return startIndex > 0 ? 'checkpoint' : 'normal';
}

/**
 * Run a recorded run (a decoded challenge code: seed, startIndex,
 * checkpoints, outfit, inputs, ticks) again in `session`, tick for tick, to
 * its end: the session then stands where the original ended, and anything
 * listening to its ticks (a fall recorder) saw the same moments.
 */
export function rerun(session, run) {
  session.start(run.seed, { startIndex: run.startIndex ?? 0, checkpoints: run.checkpoints ?? true, outfit: run.outfit ?? null, climber: run.climber });
  const inputs = run.inputs;
  let next = 0;
  const maxTicks = run.ticks + Math.ceil(PHYSICS.maxFlightTime / PHYSICS.dt) + 10;
  while (session.state !== 'over' && session.tick < maxTicks) {
    while (next < inputs.length && inputs[next].tick === session.tick) {
      const e = inputs[next++];
      if (e.type === 'grip') session.setGrip(e.on);
      else if (e.type === 'charge') session.beginCharge();
      else if (e.type === 'cancel') session.cancelCharge();
      else session.jump(e.power, e.aimOffset);
    }
    session.step();
  }
  return session;
}
