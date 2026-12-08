import { describe, it, expect } from 'vitest';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostStore, GhostRunner, betterRun } from '../src/core/ghost.js';
import { defaultOutfit } from '../src/core/outfit.js';
import { solveSoon } from './helpers.js';
import { createRng } from '../src/core/rng.js';
import { CRUMBLE, GHOST } from '../src/config.js';

const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

/**
 * Play a run with irregular frame times: solver jumps after a random wait,
 * sometimes charging first, until `jumps` jumps are done or the run ends;
 * then optionally wait on the last ledge until something kills the climber.
 * Records the climber's position on every tick for comparison.
 */
function playRecorded(seed, { jumps = 12, frameSeed = 'frames', waitOut = false, missAt = -1 } = {}) {
  const s = newSession();
  s.start(seed);
  const rng = createRng(frameSeed);
  const trace = [];
  const frame = () => {
    const before = s.tick;
    s.update(rng.range(0.004, 0.05));
    if (s.tick > before) trace[s.tick] = { ...s.player.pos, state: s.state };
  };
  let made = 0;
  while (made < jumps && s.state !== 'over') {
    if (s.state === 'ready') {
      for (let i = 0, n = Math.floor(rng.range(0, 8)); i < n; i++) frame(); // idle a little
      if (s.state === 'ready') {
        if (made === missAt) s.jump(1, 1.2);
        else {
          const sol = solveSoon(s); // (waits for a goat or birds in the way)
          if (rng.chance(0.5)) {
            s.beginCharge();
            frame();
          }
          s.jump(sol.power, sol.aimOffset);
        }
        made++;
      }
    }
    frame();
  }
  for (let i = 0; i < 2000 && s.state !== 'ready' && s.state !== 'over'; i++) frame();
  if (waitOut) for (let i = 0; i < 4000 && s.state !== 'over'; i++) frame();
  return { session: s, trace };
}

function replay(run, { tickBatch = 7 } = {}) {
  const g = new GhostRunner(run);
  const trace = [];
  for (let t = 0; t <= run.ticks; t += tickBatch) {
    g.advanceTo(Math.min(t, run.ticks));
    trace[g.session.tick] = { ...g.session.player.pos, state: g.session.state };
  }
  g.advanceTo(run.ticks);
  trace[g.session.tick] = { ...g.session.player.pos, state: g.session.state };
  return { ghost: g, trace };
}

describe('ghost replay', () => {
  it('replays a run exactly, tick for tick, at a different frame rate', () => {
    const { session, trace } = playRecorded('ghost-a', { jumps: 15 });
    const run = session.run;
    expect(run.inputs.filter((e) => e.type === 'jump').length).toBe(15);
    const { ghost, trace: gTrace } = replay(run);
    expect(ghost.desynced).toBe(false);
    for (let t = 1; t < gTrace.length; t++) {
      if (gTrace[t] && trace[t]) expect(gTrace[t]).toEqual(trace[t]);
    }
    expect(ghost.session.score).toBe(run.score);
    expect(ghost.session.player.pos).toEqual(session.player.pos);
  });

  it('replays the end of a run too: a miss ends the ghost exactly like the original', () => {
    const { session } = playRecorded('ghost-b', { jumps: 6, missAt: 5 });
    expect(session.state).toBe('over');
    const run = session.run;
    const { ghost } = replay(run, { tickBatch: 13 });
    expect(ghost.finished).toBe(true);
    expect(ghost.session.tick).toBe(run.ticks);
    expect(ghost.session.cause).toBe(session.cause);
    expect(ghost.session.score).toBe(run.score);
  });

  it('replays crumbling exactly (timers run in ticks)', () => {
    // Find a run that stands on a crumbly ledge, then waits until it collapses.
    const s = newSession();
    s.start('crumble');
    while (!s.standing?.crumbly) {
      const sol = solveSoon(s, {}, { dt: 1 / 47 });
      s.jump(sol.power, sol.aimOffset);
      for (let i = 0; i < 2000 && s.state !== 'ready'; i++) s.update(1 / 47);
    }
    for (let i = 0; i < (CRUMBLE.delay + 6) * 47 && s.state !== 'over'; i++) s.update(1 / 47);
    expect(s.cause).toBe('crumbled');
    const run = s.run;
    const { ghost } = replay(run, { tickBatch: 3 });
    expect(ghost.session.cause).toBe('crumbled');
    expect(ghost.session.tick).toBe(run.ticks);
    expect(ghost.session.player.pos).toEqual(s.player.pos);
  });

  it('never touches the player: the ghost has its own course', () => {
    const player = newSession();
    player.start('crumble');
    const { session } = playRecorded('crumble', { jumps: 10, waitOut: true });
    const g = new GhostRunner(session.run);
    g.advanceTo(session.run.ticks);
    expect(g.session.course).not.toBe(player.course);
    expect(player.course.ledges.every((l) => !l.collapsed && l.crumbleLeft === null)).toBe(true);
  });
});

describe('ghost store', () => {
  const run = (seed, score, reachTick = 100) => ({
    seed,
    score,
    reachTick,
    ticks: reachTick + 50,
    inputs: Array.from({ length: score }, (_, i) => ({ tick: i * 10, type: 'jump', power: 0.5 + i / 100, aimOffset: -0.1 })),
  });

  it('keeps the best run per seed and survives a reload', () => {
    const storage = createMemoryStorage();
    const store = new GhostStore(storage);
    expect(store.best()).toBeNull();
    expect(store.offer(run('a', 3))).toBe(true);
    expect(store.offer(run('a', 2))).toBe(false); // worse
    expect(store.offer(run('a', 3, 120))).toBe(false); // same score, slower
    expect(store.offer(run('a', 3, 80))).toBe(true); // same score, sooner
    expect(store.offer(run('b', 5))).toBe(true);
    expect(store.offer(run('c', 0))).toBe(false); // nothing to replay
    const reloaded = new GhostStore(storage);
    expect(reloaded.forSeed('a')).toEqual({ ...run('a', 3, 80), outfit: defaultOutfit(0), climber: 'sturdy' }); // runs without an outfit wear the default (and are the sturdy climber's)
    expect(reloaded.best().seed).toBe('b');
    expect(betterRun(run('x', 4), run('y', 3))).toBe(true);
  });

  it('stores numbers exactly (replays must not drift through JSON)', () => {
    const storage = createMemoryStorage();
    const r = run('exact', 2);
    r.inputs[0].power = 0.1 + 0.2;
    r.inputs[1].aimOffset = Math.PI / 7;
    new GhostStore(storage).offer(r);
    const back = new GhostStore(storage).forSeed('exact');
    expect(back.inputs[0].power).toBe(0.1 + 0.2);
    expect(back.inputs[1].aimOffset).toBe(Math.PI / 7);
  });

  it('caps how many seeds it keeps, dropping the weakest', () => {
    const store = new GhostStore(createMemoryStorage(), { maxRuns: 3 });
    store.offer(run('s1', 4));
    store.offer(run('s2', 1));
    store.offer(run('s3', 6));
    store.offer(run('s4', 2));
    expect(store.forSeed('s2')).toBeNull();
    expect([...store.runs.keys()].sort()).toEqual(['s1', 's3', 's4']);
  });

  it('ignores corrupt data and ghosts recorded under other rules', () => {
    expect(new GhostStore(createMemoryStorage({ [GHOST.storageKey]: '{nope' })).best()).toBeNull();
    const storage = createMemoryStorage();
    new GhostStore(storage).offer(run('a', 3));
    const data = JSON.parse(storage.getItem(GHOST.storageKey));
    data.rules = 'other';
    storage.setItem(GHOST.storageKey, JSON.stringify(data));
    expect(new GhostStore(storage).best()).toBeNull();
    data.rules = new GhostStore(createMemoryStorage()).fingerprint;
    data.runs[0].inputs = [[9, 'j', 0.5, 0], [5, 'g', 1]]; // inputs must be in time order
    storage.setItem(GHOST.storageKey, JSON.stringify(data));
    expect(new GhostStore(storage).best()).toBeNull();
  });

  it('remembers whether the ghost is shown (on by default)', () => {
    const storage = createMemoryStorage();
    const store = new GhostStore(storage);
    expect(store.enabled).toBe(true);
    store.enabled = false;
    expect(new GhostStore(storage).enabled).toBe(false);
  });
});
