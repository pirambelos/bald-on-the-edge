import { describe, it, expect } from 'vitest';
import { ROCKS, PHYSICS } from '../src/config.js';
import { Course } from '../src/core/world.js';
import { rockAt, rockWarning, rockHits, pathClearOfRocks, fallTime } from '../src/core/rocks.js';
import { solveLedgeToLedge, jumpPath } from '../src/core/solver.js';
import { launchVelocity } from '../src/core/physics.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';
import { solveSoon } from './helpers.js';

const SEEDS = ['rocks', 'a', 'b', 'storm', 'movers', 'r1', 'r2'];
const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

function rockGaps(seed, n = 60) {
  const c = new Course(seed);
  c.ensure(n + 1);
  return { c, gaps: c.ledges.slice(0, n).filter((l) => l.rocks) };
}

describe('rock lines in the course', () => {
  it('are the same for a seed, whenever the course is generated', () => {
    for (const seed of SEEDS) {
      const a = rockGaps(seed).gaps.map((l) => [l.index, l.rocks]);
      const b = new Course(seed);
      for (let n = 2; n <= 61; n++) {
        b.setTime(n * 0.41);
        b.ensure(n);
      }
      expect(b.ledges.slice(0, 60).filter((l) => l.rocks).map((l) => [l.index, l.rocks])).toEqual(a);
    }
  });

  it('start at ledge 15, only over gaps between still, unanchored ledges, clear of both centres', () => {
    let total = 0;
    let overRim = 0;
    for (const seed of SEEDS) {
      const { c, gaps } = rockGaps(seed);
      for (const from of gaps) {
        total++;
        const to = c.ledges[from.index + 1];
        const r = from.rocks;
        expect(from.index).toBeGreaterThanOrEqual(ROCKS.from);
        expect(from.motion).toBeNull();
        expect(to.motion).toBeNull();
        expect(from.anchor).toBeNull();
        for (const l of [from, to]) expect(Math.hypot(r.x - l.x, r.z - l.z)).toBeGreaterThanOrEqual(ROCKS.centerClearance + r.radius);
        if (r.endY > -60) overRim++;
      }
    }
    expect(total).toBeGreaterThan(20);
    expect(overRim).toBeGreaterThan(0); // some lines pass over a ledge's rim (rocks there hit a standing climber)
  });

  it('every gap with rocks can be crossed by waiting for the gap between rocks', () => {
    for (const seed of SEEDS) {
      const { c, gaps } = rockGaps(seed);
      for (const from of gaps) {
        const to = c.ledges[from.index + 1];
        const w = c.windFor(from.index);
        const sol = solveLedgeToLedge(from, to, w);
        const path = jumpPath({ x: from.x, y: from.top, z: from.z }, launchVelocity(sol.power, sol.yaw), w, [from, to]);
        let safe = 0;
        for (let k = 0; k < ROCKS.departSamples; k++) {
          if (pathClearOfRocks(path, from.rocks, (k / ROCKS.departSamples) * from.rocks.period, PHYSICS.dt)) safe++;
        }
        expect(safe, `${seed} gap ${from.index}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('rock timing', () => {
  const line = { x: 0, z: 0, radius: 0.5, period: 4, phase: 1, y0: 20, endY: 0, refY: 0 };

  it('falls on a fixed schedule', () => {
    expect(rockAt(line, 0.5).active).toBe(false); // before the first rock
    const r = rockAt(line, 1.5);
    expect(r.active).toBe(true);
    expect(r.y).toBeCloseTo(20 - 0.5 * ROCKS.gravity * 0.25);
    expect(rockAt(line, 5.5)).toEqual({ ...rockAt(line, 1.5), cycle: 1 }); // one period later: the same
    expect(rockAt(line, 1 + fallTime(line, -1)).active).toBe(false); // gone once past its end
  });

  it('is announced before it breaks off, the warning growing until it passes', () => {
    expect(rockWarning(line, 1 - ROCKS.warnLead - 0.01)).toBe(0);
    const early = rockWarning(line, 1 - ROCKS.warnLead / 2);
    const late = rockWarning(line, 1 + fallTime(line, line.refY) - 0.05);
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
    expect(rockWarning(line, 1 + fallTime(line, line.refY) + 0.05)).toBe(0);
  });

  it('hits the body capsule, not the air next to it', () => {
    const feet = { x: 0, y: 0, z: 0 };
    expect(rockHits({ x: 0, y: 1, z: 0 }, 0.5, feet)).toBe(true);
    expect(rockHits({ x: 0.8, y: 1, z: 0 }, 0.5, feet)).toBe(true);
    expect(rockHits({ x: 0.9, y: 1, z: 0 }, 0.5, feet)).toBe(false);
    expect(rockHits({ x: 0, y: 2.7, z: 0 }, 0.5, feet)).toBe(false); // above his head
  });
});

/** Put the climber where the next rock of `line` will be, at the moment it is there. */
function meetRock(s, line, feetOffsetY) {
  const t = line.phase + line.period * 3 + 0.4; // a moment when a rock is falling
  const r = rockAt(line, t);
  s.tick = Math.round(t / PHYSICS.dt) - 1; // the next step runs at time t
  return { feet: { x: r.x + 0.3, y: r.y + feetOffsetY, z: r.z }, rock: r };
}

describe('hit responses', () => {
  it('in the air: knocked sideways away from the rock, cap off', () => {
    const { c, gaps } = rockGaps('rocks');
    const from = gaps[0];
    const s = newSession();
    s.start('rocks');
    s.currentIndex = from.index; // the rock line is around here
    s.jump(0, 0);
    const { feet } = meetRock(s, from.rocks, -ROCKS.bodyHeight / 2);
    s.player.pos = { ...feet };
    s.player.vel = { x: 0, y: 2, z: 0 };
    s.step();
    const types = s.drainEvents().map((e) => e.type);
    expect(types).toContain('rockHit');
    expect(types).toContain('capOff');
    expect(s.capOn).toBe(false);
    expect(s.player.vel.x).toBeGreaterThan(ROCKS.airKnock * 0.9); // pushed away from the rock (it is on his -X side)
    expect(s.player.vel.y).toBeLessThan(2);
    expect(s.cause).toBe('rocked');
    expect(c).toBeTruthy();
  });

  it('on a ledge: staggers towards the edge, recovers by holding still, slides further holding the input', () => {
    // a rock line over a ledge's rim
    let found = null;
    for (const seed of SEEDS) {
      const { c, gaps } = rockGaps(seed);
      for (const from of gaps) {
        const r = from.rocks;
        const on = [from, c.ledges[from.index + 1]].find((l) => Math.abs(l.top - r.endY) < 1e-9);
        if (on) found = found ?? { seed, line: r, ledge: on };
      }
    }
    expect(found).not.toBeNull();
    const run = (holding) => {
      const s = newSession();
      s.start(found.seed);
      const l = s.course.ledge(found.ledge.index);
      s.currentIndex = l.index;
      s.standing = l;
      s.state = 'ready';
      const t = found.line.phase + found.line.period * 3 + 0.2;
      // stand between the centre and the line, close enough to be hit when the rock comes down to the top
      const dx = found.line.x - l.x;
      const dz = found.line.z - l.z;
      const d = Math.hypot(dx, dz);
      const stand = Math.max(0, d - found.line.radius - ROCKS.bodyRadius * 0.5) / d;
      s.player.pos = { x: l.x + dx * stand, y: l.top, z: l.z + dz * stand };
      s.player.vel = { x: 0, y: 0, z: 0 };
      s.tick = Math.round(t / PHYSICS.dt);
      s.setGrip(holding);
      let hit = false;
      for (let i = 0; i < 3 * 120 && s.state !== 'over'; i++) {
        s.step();
        for (const e of s.drainEvents()) if (e.type === 'rockHit') hit = e.where;
        if (hit && s.state === 'ready') break;
      }
      return { s, hit, dist: Math.hypot(s.player.pos.x - l.x, s.player.pos.z - l.z), start0: d * stand };
    };
    const still = run(false);
    expect(still.hit).toBe('ledge');
    expect(still.s.state).toBe('ready'); // recovered
    const held = run(true);
    expect(held.hit).toBe('ledge');
    expect(held.s.state === 'over' || held.s.state === 'air' || held.dist > still.dist + 0.3).toBe(true);
    expect(still.dist).toBeGreaterThan(still.start0); // pushed towards the edge, not inwards
  });
});

describe('rocks in replays', () => {
  it('a run hit by a rock replays exactly (ghost / daily / checkpoints / fall replay all use this)', () => {
    // climb to the first rock gap of 'rocks', recording the inputs
    const base = newSession();
    base.start('rocks');
    const target = rockGaps('rocks').gaps[0].index;
    while (base.currentIndex < target) {
      const sol = solveSoon(base);
      base.jump(sol.power, sol.aimOffset);
      for (let t = 0; t < 12 && base.state !== 'ready'; t += 1 / 60) base.update(1 / 60);
    }
    const run = { ...base.run, ticks: base.tick };
    // find a waiting time after which the jump across gets hit
    let hitRun = null;
    for (let wait = 0; wait < 6 * 120 && !hitRun; wait += 4) {
      const g = new GhostRunner(run);
      g.advanceTo(run.ticks + wait);
      const s = g.session;
      const sol = s.solveNextJump();
      if (!sol) continue;
      s.jump(sol.power, sol.aimOffset);
      let hit = false;
      for (let i = 0; i < 1200 && s.state !== 'over' && s.state !== 'ready'; i++) {
        s.step();
        if (s.drainEvents().some((e) => e.type === 'rockHit')) hit = true;
      }
      if (hit) {
        for (let i = 0; i < 2400 && s.state !== 'over'; i++) s.step();
        hitRun = { run: s.run, pos: { ...s.player.pos }, state: s.state, tick: s.tick };
      }
    }
    expect(hitRun).not.toBeNull();
    const replay = new GhostRunner(hitRun.run);
    replay.advanceTo(hitRun.tick);
    expect(replay.session.player.pos).toEqual(hitRun.pos);
    expect(replay.session.state).toBe(hitRun.state);
  });
});
