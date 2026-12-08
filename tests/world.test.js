import { describe, it, expect } from 'vitest';
import { Course, difficultyAt } from '../src/core/world.js';
import { solveLedgeToLedge, solveMovingCrossing } from '../src/core/solver.js';
import { WORLD, MOTION } from '../src/config.js';
import { createRng } from '../src/core/rng.js';

describe('rng', () => {
  it('is deterministic per seed', () => {
    const a = createRng('abc');
    const b = createRng('abc');
    const c = createRng('abd');
    const sa = [a.next(), a.next(), a.next()];
    expect([b.next(), b.next(), b.next()]).toEqual(sa);
    expect(c.next()).not.toBe(sa[0]);
  });
});

describe('course generation', () => {
  it('is deterministic for a seed and independent of chunking', () => {
    const a = new Course('seed-1');
    a.ensure(60);
    const b = new Course('seed-1');
    for (let n = 10; n <= 60; n += 7) b.ensure(n);
    b.ensure(60);
    expect(b.ledges.slice(0, 60)).toEqual(a.ledges.slice(0, 60));
    expect(b.winds.slice(0, 58)).toEqual(a.winds.slice(0, 58));
    const c = new Course('seed-2');
    c.ensure(60);
    expect(c.ledges[5]).not.toEqual(a.ledges[5]);
  });

  it('gives the same layout whenever it is generated (moving ledges never shift what follows)', () => {
    const layout = (c) =>
      c.ledges.slice(0, 70).map((l) => {
        const b = l.motion ? l.motion.base : l;
        return [b.x, b.z, b.top, l.radius, l.crumbly, l.weather, l.anchor, l.rocks, l.motion && l.motion.phase];
      });
    for (const seed of ['movers', 'storm', 'a']) {
      const still = new Course(seed);
      still.ensure(70);
      // the same course generated while it is being played: ledges move between extensions
      const played = new Course(seed);
      for (let n = 2; n <= 70; n++) {
        played.setTime(n * 0.37);
        played.ensure(n);
      }
      expect(played.movers.length).toBeGreaterThan(0);
      expect(layout(played)).toEqual(layout(still));
    }
  });

  it('every jump is reachable under its wind, for many seeds', () => {
    for (const seed of ['a', 'b', 'c', 'cliff', '42', 'bald', 'zz9']) {
      const course = new Course(seed);
      course.ensure(70);
      for (let i = 0; i < 68; i++) {
        const from = course.ledges[i];
        const to = course.ledges[i + 1];
        const w = course.windFor(i);
        const sol = from.motion || to.motion ? solveMovingCrossing(from, to, w, MOTION.departSamples) : solveLedgeToLedge(from, to, w);
        expect(sol, `seed ${seed} jump ${i}->${i + 1}`).not.toBeNull();
      }
    }
  });

  it('ledges never overlap and the course moves forward', () => {
    const course = new Course('overlap');
    course.ensure(80);
    const L = course.ledges;
    for (let i = 0; i < L.length; i++) {
      for (let j = i + 1; j < L.length; j++) {
        const d = Math.hypot(L[i].x - L[j].x, L[i].z - L[j].z);
        expect(d).toBeGreaterThan(L[i].radius + L[j].radius);
      }
      if (i > 0) expect(L[i].z).toBeGreaterThan(L[i - 1].z);
      expect(L[i].top).toBeGreaterThanOrEqual(WORLD.topMin);
      expect(L[i].top).toBeLessThanOrEqual(WORLD.topMax);
    }
  });

  it('crumbly ledges only appear after the warm-up and get harder over time', () => {
    const course = new Course('crumble');
    course.ensure(120);
    expect(course.ledges.slice(0, WORLD.crumbleFrom).some((l) => l.crumbly)).toBe(false);
    expect(course.ledges.some((l) => l.crumbly)).toBe(true);
    expect(difficultyAt(0)).toBe(0);
    expect(difficultyAt(1000)).toBe(1);
    const avgR = (a, b) => course.ledges.slice(a, b).reduce((s, l) => s + l.radius, 0) / (b - a);
    expect(avgR(80, 120)).toBeLessThan(avgR(1, 20));
  });
});
