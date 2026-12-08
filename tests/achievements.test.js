import { describe, it, expect } from 'vitest';
import { ACHIEVEMENTS, OUTFIT, NIGHT, PHYSICS, ROCKS, AIM } from '../src/config.js';
import { OUTFIT_COLORS } from '../src/theme.js';
import { TEXT } from '../src/strings.js';
import { AchievementTracker, ProgressStore, achievementFor } from '../src/core/achievements.js';
import { defaultOutfit, sanitizeOutfit } from '../src/core/outfit.js';
import { createMemoryStorage, Scoreboard } from '../src/core/scoring.js';
import { Session } from '../src/core/session.js';
import { Course } from '../src/core/world.js';
import { GhostStore, GhostRunner } from '../src/core/ghost.js';
import { FallRecorder } from '../src/core/replay.js';
import { solveSoon } from './helpers.js';

const byId = (id) => ACHIEVEMENTS.list.find((a) => a.id === id);
const ledge = (o = {}) => ({ radius: 2, weather: 'clear', motion: null, ...o });
// a landing on a new ledge `index`, at `off` metres from its centre
const land = (index, { scored = true, off = 0, battery = 1, ...l } = {}) => ({
  type: 'land',
  index,
  ledge: ledge(l),
  x: off,
  z: 0,
  ledgeX: 0,
  ledgeZ: 0,
  scored,
  battery,
});

function tracker(mode = 'solo', storage = createMemoryStorage()) {
  const progress = new ProgressStore(storage);
  const t = new AchievementTracker(progress);
  t.startRun(mode);
  return { t, progress, storage };
}

/** Feed events; returns the ids unlocked, in order. */
const feed = (t, events) => events.flatMap((e) => t.handle(e)).map((a) => a.id);

describe('achievement data', () => {
  it('at least 12 achievements, each rewarding one existing item, every locked item has exactly one', () => {
    expect(ACHIEVEMENTS.list.length).toBeGreaterThanOrEqual(12);
    expect(new Set(ACHIEVEMENTS.list.map((a) => a.id)).size).toBe(ACHIEVEMENTS.list.length);
    for (const a of ACHIEVEMENTS.list) {
      expect(OUTFIT.items[a.reward[0]]).toContain(a.reward[1]);
      expect(OUTFIT.free[a.reward[0]]).not.toContain(a.reward[1]);
      expect(a.goal).toBeGreaterThan(0);
      expect(['run', 'total']).toContain(a.scope);
      expect(TEXT.achievements[a.id].name).toBeTruthy();
      expect(TEXT.achievements[a.id].how(a.goal)).toBeTruthy();
    }
    for (const slot of OUTFIT.slots) {
      for (const id of OUTFIT.items[slot]) {
        const free = OUTFIT.free[slot].includes(id);
        const rewards = ACHIEVEMENTS.list.filter((a) => a.reward[0] === slot && a.reward[1] === id);
        expect(rewards.length).toBe(free ? 0 : 1);
        expect(OUTFIT_COLORS[slot][id]).toBeTruthy();
        expect(TEXT.items[slot][id]).toBeTruthy();
      }
    }
    for (const d of OUTFIT.defaults) for (const slot of OUTFIT.slots) expect(OUTFIT.free[slot]).toContain(d[slot]);
  });
});

describe('achievement conditions', () => {
  it('ledge goals: the highest ledge of one run', () => {
    const { t } = tracker();
    expect(feed(t, [land(9)])).toEqual([]);
    expect(feed(t, [land(10)])).toEqual(['ledge10']);
    expect(feed(t, [land(24, { scored: true })])).toEqual([]);
    expect(feed(t, [land(25)])).toEqual(['ledge25']);
    t.startRun('solo');
    expect(feed(t, [land(49)])).toEqual([]);
    expect(feed(t, [land(50)])).toEqual(['ledge50']);
    expect(feed(t, [land(75)])).toEqual(['ledge75']);
  });

  it('rope crossings: a hook followed by a landing further up; 10 in one run', () => {
    const { t } = tracker();
    // a hook that comes back to the same ledge is no crossing
    expect(feed(t, [land(0, { scored: false }), { type: 'hook' }, land(0, { scored: false })])).toEqual([]);
    expect(feed(t, [{ type: 'hook' }, { type: 'unhook' }, land(1)])).toEqual(['firstRope']);
    for (let i = 2; i <= 9; i++) feed(t, [{ type: 'hook' }, land(i)]);
    expect(feed(t, [land(10)])).toEqual(['ledge10']); // a plain jump does not count
    expect(feed(t, [{ type: 'hook' }, land(11)])).toEqual(['rope10']);
  });

  it('rope crossings reset with a new run', () => {
    const { t } = tracker();
    for (let i = 1; i <= 9; i++) feed(t, [{ type: 'hook' }, land(i)]);
    t.startRun('solo');
    expect(feed(t, [{ type: 'hook' }, land(1)])).toEqual([]);
    expect(t.stat('ropeCrossings')).toBe(1);
  });

  it('sure-footed: new ledges in a row off the rim (rain moves the rim in)', () => {
    const { t } = tracker();
    for (let i = 1; i <= 14; i++) feed(t, [land(i, { off: 0.5 })]);
    feed(t, [land(15, { off: 1.6 })]); // 0.8 of the radius: on the rim, streak broken
    expect(t.stat('rimStreak')).toBe(14);
    for (let i = 16; i <= 29; i++) feed(t, [land(i, { off: 1.2 })]); // 0.6: clear in the dry
    feed(t, [land(30, { off: 1.2, weather: 'rain' })]); // 0.6 in the rain: rim (starts at 0.55)
    expect(t.stat('rimStreak')).toBe(14);
    const ids = [];
    for (let i = 31; i <= 45; i++) ids.push(...feed(t, [land(i)]));
    expect(ids).toContain('sureFooted');
  });

  it('rain and moving ledges: new ledges only, in one run', () => {
    const { t } = tracker();
    for (let i = 1; i <= 9; i++) feed(t, [land(i, { weather: 'rain', motion: { kind: 'drift' } })]);
    feed(t, [land(9, { scored: false, weather: 'rain', motion: {} })]); // landing again on one: no count
    expect(feed(t, [land(10, { weather: 'rain', motion: {} })])).toEqual(expect.arrayContaining(['rain10', 'moving10']));
  });

  it('night: in the dark on a low battery, and in full night', () => {
    const { t } = tracker();
    const dark = Math.ceil(NIGHT.startLedge + ACHIEVEMENTS.darkFrom * (NIGHT.endLedge - NIGHT.startLedge));
    const low = NIGHT.lowBattery - 0.05;
    feed(t, [land(dark - 1, { battery: low })]); // not dark enough yet
    feed(t, [land(dark, { battery: 0.9 })]); // battery fine
    expect(t.stat('darkLowLandings')).toBe(0);
    feed(t, [land(dark + 1, { battery: low }), land(dark + 2, { battery: low })]);
    expect(feed(t, [land(dark + 3, { battery: low })])).toContain('lowBattery');
    t.startRun('solo');
    for (let i = NIGHT.endLedge; i < NIGHT.endLedge + 9; i++) feed(t, [land(i)]);
    expect(feed(t, [land(NIGHT.endLedge + 9)])).toContain('nightOwl');
  });

  it('rocks dodged close by count over all runs; far ones do not', () => {
    const { t, progress } = tracker();
    for (let i = 0; i < 10; i++) feed(t, [{ type: 'rockPassed', distance: ACHIEVEMENTS.dodgeRange + 1 }]);
    expect(progress.totals.rocksDodged).toBe(0);
    for (let i = 0; i < 19; i++) feed(t, [{ type: 'rockPassed', distance: 1 }]);
    t.startRun('solo');
    expect(feed(t, [{ type: 'rockPassed', distance: 2 }])).toEqual(['rocks20']);
  });

  it('cap back, and a daily climb finished without losing the cap', () => {
    const { t } = tracker('daily');
    const over = (score) => ({ type: 'gameover', score, capOn: true });
    expect(feed(t, [{ type: 'capOff' }, over(30)])).toEqual([]); // lost it on the way (even if back on later)
    t.startRun('daily');
    expect(feed(t, [over(ACHIEVEMENTS.dailyMinScore - 1)])).toEqual([]); // too short
    t.startRun('solo');
    expect(feed(t, [over(40)])).toEqual([]); // not a daily climb
    t.startRun('daily');
    expect(feed(t, [over(ACHIEVEMENTS.dailyMinScore)])).toEqual(['dailyCap']);
    expect(feed(t, [{ type: 'capOff' }, { type: 'capPickup' }])).toEqual(['capBack']);
  });

  it('jumps over all runs; a race win', () => {
    const { t, progress } = tracker();
    progress.totals.jumps = byId('jumps500').goal - 2;
    expect(feed(t, [{ type: 'jump' }])).toEqual([]);
    expect(feed(t, [{ type: 'jump' }])).toEqual(['jumps500']);
    expect(t.raceWon().map((a) => a.id)).toEqual(['raceWin']);
    expect(t.raceWon()).toEqual([]); // once
  });

  it('practice runs and races count nothing per event', () => {
    for (const mode of ['practice', 'race']) {
      const { t, progress } = tracker(mode);
      expect(feed(t, [land(60), { type: 'jump' }, { type: 'rockPassed', distance: 0 }, { type: 'capPickup' }])).toEqual([]);
      expect(progress.totals.jumps).toBe(0);
    }
  });
});

describe('saved progress and outfit', () => {
  it('unlocks, counters and both outfits survive a reload', () => {
    const storage = createMemoryStorage();
    const { t, progress } = tracker('solo', storage);
    feed(t, [land(25), { type: 'jump' }]);
    expect(progress.wear(0, 'cap', 'scarlet')).toBe(true);
    expect(progress.wear(1, 'rope', 'lime')).toBe(true);
    const again = new ProgressStore(storage);
    expect([...again.unlocked].sort()).toEqual(['ledge10', 'ledge25']);
    expect(again.totals.jumps).toBe(1);
    expect(again.outfit(0)).toEqual({ ...defaultOutfit(0), cap: 'scarlet' });
    expect(again.outfit(1)).toEqual({ ...defaultOutfit(1), rope: 'lime' });
  });

  it('locked and unknown items cannot be worn; free items can', () => {
    const progress = new ProgressStore();
    expect(progress.wear(0, 'cap', 'gold')).toBe(false);
    expect(progress.wear(0, 'cap', 'nope')).toBe(false);
    expect(progress.wear(0, 'hat', 'blue')).toBe(false);
    expect(progress.wear(0, 'jacket', 'violet')).toBe(true); // player 2's default is free for both
    expect(progress.isUnlocked('cap', 'gold')).toBe(false);
    progress.unlocked.add(achievementFor('cap', 'gold').id);
    expect(progress.wear(0, 'cap', 'gold')).toBe(true);
  });

  it('tampered or corrupt storage: locked items fall back to the default, junk is ignored', () => {
    const storage = createMemoryStorage({
      [ACHIEVEMENTS.storageKey]: JSON.stringify({
        version: ACHIEVEMENTS.formatVersion,
        unlocked: ['ledge10', 'bogus'],
        totals: { jumps: 7, rocksDodged: -3, raceWins: 1.5 },
        outfits: [{ cap: 'gold', rope: 'lime', jacket: 42 }, null],
      }),
    });
    const p = new ProgressStore(storage);
    expect([...p.unlocked]).toEqual(['ledge10']);
    expect(p.totals).toMatchObject({ jumps: 7, rocksDodged: 0, raceWins: 0 });
    expect(p.outfit(0)).toEqual({ ...defaultOutfit(0), rope: 'lime' }); // gold cap is locked
    expect(p.outfit(1)).toEqual(defaultOutfit(1));
    const broken = new ProgressStore(createMemoryStorage({ [ACHIEVEMENTS.storageKey]: '{not json' }));
    expect(broken.unlockedCount).toBe(0);
    expect(sanitizeOutfit({ cap: 'snow', beam: 'disco' }, 0)).toEqual({ ...defaultOutfit(0), cap: 'snow' });
  });
});

describe('the outfit of a run', () => {
  const outfit = { cap: 'gold', jacket: 'crimson', rope: 'azure', beam: 'ice' };

  function playRun(seed, jumps) {
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    s.start(seed, { outfit });
    for (let i = 0; i < jumps; i++) {
      const sol = solveSoon(s);
      s.jump(sol.power, sol.aimOffset);
      for (let k = 0; k < 600 && s.state !== 'ready'; k++) s.step();
    }
    // and fall: jump off sideways until he misses
    for (let tries = 0; tries < 6 && s.state !== 'over'; tries++) {
      s.jump(tries % 2 ? 0.05 : 1, (tries % 2 ? -1 : 1) * AIM.maxOffset);
      for (let k = 0; k < 2400 && s.state !== 'over' && s.state !== 'ready'; k++) s.step();
    }
    return s;
  }

  it('the ghost of a run wears its outfit, also after a reload', () => {
    const s = playRun('outfit', 3);
    expect(s.state).toBe('over');
    expect(s.run.outfit).toEqual(outfit);
    const storage = createMemoryStorage();
    expect(new GhostStore(storage).offer(s.run)).toBe(true);
    const run = new GhostStore(storage).forSeed('outfit');
    expect(run.outfit).toEqual(outfit);
    expect(new GhostRunner(run).session.outfit).toEqual(outfit);
    // a ghost saved before outfits existed wears the default
    const old = { ...s.run };
    delete old.outfit;
    const st2 = createMemoryStorage();
    new GhostStore(st2).offer(old);
    expect(new GhostStore(st2).forSeed('outfit').outfit).toEqual(defaultOutfit(0));
  });

  it('the fall replay keeps the outfit of the recorded run', () => {
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    const rec = new FallRecorder(2);
    s.onTick = (x) => rec.capture(x);
    s.start('outfit', { outfit });
    s.jump(0.05, 1.5);
    for (let k = 0; k < 2400 && s.state !== 'over'; k++) s.step();
    expect(rec.outfit).toEqual(outfit);
    rec.reset();
    expect(rec.outfit).toBeNull();
  });
});

describe('rocks dodged in a real session', () => {
  it('standing on the ledge centre while rocks fall past: rockPassed with their distance, never a hit', () => {
    const c = new Course('rocks');
    c.ensure(61);
    const from = c.ledges.slice(0, 60).find((l) => l.rocks);
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    s.start('rocks');
    const l = s.course.ledge(from.index);
    s.currentIndex = l.index;
    s.standing = l;
    s.player.pos = { x: l.x, y: l.top, z: l.z };
    s.tick = Math.round((from.rocks.phase + 1) / PHYSICS.dt);
    const passed = [];
    const types = new Set();
    for (let i = 0; i < Math.ceil((from.rocks.period * 2.5) / PHYSICS.dt); i++) {
      s.step();
      for (const e of s.drainEvents()) {
        types.add(e.type);
        if (e.type === 'rockPassed') passed.push(e.distance);
      }
    }
    expect(types.has('rockHit')).toBe(false);
    expect(passed.length).toBeGreaterThanOrEqual(2);
    const d = Math.hypot(from.rocks.x - l.x, from.rocks.z - l.z);
    for (const p of passed) expect(p).toBeCloseTo(d, 3);
    expect(ROCKS.gravity).toBeGreaterThan(0);
  });
});
