import { describe, it, expect } from 'vitest';
import { MOTION, PHYSICS } from '../src/config.js';
import { Course } from '../src/core/world.js';
import { motionAt, makeMotion } from '../src/core/motion.js';
import { launchVelocity } from '../src/core/physics.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';

const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

/** Jump to the next ledge as soon as a jump exists (moving ledges may need a moment), stepping with `dt`. */
function jumpNext(s, dt) {
  for (let w = 0; w < 4000; w++) {
    if (s.state === 'ready') {
      const sol = s.solveNextJump();
      if (sol) {
        s.jump(sol.power, sol.aimOffset);
        return sol;
      }
    }
    s.update(dt);
  }
  throw new Error(`no jump from ledge ${s.currentIndex}`);
}

function settle(s, dt) {
  for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += dt) s.update(dt);
}

/** Climb until standing on a moving ledge. */
function rideToMover(seed, dt = 1 / 60) {
  const s = newSession();
  s.start(seed);
  for (let n = 0; n < 80 && !s.standing?.motion; n++) {
    jumpNext(s, dt);
    settle(s, dt);
    expect(s.state).toBe('ready');
  }
  expect(s.standing.motion).not.toBeNull();
  return s;
}

describe('moving ledges in the course', () => {
  it('start at ledge 15, never crumble, both drift and bob, same for a seed', () => {
    const axes = new Set();
    for (const seed of ['a', 'b', 'movers', 'storm']) {
      const c = new Course(seed);
      c.ensure(90);
      const again = new Course(seed);
      again.ensure(90);
      for (const l of c.ledges) {
        if (!l.motion) continue;
        expect(l.index).toBeGreaterThanOrEqual(MOTION.from);
        expect(l.crumbly).toBe(false);
        axes.add(l.motion.axis);
        expect(again.ledges[l.index].motion).toEqual(l.motion);
      }
    }
    expect(axes).toEqual(new Set(['side', 'bob']));
  });

  it('follow a fixed sine path in time', () => {
    const m = makeMotion({ axis: 'side', amplitude: 1.5, period: 4, phase: 0, dir: { x: 1, z: 0 }, base: { x: 10, z: 0, top: 2 } });
    expect(motionAt(m, 0).x).toBeCloseTo(10);
    expect(motionAt(m, 1).x).toBeCloseTo(11.5); // quarter period: full amplitude
    expect(motionAt(m, 3).x).toBeCloseTo(8.5);
    expect(motionAt(m, 4).x).toBeCloseTo(10);
    const b = makeMotion({ axis: 'bob', amplitude: 1, period: 4, phase: 0, dir: { x: 1, z: 0 }, base: { x: 0, z: 0, top: 2 } });
    expect(motionAt(b, 1).top).toBeCloseTo(3);
    expect(motionAt(b, 0).vy).toBeCloseTo((2 * Math.PI) / 4);
  });
});

describe('riding moving ledges', () => {
  it('carries the climber along, including while charging', () => {
    const s = rideToMover('movers');
    const l = s.standing;
    const rel = { x: s.player.pos.x - l.x, z: s.player.pos.z - l.z };
    const start = { ...s.player.pos };
    s.beginCharge();
    for (let i = 0; i < 90; i++) {
      s.step();
      expect(s.player.pos.x - l.x).toBeCloseTo(rel.x, 9);
      expect(s.player.pos.z - l.z).toBeCloseTo(rel.z, 9);
      expect(s.player.pos.y).toBe(l.top);
    }
    expect(s.state).toBe('charging');
    expect(Math.hypot(s.player.pos.x - start.x, s.player.pos.y - start.y, s.player.pos.z - start.z)).toBeGreaterThan(0.05);
  });

  it("starts a jump with the ledge's velocity added", () => {
    const s = rideToMover('movers');
    s.step();
    const lv = { ...s.standing.vel };
    expect(Math.hypot(lv.x, lv.y, lv.z)).toBeGreaterThan(0);
    s.jump(0.5, 0);
    const v = launchVelocity(0.5, s.player.yaw);
    expect(s.player.vel.x).toBeCloseTo(v.x + lv.x, 9);
    expect(s.player.vel.y).toBeCloseTo(v.y + lv.y, 9);
    expect(s.player.vel.z).toBeCloseTo(v.z + lv.z, 9);
  });

  it('lands on a moving ledge where it is at that moment', () => {
    const s = newSession();
    s.start('movers');
    for (let n = 0; n < 80 && !s.nextLedge.motion; n++) {
      jumpNext(s, 1 / 60);
      settle(s, 1 / 60);
    }
    const target = s.nextLedge;
    expect(target.motion).not.toBeNull();
    jumpNext(s, 1 / 60);
    let landedAt = null;
    for (let t = 0; t < 12 && s.state === 'air'; t += PHYSICS.dt) {
      s.step();
      for (const e of s.drainEvents()) if (e.type === 'land') landedAt = { ...s.player.pos, ledge: { x: target.x, z: target.z, top: target.top } };
    }
    expect(s.currentIndex).toBe(target.index);
    expect(landedAt.y).toBeCloseTo(landedAt.ledge.top, 9);
    expect(Math.hypot(landedAt.x - landedAt.ledge.x, landedAt.z - landedAt.ledge.z)).toBeLessThanOrEqual(target.radius);
  });

  it('the ghost replays a run over moving ledges exactly', () => {
    const s = newSession();
    s.start('movers');
    let rodeMover = false;
    for (let n = 0; n < 30 && s.state !== 'over'; n++) {
      jumpNext(s, 1 / 47);
      settle(s, 1 / 47);
      if (s.standing?.motion) rodeMover = true;
      if (rodeMover && n > 22) break;
    }
    expect(rodeMover).toBe(true);
    for (let i = 0; i < 40; i++) s.update(1 / 47); // ride a little
    s.jump(1, 1.3);
    for (let t = 0; t < 12 && s.state !== 'over'; t += 1 / 60) s.update(1 / 60);
    const run = s.run;
    const g = new GhostRunner(run);
    g.advanceTo(run.ticks);
    expect(g.desynced).toBe(false);
    expect(g.session.tick).toBe(run.ticks);
    expect(g.session.player.pos).toEqual(s.player.pos);
    expect(g.session.score).toBe(s.score);
  });
});
