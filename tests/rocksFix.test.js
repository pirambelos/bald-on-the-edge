// Fixes to the falling rocks: holding still always saves a staggering climber,
// waiting off-centre never gets him pushed off, a jump that has already missed
// stays a miss, and rocks over a collapsed ledge fall on past it.
import { describe, it, expect } from 'vitest';
import { ROCKS, PHYSICS, WORLD } from '../src/config.js';
import { Course } from '../src/core/world.js';
import { rockAt, rockWarning, fallTime } from '../src/core/rocks.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';

const SEEDS = ['rocks', 'a', 'b', 'storm', 'movers', 'r1', 'r2', 's3', 's4', 's41'];
const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

/** Rock lines that pass over a ledge's rim: [{ seed, line, ledgeIndex }] */
function rimLines() {
  const out = [];
  for (const seed of SEEDS) {
    const c = new Course(seed);
    c.ensure(61);
    for (const l of c.ledges.slice(0, 60)) if (l.rocks && l.rocks.overIndex !== null) out.push({ seed, line: l.rocks, ledgeIndex: l.rocks.overIndex });
  }
  return out;
}

/** A session standing on a ledge at distance `d` from its centre, along the direction to the rock line. */
function standAt(seed, ledgeIndex, line, d) {
  const s = newSession();
  s.start(seed);
  const l = s.course.ledge(ledgeIndex);
  s.course.ledge(ledgeIndex + 5);
  s.currentIndex = l.index;
  s.standing = l;
  s.state = 'ready';
  const dx = line.x - l.x;
  const dz = line.z - l.z;
  const n = Math.hypot(dx, dz);
  s.player.pos = { x: l.x + (dx / n) * d, y: l.top, z: l.z + (dz / n) * d };
  s.player.vel = { x: 0, y: 0, z: 0 };
  return { s, l };
}

describe('staggering after a rock on a ledge', () => {
  it('holding still always saves him, wherever on the ledge the rock catches him', () => {
    const lines = rimLines();
    expect(lines.length).toBeGreaterThan(0);
    let hits = 0;
    for (const { seed, line, ledgeIndex } of lines) {
      const probe = newSession();
      probe.start(seed);
      const l = probe.course.ledge(ledgeIndex);
      const lineDist = Math.hypot(line.x - l.x, line.z - l.z);
      for (let d = 0; d < l.radius; d += 0.1) {
        if (Math.abs(lineDist - d) > line.radius + ROCKS.bodyRadius) continue; // the rock would miss him
        const { s } = standAt(seed, ledgeIndex, line, d);
        s.tick = Math.round((line.phase + line.period * 2) / PHYSICS.dt);
        let hit = false;
        for (let i = 0; i < Math.ceil(line.period / PHYSICS.dt) + 120 && s.state !== 'over'; i++) {
          s.step();
          if (s.drainEvents().some((e) => e.type === 'rockHit')) hit = true;
        }
        if (!hit) continue;
        hits++;
        expect(s.state, `${seed} ledge ${ledgeIndex} at ${d.toFixed(1)} m`).toBe('ready');
        expect(s.standing.index).toBe(ledgeIndex);
      }
    }
    expect(hits).toBeGreaterThan(5);
  });

  it('waiting off-centre through rock after rock never gets him pushed off', () => {
    const { seed, line, ledgeIndex } = rimLines()[0];
    const probe = newSession();
    probe.start(seed);
    const l = probe.course.ledge(ledgeIndex);
    const lineDist = Math.hypot(line.x - l.x, line.z - l.z);
    const { s } = standAt(seed, ledgeIndex, line, Math.max(0, lineDist - line.radius));
    s.tick = Math.round(line.phase / PHYSICS.dt);
    let hits = 0;
    for (let i = 0; i < Math.ceil((line.period * 12) / PHYSICS.dt); i++) {
      s.step();
      hits += s.drainEvents().filter((e) => e.type === 'rockHit').length;
    }
    expect(hits).toBeGreaterThan(1);
    expect(s.state).toBe('ready');
    expect(s.standing.index).toBe(ledgeIndex);
    expect(Math.hypot(s.player.pos.x - l.x, s.player.pos.z - l.z)).toBeLessThan(l.radius - ROCKS.staggerEdgeMargin + 1e-6);
  });

  it('holding the jump input while staggering still makes him slide further (off balance)', () => {
    const { seed, line, ledgeIndex } = rimLines()[0];
    const probe = newSession();
    probe.start(seed);
    const l = probe.course.ledge(ledgeIndex);
    // close enough to the line to be hit, with room towards the edge
    const d = Math.max(0, Math.hypot(line.x - l.x, line.z - l.z) - (line.radius + ROCKS.bodyRadius) * 0.5);
    const run = (held) => {
      const { s } = standAt(seed, ledgeIndex, line, d);
      s.tick = Math.round((line.phase + line.period * 2) / PHYSICS.dt);
      s.setGrip(held);
      for (let i = 0; i < Math.ceil(line.period / PHYSICS.dt) + 240 && s.state !== 'over'; i++) s.step();
      return s.state === 'over' || s.state === 'air' ? Infinity : Math.hypot(s.player.pos.x - l.x, s.player.pos.z - l.z);
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });
});

describe('a rock hitting a jump that has already missed', () => {
  it('leaves the miss as the cause and the missed jump as the mistake', () => {
    // find, on some rock gap, a weak jump that misses and is hit on the way down below every top
    let found = null;
    for (const seed of SEEDS) {
      const c = new Course(seed);
      c.ensure(40);
      const gap = c.ledges.slice(0, 39).find((l) => l.rocks && l.rocks.overIndex === null);
      if (!gap) continue;
      // put him on the departure ledge's centre (safe) at a moment before a rock, then try weak jumps
      for (let w = 0; w < Math.ceil(gap.rocks.period / PHYSICS.dt) && !found; w += 3) {
        const s = newSession();
        s.start(seed);
        const from = s.course.ledge(gap.index);
        s.course.ledge(gap.index + 5);
        s.currentIndex = from.index;
        s.standing = from;
        s.state = 'ready';
        s.player.pos = { x: from.x, y: from.top, z: from.z };
        s.tick = Math.round((gap.rocks.phase + gap.rocks.period * 3) / PHYSICS.dt) + w;
        const jumpTick = s.tick;
        // aim the weak jump at the rock line so it falls through it
        s.player.yaw = 0;
        const aim = Math.atan2(gap.rocks.x - from.x, gap.rocks.z - from.z) - s.baseYaw;
        s.jump(0.15, aim);
        let hit = null;
        for (let i = 0; i < 1500 && s.state !== 'over'; i++) {
          s.step();
          const ev = s.drainEvents().find((e) => e.type === 'rockHit');
          if (ev && hit === null) hit = { y: s.player.pos.y, tick: s.tick, state: s.state };
        }
        const below = hit && hit.y < Math.min(from.top, s.course.ledge(gap.index + 1).top) - 1;
        if (below && hit.state === 'air') found = { s, jumpTick, hitTick: hit.tick };
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    expect(found.s.state).toBe('over');
    expect(found.s.cause).not.toBe('rocked'); // the miss (or the slip off the rim it led to) stays the cause
    expect(['missed', 'slipped', 'bonked']).toContain(found.s.cause);
    expect(found.s.mistakeTick).toBeLessThan(found.hitTick); // the replay centres on the missed jump, not the hit
  });
});

describe('rocks over a ledge that collapses', () => {
  const line = { x: 0, z: 0, radius: 0.5, period: 4, phase: 0, y0: 20, endY: 5, refY: 5, overIndex: 7 };
  const reach = fallTime(line, line.endY); // seconds from breaking off to the top

  it('stop on the top while it stands, and fall on past where it was once it has collapsed', () => {
    const standing = { collapseTime: null };
    expect(rockAt(line, 4 + reach + 0.05, {}, standing).active).toBe(false); // smashed on the top
    const collapsed = { collapseTime: 3 }; // collapsed before the second rock (breaks off at 4)
    const r = rockAt(line, 4 + reach + 0.2, {}, collapsed);
    expect(r.active).toBe(true);
    expect(r.y).toBeLessThan(line.endY - line.radius);
    expect(rockAt(line, 4 + fallTime(line, WORLD.floorY) + 0.1, {}, collapsed).active).toBe(false); // gone below the course
    // a rock already on its way down when the ledge went: it still lands on what was there
    const late = { collapseTime: 4 + reach + 0.01 };
    expect(rockAt(line, 4 + reach + 0.05, {}, late).active).toBe(false);
  });

  it('throw no shadow there once the ledge has gone', () => {
    const collapsed = { collapseTime: 3 };
    expect(rockWarning(line, 4 - ROCKS.warnLead / 2, null)).toBeGreaterThan(0);
    expect(rockWarning(line, 4 - ROCKS.warnLead / 2, collapsed)).toBe(0);
    expect(rockWarning(line, 2.5, collapsed)).toBe(0); // not collapsed yet at 2.5, but nothing is announced then anyway
  });

  it('a crumbly ledge with a rock line over it (seed cr55, ledge 25): rocks pass on after the collapse', () => {
    const c = new Course('cr55');
    c.ensure(30);
    const ln = c.ledges[24].rocks;
    expect(ln.overIndex).toBe(25);
    const under = c.ledges[25];
    expect(under.crumbly).toBe(true);
    const t = ln.phase + ln.period * 2 + fallTime(ln, ln.endY) + 0.1;
    expect(rockAt(ln, t, {}, under).active).toBe(false); // standing: smashed on its top
    under.collapseTime = ln.phase + ln.period; // collapses before that rock breaks off
    const r = rockAt(ln, t, {}, under);
    expect(r.active).toBe(true);
    expect(r.y).toBeLessThan(under.top - ln.radius);
    expect(rockWarning(ln, ln.phase + ln.period * 3 - ROCKS.warnLead / 2, under)).toBe(0);
  });
});

describe('placement', () => {
  it('no rock line after a crumbly ledge (waiting there would make it collapse)', () => {
    for (const seed of SEEDS) {
      const c = new Course(seed);
      c.ensure(61);
      for (const l of c.ledges.slice(0, 60)) if (l.rocks) expect(l.crumbly, `${seed} ${l.index}`).toBe(false);
    }
  });
});
