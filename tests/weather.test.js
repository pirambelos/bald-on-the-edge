import { describe, it, expect } from 'vitest';
import { PHYSICS, WEATHER } from '../src/config.js';
import { Course, makeLedge } from '../src/core/world.js';
import { frictionAt, rimStartFor, slideStep } from '../src/core/physics.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';
import { solveSoon } from './helpers.js';

const weathers = (course, n) => course.ledges.slice(0, n).map((l) => l.weather);

describe('weather plan', () => {
  it('is decided by the seed, the same in any generation order, clear before ledge 10', () => {
    const a = new Course('storm');
    a.ensure(150);
    const b = new Course('storm');
    for (let n = 30; n <= 150; n += 17) b.ensure(n);
    b.ensure(150);
    expect(weathers(b, 150)).toEqual(weathers(a, 150));
    expect(weathers(a, WEATHER.firstAt).every((w) => w === 'clear')).toBe(true);
    const other = new Course('calm-seas');
    other.ensure(150);
    expect(weathers(other, 150)).not.toEqual(weathers(a, 150));
  });

  it('has stretches of rain and fog of the configured lengths', () => {
    const seen = new Set();
    for (const seed of ['storm', 'a', 'b', 'c']) {
      const c = new Course(seed);
      c.ensure(160);
      const w = weathers(c, 160);
      // run lengths (ignoring the last, possibly cut-off stretch)
      let start = WEATHER.firstAt;
      for (let i = WEATHER.firstAt + 1; i < w.length; i++) {
        if (w[i] !== w[i - 1]) {
          const kind = w[i - 1];
          seen.add(kind);
          const len = i - start;
          if (start > WEATHER.firstAt) {
            const [min, max] = WEATHER[`${kind}Length`];
            expect(len, `${seed} ${kind} at ${start}`).toBeGreaterThanOrEqual(min);
            expect(len).toBeLessThanOrEqual(max);
          }
          if (kind !== 'clear') expect(w[i]).toBe('clear'); // weather always clears in between
          start = i;
        }
      }
    }
    expect(seen.has('rain')).toBe(true);
    expect(seen.has('fog')).toBe(true);
  });
});

describe('rain on the ledges', () => {
  it('widens the slippery rim and makes the top slicker', () => {
    const dry = makeLedge(0, 0, 0, 0, 2);
    const wet = makeLedge(0, 0, 0, 0, 2, { weather: 'rain' });
    const foggy = makeLedge(0, 0, 0, 0, 2, { weather: 'fog' });
    expect(rimStartFor(wet)).toBeLessThan(rimStartFor(dry));
    expect(rimStartFor(foggy)).toBe(PHYSICS.rimStart); // fog only hides things
    const mid = { x: 0, z: 2 * ((WEATHER.rain.rimStart + PHYSICS.rimStart) / 2) };
    expect(frictionAt(dry, mid)).toBe(PHYSICS.muGrip);
    expect(frictionAt(wet, mid)).toBe(WEATHER.rain.muRim); // already on the wet rim
    expect(frictionAt(wet, { x: 0, z: 0 })).toBeLessThan(frictionAt(dry, { x: 0, z: 0 }));
    // the same slide goes further on a wet top
    const slide = (ledge) => {
      const body = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 3 } };
      while (slideStep(body, ledge, PHYSICS.dt) === 'sliding');
      return body.pos.z;
    };
    expect(slide(wet)).toBeGreaterThan(slide(dry));
  });

  it('every jump stays makeable in the rain (generation accounts for wet tops)', () => {
    // covered for all seeds by the world reachability test; here make sure rain ledges are part of it
    const c = new Course('storm');
    c.ensure(80);
    expect(c.ledges.some((l) => l.weather === 'rain')).toBe(true);
  });

  it('the ghost replays a run through rain and fog exactly', () => {
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    s.start('storm');
    const kinds = new Set();
    for (let n = 0; n < 40 && s.state !== 'over'; n++) {
      const sol = solveSoon(s, {}, { dt: 1 / 50 }); // (waits for birds in the way)
      if (!sol) break;
      s.jump(sol.power, sol.aimOffset);
      for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += 1 / 50) s.update(1 / 50);
      kinds.add(s.weather);
    }
    expect(kinds.has('rain') || kinds.has('fog')).toBe(true);
    s.jump(1, 1.3);
    for (let t = 0; t < 12 && s.state !== 'over'; t += 1 / 60) s.update(1 / 60);
    const run = s.run;
    const g = new GhostRunner(run);
    g.advanceTo(run.ticks);
    expect(g.desynced).toBe(false);
    expect(g.session.player.pos).toEqual(s.player.pos);
    expect(g.session.score).toBe(s.score);
  });
});
