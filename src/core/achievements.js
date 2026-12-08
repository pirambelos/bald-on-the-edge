// Achievements and the wardrobe's saved progress.
//
// ProgressStore keeps, in storage: the unlocked achievements, the all-time
// counters ("total" stats) and the chosen outfit of each player. Items are
// unlocked by achievements (config.js ACHIEVEMENTS: each one is a stat
// reaching a goal and rewards one item; OUTFIT.free items are always there).
//
// AchievementTracker turns session events into stats and unlocks: Game feeds
// it the live session's events (and the race result); it returns what was
// newly unlocked so the game can announce it. Pure: no DOM, no three.js.

import { ACHIEVEMENTS, OUTFIT, NIGHT } from '../config.js';
import { nightAt } from './night.js';
import { rimStartFor } from './physics.js';
import { createMemoryStorage } from './scoring.js';
import { sanitizeOutfit } from './outfit.js';

const TOTAL_STATS = ['rocksDodged', 'jumps', 'capPickups', 'dailyCapClimbs', 'raceWins'];
const isCount = (v) => Number.isInteger(v) && v >= 0;

/** The achievement that rewards an item, or null for a free item. */
export function achievementFor(slot, id, list = ACHIEVEMENTS.list) {
  return list.find((a) => a.reward[0] === slot && a.reward[1] === id) ?? null;
}

export class ProgressStore {
  constructor(storage = createMemoryStorage(), { key = ACHIEVEMENTS.storageKey, list = ACHIEVEMENTS.list } = {}) {
    this.storage = storage;
    this.key = key;
    this.list = list;
    this.reload();
  }

  /** Read everything again (another profile's storage). */
  reload() {
    this.unlocked = new Set();
    this.totals = Object.fromEntries(TOTAL_STATS.map((s) => [s, 0]));
    this.outfits = OUTFIT.defaults.map((_, p) => sanitizeOutfit(null, p));
    this.#load();
  }

  #load() {
    try {
      const data = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (!data || data.version !== ACHIEVEMENTS.formatVersion) return;
      if (Array.isArray(data.unlocked)) {
        for (const id of data.unlocked) if (this.list.some((a) => a.id === id)) this.unlocked.add(id);
      }
      if (data.totals && typeof data.totals === 'object') {
        for (const s of TOTAL_STATS) if (isCount(data.totals[s])) this.totals[s] = data.totals[s];
      }
      if (Array.isArray(data.outfits)) {
        this.outfits = this.outfits.map((_, p) => sanitizeOutfit(data.outfits[p], p, (slot, id) => this.isUnlocked(slot, id)));
      }
    } catch {
      /* corrupt or unreadable storage: start fresh */
    }
  }

  save() {
    try {
      this.storage.setItem(
        this.key,
        JSON.stringify({ version: ACHIEVEMENTS.formatVersion, unlocked: [...this.unlocked], totals: this.totals, outfits: this.outfits }),
      );
    } catch {
      /* storage full or blocked: progress lasts this session only */
    }
  }

  /** Is the item available to wear? */
  isUnlocked(slot, id) {
    if (OUTFIT.free[slot]?.includes(id)) return true;
    const a = achievementFor(slot, id, this.list);
    return Boolean(a) && this.unlocked.has(a.id);
  }

  /** Copy of a player's chosen outfit. */
  outfit(player = 0) {
    return { ...this.outfits[player] };
  }

  /** Dress a player; refused (false) for a locked or unknown item. Saved. */
  wear(player, slot, id) {
    if (!OUTFIT.items[slot]?.includes(id) || !this.isUnlocked(slot, id) || !this.outfits[player]) return false;
    this.outfits[player][slot] = id;
    this.save();
    return true;
  }

  get unlockedCount() {
    return this.unlocked.size;
  }
}

export class AchievementTracker {
  /** @param {ProgressStore} progress */
  constructor(progress, { A = ACHIEVEMENTS } = {}) {
    this.progress = progress;
    this.A = A;
    this.mode = null; // 'solo' | 'daily' | 'practice' | 'race' | null (nothing counts)
    this.run = this.#blankRun(0);
  }

  #blankRun(startIndex) {
    return {
      maxIndex: startIndex,
      ropeCrossings: 0,
      rimStreak: 0, // best streak this run
      streak: 0, // current streak
      rainLedges: 0,
      movingLedges: 0,
      darkLowLandings: 0,
      darkLedges: 0,
      hooked: false, // grabbed a rope since the last landing
      lastIndex: startIndex,
      capLost: false,
    };
  }

  /** A run starts. Practice runs (from a checkpoint) and races count nothing per event. */
  startRun(mode, startIndex = 0) {
    this.mode = mode;
    this.run = this.#blankRun(startIndex);
  }

  get counting() {
    return this.mode === 'solo' || this.mode === 'daily';
  }

  /** Current value of a stat. */
  stat(name) {
    return name in this.progress.totals ? this.progress.totals[name] : (this.run[name] ?? 0);
  }

  /** Progress towards an achievement for display: run stats show this run's value (0 outside a run). */
  progressOf(a) {
    return Math.min(a.goal, a.scope === 'total' ? this.progress.totals[a.stat] : 0);
  }

  /**
   * Feed one session event (in order). Returns the achievements newly unlocked by it.
   * @param {object} e  session event
   */
  handle(e) {
    if (!this.counting) return [];
    const r = this.run;
    const t = this.progress.totals;
    switch (e.type) {
      case 'jump':
        t.jumps++;
        break;
      case 'hook':
        r.hooked = true;
        break;
      case 'land': {
        if (r.hooked && e.index > r.lastIndex) r.ropeCrossings++;
        r.hooked = false;
        r.lastIndex = e.index;
        r.maxIndex = Math.max(r.maxIndex, e.index);
        if (!e.scored) break; // the rest counts new ledges only (no farming by hopping back)
        const l = e.ledge;
        const onRim = Math.hypot(e.x - e.ledgeX, e.z - e.ledgeZ) / l.radius >= rimStartFor(l);
        r.streak = onRim ? 0 : r.streak + 1;
        r.rimStreak = Math.max(r.rimStreak, r.streak);
        if (l.weather === 'rain') r.rainLedges++;
        if (l.motion) r.movingLedges++;
        const night = nightAt(e.index);
        if (night >= 1) r.darkLedges++;
        if (night >= this.A.darkFrom && e.battery < NIGHT.lowBattery) r.darkLowLandings++;
        break;
      }
      case 'capOff':
        r.capLost = true;
        break;
      case 'capPickup':
        t.capPickups++;
        break;
      case 'rockPassed':
        if (e.distance <= this.A.dodgeRange) t.rocksDodged++;
        break;
      case 'gameover':
        if (this.mode === 'daily' && !r.capLost && e.score >= this.A.dailyMinScore) t.dailyCapClimbs++;
        this.progress.save(); // the run's totals
        break;
      default:
        return [];
    }
    return this.#check();
  }

  /** A two-player race was won (by either player: they share this computer's progress). */
  raceWon() {
    this.progress.totals.raceWins++;
    const unlocked = this.#check();
    this.progress.save();
    return unlocked;
  }

  /** Unlock every achievement whose stat reached its goal; returns the new ones. */
  #check() {
    const out = [];
    for (const a of this.A.list) {
      if (this.progress.unlocked.has(a.id) || this.stat(a.stat) < a.goal) continue;
      this.progress.unlocked.add(a.id);
      out.push(a);
    }
    if (out.length) this.progress.save();
    return out;
  }
}
