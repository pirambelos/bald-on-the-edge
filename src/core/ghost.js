// Ghost of the best run.
//
// A run is replay data: { seed, score, reachTick, ticks, inputs, outfit }, where inputs
// are jumps { tick, type: 'jump', power, aimOffset } and grip changes
// { tick, type: 'grip', on } (holding the input hooks rope anchors), in the
// order they happened. Because the session advances in fixed ticks and records
// each input with its tick, re-applying the same inputs on the same seed
// reproduces the run exactly, rope swings included (GhostRunner). The ghost runs in its own Session with its own
// Course instance, so it can never touch the player or the player's ledges
// (a crumble it triggers happens only in its own copy of the course).
//
// GhostStore keeps the best run per seed in storage, validated on load and
// tagged with a fingerprint of the gameplay tuning: if the rules change, old
// ghosts would no longer replay exactly, so they are dropped.

import { PHYSICS, CHARGE, AIM, WORLD, CRUMBLE, LEDGE_WINDOW, KILL_WINDOW, SOLVER, GHOST, ROPE, CAP, WEATHER, MOTION, ROCKS, NIGHT, GOAT, BIRDS, BIOMES, CLIMBERS } from '../config.js';
import { hashSeed } from './rng.js';
import { sanitizeOutfit } from './outfit.js';
import { isClimber, DEFAULT_CLIMBER } from './climber.js';

/** The ghost store keeps the best run per course and climber. */
const runKey = (seed, climber = DEFAULT_CLIMBER) => (climber === DEFAULT_CLIMBER ? String(seed) : `${climber}|${seed}`);
import { Session } from './session.js';
import { Scoreboard, createMemoryStorage } from './scoring.js';

/** Identifies the gameplay rules a run was recorded under. */
export function rulesFingerprint() {
  return hashSeed(JSON.stringify({ PHYSICS, CHARGE, AIM, WORLD, CRUMBLE, LEDGE_WINDOW, KILL_WINDOW, SOLVER, ROPE, CAP, WEATHER, MOTION, ROCKS, NIGHT, GOAT, BIRDS, BIOMES, CLIMBERS })).toString(36);
}

const isInt = (v) => Number.isInteger(v) && v >= 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Is `a` a better run than `b`? Higher score wins; on a tie, reaching it sooner wins. */
export function betterRun(a, b) {
  if (!b) return true;
  if (a.score !== b.score) return a.score > b.score;
  return a.reachTick < b.reachTick;
}

function encodeRun(run) {
  return {
    seed: run.seed,
    score: run.score,
    reachTick: run.reachTick,
    ticks: run.ticks,
    outfit: run.outfit ?? null,
    climber: run.climber ?? DEFAULT_CLIMBER,
    inputs: run.inputs.map((e) => {
      if (e.type === 'jump') return [e.tick, 'j', e.power, e.aimOffset];
      if (e.type === 'grip') return [e.tick, 'g', e.on ? 1 : 0];
      return [e.tick, e.type === 'charge' ? 'c' : 'x'];
    }),
  };
}

function decodeInput(e) {
  if (!Array.isArray(e) || !isInt(e[0])) return null;
  if (e[1] === 'j' && e.length === 4 && isNum(e[2]) && isNum(e[3])) return { tick: e[0], type: 'jump', power: e[2], aimOffset: e[3] };
  if (e[1] === 'g' && e.length === 3 && (e[2] === 0 || e[2] === 1)) return { tick: e[0], type: 'grip', on: e[2] === 1 };
  if (e[1] === 'c' && e.length === 2) return { tick: e[0], type: 'charge' };
  if (e[1] === 'x' && e.length === 2) return { tick: e[0], type: 'cancel' };
  return null;
}

/** Parse a stored run; returns null if anything is malformed. */
function decodeRun(raw) {
  if (!raw || typeof raw.seed !== 'string' || !isInt(raw.score) || !isInt(raw.reachTick) || !isInt(raw.ticks)) return null;
  if (!Array.isArray(raw.inputs)) return null;
  const inputs = [];
  let last = -1;
  for (const e of raw.inputs) {
    const input = decodeInput(e);
    if (!input || input.tick < last) return null; // inputs are in time order
    last = input.tick;
    inputs.push(input);
  }
  // the outfit is cosmetic: missing or unknown items just fall back to the default
  return { seed: raw.seed, score: raw.score, reachTick: raw.reachTick, ticks: raw.ticks, inputs, outfit: sanitizeOutfit(raw.outfit), climber: isClimber(raw.climber) ? raw.climber : DEFAULT_CLIMBER };
}

export class GhostStore {
  constructor(storage = createMemoryStorage(), { key = GHOST.storageKey, enabledKey = GHOST.enabledKey, maxRuns = GHOST.maxRuns } = {}) {
    this.storage = storage;
    this.key = key;
    this.enabledKey = enabledKey;
    this.maxRuns = maxRuns;
    this.fingerprint = rulesFingerprint();
    this.runs = this.#load();
  }

  /** Read the ghosts again (another profile's storage). */
  reload() {
    this.runs = this.#load();
  }

  #load() {
    const runs = new Map();
    try {
      const data = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (!data || data.version !== GHOST.formatVersion || data.rules !== this.fingerprint || !Array.isArray(data.runs)) return runs;
      for (const raw of data.runs) {
        const run = decodeRun(raw);
        if (run && betterRun(run, runs.get(runKey(run.seed, run.climber)))) runs.set(runKey(run.seed, run.climber), run);
      }
    } catch {
      /* corrupt or unreadable storage: start without ghosts */
    }
    return runs;
  }

  #save() {
    const data = {
      version: GHOST.formatVersion,
      rules: this.fingerprint,
      runs: [...this.runs.values()].map(encodeRun),
    };
    try {
      this.storage.setItem(this.key, JSON.stringify(data));
    } catch {
      /* storage full or blocked: keep the ghosts in memory for this session */
    }
  }

  get enabled() {
    return this.storage.getItem(this.enabledKey) !== '0';
  }

  set enabled(on) {
    try {
      this.storage.setItem(this.enabledKey, on ? '1' : '0');
    } catch {
      /* ignore */
    }
  }

  /** The best run on a course with a climber (each climber races his own ghost). */
  forSeed(seed, climber = DEFAULT_CLIMBER) {
    return this.runs.get(runKey(seed, climber)) ?? null;
  }

  /** The best run over all seeds accepted by `filter` with a climber (the course a ghost race uses by default). */
  best(filter = () => true, climber = DEFAULT_CLIMBER) {
    let best = null;
    for (const run of this.runs.values()) if (run.climber === climber && filter(run.seed) && betterRun(run, best)) best = run;
    return best;
  }

  /** Keep `run` if it beats the stored run for its seed. Returns true if saved. */
  offer(run) {
    if (!run || run.score <= 0 || run.startIndex > 0 || run.tutorial) return false; // checkpoint and tutorial runs never become ghosts
    const clean = decodeRun(encodeRun(run));
    if (!clean || !betterRun(clean, this.forSeed(clean.seed, clean.climber))) return false;
    this.runs.set(runKey(clean.seed, clean.climber), clean);
    if (this.runs.size > this.maxRuns) {
      // drop the weakest run that is not the one just saved
      let worst = null;
      for (const r of this.runs.values()) {
        if (r !== clean && (!worst || betterRun(worst, r))) worst = r;
      }
      if (worst) this.runs.delete(runKey(worst.seed, worst.climber));
    }
    this.#save();
    return true;
  }
}

/** Replays a recorded run in its own Session, tick for tick. */
export class GhostRunner {
  constructor(run, { physics = PHYSICS } = {}) {
    this.run = run;
    this.session = new Session({ scoreboard: new Scoreboard(createMemoryStorage()), physics });
    // from where the run started (a checkpoint run starts there), with the same checkpoint rule (daily: none)
    this.session.start(run.seed, { startIndex: run.startIndex ?? 0, checkpoints: run.checkpoints ?? true, outfit: run.outfit ?? null, climber: run.climber ?? DEFAULT_CLIMBER });
    this.next = 0; // index of the next input to apply
    this.desynced = false; // a recorded jump could not be applied (should never happen)
  }

  get finished() {
    return this.session.state === 'over';
  }

  /** Advance the ghost until its tick count reaches `tick` (the player's tick). */
  advanceTo(tick) {
    const s = this.session;
    const inputs = this.run.inputs;
    while (s.tick < tick && s.state !== 'over') {
      while (this.next < inputs.length && inputs[this.next].tick === s.tick) {
        const e = inputs[this.next++];
        if (e.type === 'grip') s.setGrip(e.on);
        else if (e.type === 'charge') s.beginCharge();
        else if (e.type === 'cancel') s.cancelCharge();
        else if (!s.jump(e.power, e.aimOffset)) this.desynced = true;
      }
      s.step();
    }
    s.drainEvents(); // nobody listens to the ghost's events; don't let them pile up
  }
}
