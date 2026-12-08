import { describe, it, expect } from 'vitest';
import { GOAT, BIRDS, PHYSICS, ROCKS } from '../src/config.js';
import { Course, isCheckpointIndex } from '../src/core/world.js';
import { goatAt, flockCenter, birdAt } from '../src/core/wildlife.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';
import { FallRecorder } from '../src/core/replay.js';
import { encodeChallenge, decodeChallenge } from '../src/core/challenge.js';
import { solveJump } from '../src/core/solver.js';
import { solveSoon } from './helpers.js';

const SEEDS = ['goats', 'a', 'b', 'storm', 'movers', 'r1', 'wild'];
const N = 70;
const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
const course = (seed) => {
  const c = new Course(seed);
  c.ensure(N + 1);
  return c;
};
const strip = (l) => ({ goat: l.goat, flock: l.flock });

/** Stand on ledge `index` at run time t (ready to jump). */
function standOn(s, index, t) {
  const l = s.course.ledge(index);
  s.currentIndex = index;
  s.standing = l;
  s.player.pos = { x: l.x, y: l.top, z: l.z };
  s.player.vel = { x: 0, y: 0, z: 0 };
  s.player.yaw = s.baseYaw;
  s.state = 'ready';
  s.tick = Math.round(t / PHYSICS.dt);
  s.near.index = -1;
}

function stepCollect(s, ticks, until = () => false) {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    s.step();
    for (const e of s.drainEvents()) events.push(e);
    if (until(events)) break;
  }
  return events;
}

describe('wildlife in the course', () => {
  it('the same for a seed, however the course is generated, and only where allowed', () => {
    let goats = 0;
    let flocks = 0;
    for (const seed of SEEDS) {
      const a = course(seed);
      const b = new Course(seed);
      for (let i = 0; i <= N; i += 7) b.ensure(i); // in chunks
      b.ensure(N + 1);
      for (let i = 0; i <= N; i++) {
        expect(strip(b.ledges[i])).toEqual(strip(a.ledges[i]));
        const l = a.ledges[i];
        if (l.goat) {
          goats++;
          const prev = a.ledges[i - 1];
          expect(i).toBeGreaterThanOrEqual(GOAT.from);
          expect(l.motion || l.crumbly || prev.motion || prev.crumbly || prev.rocks || isCheckpointIndex(i)).toBeFalsy();
          expect(Math.hypot(l.goat.awayX - l.x, l.goat.awayZ - l.z)).toBeGreaterThan(l.radius); // the outcrop is outside the top
        }
        if (l.flock) {
          flocks++;
          expect(i).toBeGreaterThanOrEqual(BIRDS.from);
          expect(l.goat).toBeNull();
          expect(Math.hypot(l.flock.x - l.x, l.flock.z - l.z)).toBeLessThanOrEqual(BIRDS.restSpread * l.radius + 1e-9);
        }
      }
    }
    expect(goats).toBeGreaterThan(10);
    expect(flocks).toBeGreaterThan(30);
  });

  it('a goat path: on the top within its wander circle, walking speed, a free top for the away window every cycle', () => {
    for (const seed of SEEDS) {
      const c = course(seed);
      for (const l of c.ledges.filter((x) => x.goat)) {
        const g = l.goat;
        const period = g.stay + g.away;
        const dt = 1 / 60;
        let prev = null;
        let freeRun = 0;
        let longestFree = 0;
        for (let t = 0; t < period * 3; t += dt) {
          const p = goatAt(g, l, t);
          expect(goatAt(g, l, t)).toEqual(p); // pure
          if (p.onTop) {
            expect(Math.hypot(p.x - l.x, p.z - l.z)).toBeLessThanOrEqual(GOAT.wander * l.radius + 1e-9);
            expect(p.y).toBe(l.top);
            if (prev?.onTop) expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThanOrEqual(GOAT.speed * dt + 1e-9);
            freeRun = 0;
          } else {
            freeRun += dt;
            longestFree = Math.max(longestFree, freeRun);
          }
          prev = p;
        }
        expect(longestFree).toBeGreaterThanOrEqual(GOAT.away[0]);
      }
    }
  });

  it('every ledge with a goat can be reached by waiting for it to move aside or leave', () => {
    let checked = 0;
    for (const seed of SEEDS) {
      const c = course(seed);
      for (const l of c.ledges.filter((x) => x.goat)) {
        for (const start of [0.3, 3.7, 7.9]) {
          const s = newSession();
          s.start(seed);
          standOn(s, l.index - 1, start + l.goat.phase * 5);
          const sol = solveSoon(s, {}, { maxSeconds: GOAT.stay[1] + GOAT.away[1] + 2 });
          expect(sol).not.toBeNull();
          s.jump(sol.power, sol.aimOffset);
          const events = stepCollect(s, 600, (ev) => ev.some((e) => e.type === 'land' || e.type === 'goatBump'));
          expect(events.some((e) => e.type === 'goatBump')).toBe(false);
          expect(events.find((e) => e.type === 'land')?.index).toBe(l.index);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  it('landing on the goat bumps him off: no landing on that ledge, out past the rim, cap off', () => {
    const c = course('goats');
    const l = c.ledges.find((x) => x.goat);
    // a moment the goat stands still on the top
    let t = 0;
    for (; t < 30; t += PHYSICS.dt) {
      const a = goatAt(l.goat, l, t);
      const b = goatAt(l.goat, l, t + 0.3);
      if (a.onTop && b.onTop && !a.walking && !b.walking) break;
    }
    const g = goatAt(l.goat, l, t);
    const s = newSession();
    s.start('goats');
    standOn(s, l.index - 1, t - 2 * PHYSICS.dt);
    s.jump(0, 0); // in the air...
    s.player.pos = { x: g.x + 0.2, y: l.top + 0.05, z: g.z }; // ...coming down on the goat
    s.player.vel = { x: 0, y: -1, z: 0 };
    const events = stepCollect(s, 2400, () => s.state === 'over');
    const types = events.map((e) => e.type);
    expect(types).toContain('goatBump');
    expect(types).toContain('capOff');
    expect(events.filter((e) => e.type === 'land' && e.index === l.index)).toEqual([]);
    expect(s.state).toBe('over');
    expect(s.cause).toBe('goat');
    expect(Math.hypot(s.player.pos.x - l.x, s.player.pos.z - l.z)).toBeGreaterThan(l.radius);
  });

  it('birds take off when he lands near them, swirl around him, and push him once if he flies through them', () => {
    const c = course('goats');
    const l = c.ledges.find((x) => x.flock && x.index > 1 && !c.ledges[x.index - 1].motion && !x.motion);
    const s = newSession();
    s.start('goats');
    standOn(s, l.index - 1, 1);
    const sol = solveSoon(s);
    s.jump(sol.power, sol.aimOffset);
    const events = stepCollect(s, 600, (ev) => ev.some((e) => e.type === 'land'));
    expect(events.find((e) => e.type === 'flockTakeoff')?.index).toBe(l.index);
    expect(s.flights).toHaveLength(1);
    const f = s.flights[0];
    // around his head after the burst, then gone after the flight
    const head = flockCenter(f, BIRDS.burst);
    expect(head.y).toBeCloseTo(f.cy + BIRDS.headHeight, 9);
    expect(flockCenter(f, BIRDS.duration + 0.1)).toBeNull();
    expect(birdAt(f, 0, 1)).not.toBeNull();
    // fly through them: one push along their flight
    stepCollect(s, 400, () => s.state === 'ready' && s.time - f.time > BIRDS.burst + 0.3); // they are up, past his head
    expect(s.state).toBe('ready');
    s.jump(0, 0);
    const at = s.time - f.time;
    const cNow = flockCenter(f, at + PHYSICS.dt);
    s.player.pos = { x: cNow.x, y: cNow.y - ROCKS.bodyHeight / 2, z: cNow.z };
    s.player.vel = { x: 0, y: 0, z: 0 };
    const pushed = stepCollect(s, 3);
    expect(pushed.filter((e) => e.type === 'birdPush')).toHaveLength(1);
    const along = s.player.vel.x * f.dirX + s.player.vel.z * f.dirZ;
    expect(along).toBeCloseTo(BIRDS.push, 1);
    // a later landing does not startle them again
    expect(s.flights).toHaveLength(1);
  });
});

/** A careless climber: jumps as soon as he lands, ignoring the goat and the birds. */
function carelessRun(seed, jumps, opts = {}) {
  const s = newSession();
  s.start(seed, opts);
  const types = [];
  for (let i = 0; i < jumps && s.state !== 'over'; i++) {
    for (let k = 0; k < 240 && s.state !== 'ready' && s.state !== 'over'; k++) {
      s.step();
      for (const e of s.drainEvents()) types.push(e.type);
    }
    if (s.state !== 'ready') break;
    const sol = solveJump(s.player.pos, s.nextLedge, s.course.windFor(s.currentIndex), s.course.nearby(s.currentIndex), {
      baseYaw: s.baseYaw,
      startTime: s.time,
      baseVel: s.standing?.vel,
    });
    if (!sol) break;
    s.jump(sol.power, sol.aimOffset);
  }
  for (let k = 0; k < 2400 && s.state !== 'over'; k++) {
    s.step();
    for (const e of s.drainEvents()) types.push(e.type);
  }
  return { s, types };
}

describe('wildlife replays exactly', () => {
  it('ghost, fall replay and challenge code show the same goats and birds, bumps and pushes', () => {
    let found = null;
    for (const seed of ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w9', 'w10', 'w11', 'w12']) {
      const r = carelessRun(seed, 60);
      if (r.types.includes('flockTakeoff') && (r.types.includes('goatBump') || r.types.includes('birdPush'))) {
        found = { seed, ...r };
        break;
      }
    }
    expect(found).not.toBeNull();
    const { s, types } = found;
    const wild = types.filter((t) => t === 'flockTakeoff' || t === 'goatBump' || t === 'birdPush');
    const check = (run) => {
      const g = new GhostRunner(run);
      const seen = [];
      // (the runner drops its session's events; read them after every tick)
      g.session.onTick = (x) => {
        for (const e of x.drainEvents()) if (['flockTakeoff', 'goatBump', 'birdPush'].includes(e.type)) seen.push(e.type);
      };
      g.advanceTo(run.ticks + 10);
      expect(seen).toEqual(wild);
      expect(g.session.player.pos).toEqual(s.player.pos);
      expect(g.session.flights.map((f) => [f.index, f.time])).toEqual(s.flights.map((f) => [f.index, f.time]));
    };
    check(s.run); // the ghost
    check(decodeChallenge(encodeChallenge(s.run, 'W')).challenge); // a challenge code
    // the fall replay draws the birds from the run's flights, the goats from the time
    const rec = new FallRecorder(3);
    const s2 = newSession();
    s2.onTick = (x) => rec.capture(x);
    s2.start(found.seed);
    const g = new GhostRunner(s.run);
    g.session.onTick = (x) => rec.capture(x);
    g.advanceTo(s.run.ticks + 5);
    expect(rec.flights).toBe(g.session.flights);
    expect(s2.flights).not.toBe(g.session.flights); // every run has its own list
  });

  it('a checkpoint run (and the daily rules) replay their animals exactly', () => {
    for (const opts of [{ startIndex: 20 }, { checkpoints: false }]) {
      const { s, types } = carelessRun('w3', 25, opts);
      const g = new GhostRunner(s.run);
      g.advanceTo(s.run.ticks + 5);
      expect(g.session.player.pos).toEqual(s.player.pos);
      expect(g.session.flights.length).toBe(s.flights.length);
      expect(types.length).toBeGreaterThan(0);
    }
  });
});
