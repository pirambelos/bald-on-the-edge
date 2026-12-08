import { describe, it, expect } from 'vitest';
import { PHYSICS, ROPE, WORLD } from '../src/config.js';
import { airTick, constrainRope, findAnchor, stepBody } from '../src/core/physics.js';
import { Course } from '../src/core/world.js';
import { solveRopeCrossing, solveLedgeToLedge } from '../src/core/solver.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';

const calm = { x: 0, z: 0 };
const dist = (p, a) => Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);

describe('rope physics', () => {
  it('hooks only an anchor in reach, and only while gripping', () => {
    const anchor = { x: 0, y: 5, z: 0 };
    const near = { pos: { x: 0, y: 5 - ROPE.reach + 0.1, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
    expect(findAnchor(near.pos, [anchor])).toBe(anchor);
    expect(findAnchor({ x: 0, y: 0, z: 0 }, [anchor])).toBeNull();
    expect(airTick({ pos: { ...near.pos }, vel: { x: 0, y: 0, z: 0 } }, null, false, calm, [], [anchor]).rope).toBeNull();
    const t = airTick(near, null, true, calm, [], [anchor]);
    expect(t.hooked).toBe(true);
    expect(t.rope.anchor).toBe(anchor);
  });

  it('swings like a pendulum: fixed length, back and forth, energy roughly kept', () => {
    const anchor = { x: 0, y: 10, z: 0 };
    const L = 3;
    const body = { pos: { x: 0, y: 10, z: L }, vel: { x: 0, y: 0, z: 0 } }; // released horizontally
    const rope = { anchor, length: L };
    let minZ = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 600; i++) {
      stepBody(body, calm, PHYSICS.dt);
      constrainRope(body, rope);
      expect(dist(body.pos, anchor)).toBeCloseTo(L, 9);
      minZ = Math.min(minZ, body.pos.z);
      if (i > 60) maxY = Math.max(maxY, body.pos.y);
    }
    expect(minZ).toBeLessThan(-L * 0.8); // reached the other side
    expect(maxY).toBeGreaterThan(10 - L * 0.4); // climbed back up most of the way
  });

  it('wind pushes a hanging climber sideways', () => {
    const anchor = { x: 0, y: 10, z: 0 };
    const rope = { anchor, length: 3 };
    const body = { pos: { x: 0, y: 7, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
    for (let i = 0; i < 120; i++) airTick(body, rope, true, { x: 4, z: 0 }, [], [anchor]);
    expect(body.pos.x).toBeGreaterThan(0.3);
  });

  it('letting go keeps the current velocity', () => {
    const anchor = { x: 0, y: 10, z: 0 };
    const body = { pos: { x: 0, y: 7, z: 0 }, vel: { x: 0, y: 0, z: 5 } };
    const before = { ...body.vel };
    const t = airTick(body, { anchor, length: 3 }, false, calm, [], [anchor]);
    expect(t.released).toBe(true);
    expect(t.rope).toBeNull();
    expect(body.vel.z).toBeCloseTo(before.z, 9);
    expect(body.vel.y).toBeCloseTo(-PHYSICS.gravity * PHYSICS.dt, 9);
  });
});

describe('anchor placement', () => {
  it('anchors hang only from ledge 8 on, above both ledges, between them', () => {
    let count = 0;
    for (const seed of ['a', 'rope', 'bald']) {
      const c = new Course(seed);
      c.ensure(80);
      for (let i = 0; i < 79; i++) {
        const l = c.ledges[i];
        if (!l.anchor) continue;
        count++;
        const next = c.ledges[i + 1];
        expect(i).toBeGreaterThanOrEqual(WORLD.anchorFrom);
        expect(l.anchor.y).toBeGreaterThan(Math.max(l.top, next.top));
        const along = ((l.anchor.x - l.x) * (next.x - l.x) + (l.anchor.z - l.z) * (next.z - l.z)) / ((next.x - l.x) ** 2 + (next.z - l.z) ** 2);
        expect(along).toBeGreaterThan(0);
        expect(along).toBeLessThan(1);
      }
    }
    expect(count).toBeGreaterThan(10);
  });

  it('every anchored gap can be crossed both with and without the rope', () => {
    for (const seed of ['a', 'rope', 'bald', '42']) {
      const c = new Course(seed);
      c.ensure(70);
      for (let i = 0; i < 68; i++) {
        const from = c.ledges[i];
        if (!from.anchor) continue;
        const to = c.ledges[i + 1];
        const w = c.windFor(i);
        expect(solveLedgeToLedge(from, to, w), `plain ${seed} ${i}`).not.toBeNull();
        const start = { x: from.x, y: from.top, z: from.z };
        expect(solveRopeCrossing(start, to, from.anchor, w, [from, to]), `rope ${seed} ${i}`).not.toBeNull();
      }
    }
  });
});

describe('rope in a run', () => {
  const FRAME = 1 / 60;

  /** Play solver jumps until standing on a ledge with an anchor ahead, then cross it on the rope. */
  function ropeRun(seed) {
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    s.start(seed);
    for (let guard = 0; guard < 60; guard++) {
      const from = s.standing;
      if (from.anchor) {
        const i = s.currentIndex;
        const sol = s.solveNextRopeJump();
        if (sol) {
          const events = [];
          const jumpTick = s.tick;
          s.jump(sol.power, sol.aimOffset);
          s.setGrip(true);
          while (s.tick < jumpTick + sol.releaseAfter) {
            s.step();
            events.push(...s.drainEvents().map((e) => e.type));
          }
          s.setGrip(false);
          for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += FRAME) {
            s.update(FRAME);
            events.push(...s.drainEvents().map((e) => e.type));
          }
          return { s, events, crossedTo: i + 1 };
        }
      }
      const sol = s.solveNextJump();
      s.jump(sol.power, sol.aimOffset);
      for (let t = 0; t < 12 && s.state !== 'ready'; t += FRAME) s.update(FRAME);
    }
    throw new Error('no rope gap found');
  }

  it('hooks, swings and lets go to land on the next ledge', () => {
    const { s, events, crossedTo } = ropeRun('rope');
    expect(events).toContain('hook');
    expect(s.state).toBe('ready');
    expect(s.currentIndex).toBe(crossedTo);
  });

  it('the ghost replays rope swings exactly', () => {
    const { s } = ropeRun('rope');
    // finish the run with a miss so it has an end
    s.jump(1, 1.3);
    for (let t = 0; t < 12 && s.state !== 'over'; t += FRAME) s.update(FRAME);
    const run = s.run;
    expect(run.inputs.some((e) => e.type === 'grip' && e.on)).toBe(true);
    const g = new GhostRunner(run);
    let sawSwing = false;
    for (let t = 0; t <= run.ticks; t += 5) {
      g.advanceTo(t);
      if (g.session.state === 'swinging') sawSwing = true;
    }
    g.advanceTo(run.ticks);
    expect(sawSwing).toBe(true);
    expect(g.desynced).toBe(false);
    expect(g.session.tick).toBe(run.ticks);
    expect(g.session.player.pos).toEqual(s.player.pos);
    expect(g.session.score).toBe(s.score);
  });
});
