import { describe, it, expect } from 'vitest';
import { BIOMES, PHYSICS, CHARGE, MOTION } from '../src/config.js';
import { zoneAt, biomeWeights, windAt, chargePeriodAt, summitWind } from '../src/core/biome.js';
import { frictionAt, slideVelocityFromLanding, simulateJump, launchVelocity, chargePower } from '../src/core/physics.js';
import { solveLedgeToLedge, solveMovingCrossing, solveRopeCrossing } from '../src/core/solver.js';
import { Course } from '../src/core/world.js';
import { Session, quantizePower } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';
import { FallRecorder } from '../src/core/replay.js';
import { encodeChallenge, decodeChallenge } from '../src/core/challenge.js';
import { solveSoon } from './helpers.js';

const [, SNOW, SUMMIT] = BIOMES.zones;
const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
const courses = {};
const course = (seed, n = 150) => {
  if (!courses[seed]) {
    courses[seed] = new Course(seed);
    courses[seed].ensure(n);
  }
  return courses[seed];
};

describe('zones', () => {
  it('a zone per ledge, and a look that blends smoothly over the border ledges', () => {
    expect(zoneAt(0)).toBe('crags');
    expect(zoneAt(SNOW.from - 1)).toBe('crags');
    expect(zoneAt(SNOW.from)).toBe('snow');
    expect(zoneAt(SUMMIT.from - 1)).toBe('snow');
    expect(zoneAt(SUMMIT.from)).toBe('summit');
    expect(zoneAt(500)).toBe('summit');
    const half = BIOMES.blend / 2;
    expect(biomeWeights(SNOW.from - half - 1)).toEqual({ crags: 1, snow: 0, summit: 0 });
    expect(biomeWeights(SNOW.from + half + 1)).toEqual({ crags: 0, snow: 1, summit: 0 });
    expect(biomeWeights(SUMMIT.from + half + 1)).toEqual({ crags: 0, snow: 0, summit: 1 });
    let prev = biomeWeights(SNOW.from - half - 1);
    for (let x = SNOW.from - half; x <= SUMMIT.from + half + 1; x += 0.25) {
      const w = biomeWeights(x);
      expect(w.crags + w.snow + w.summit).toBeCloseTo(1, 9);
      // smooth: no jumps between close positions
      for (const k of ['crags', 'snow', 'summit']) expect(Math.abs(w[k] - prev[k])).toBeLessThan(0.2);
      prev = w;
    }
    const mid = biomeWeights(SNOW.from);
    expect(mid.crags).toBeCloseTo(0.5, 6);
    expect(mid.snow).toBeCloseTo(0.5, 6);
  });
});

describe('icy ledges', () => {
  it('only in the snow zone, about the configured share, the same for a seed', () => {
    for (const seed of ['bio-a', 'bio-b']) {
      const c = course(seed);
      const icy = c.ledges.filter((l) => l.icy);
      for (const l of icy) expect(zoneAt(l.index)).toBe('snow');
      const n = SUMMIT.from - SNOW.from;
      expect(icy.length).toBeGreaterThan(n * BIOMES.icy.chance * 0.4);
      expect(icy.length).toBeLessThan(n * BIOMES.icy.chance * 1.8);
      const again = new Course(seed);
      again.ensure(150);
      expect(again.ledges.map((l) => l.icy)).toEqual(c.ledges.map((l) => l.icy));
    }
  });

  it('a much slipperier top and a slight slide after every landing', () => {
    const plain = { x: 0, z: 0, radius: 2, weather: 'clear', icy: false };
    const icy = { ...plain, icy: true };
    for (const p of [{ x: 0.3, z: 0 }, { x: 1.9, z: 0 }]) {
      expect(frictionAt(icy, p)).toBeCloseTo(frictionAt(plain, p) * BIOMES.icy.friction, 12);
    }
    const land = { x: 4, y: -6, z: 0 };
    expect(slideVelocityFromLanding(land, PHYSICS, icy).x).toBeCloseTo(4 * BIOMES.icy.landingKeep, 12);
    expect(slideVelocityFromLanding(land, PHYSICS).x).toBeCloseTo(4 * PHYSICS.landingKeep, 12);
    const soft = { x: 0.2, y: -6, z: 0 };
    expect(Math.hypot(slideVelocityFromLanding(soft, PHYSICS, icy).x, slideVelocityFromLanding(soft, PHYSICS, icy).z)).toBeCloseTo(BIOMES.icy.minSlide, 12);
  });

  it('in a run, landing on ice slides further than the same landing on rock', () => {
    const c = course('bio-a');
    const target = c.ledges.find((l) => l.icy && !c.ledges[l.index - 1].motion && !l.motion && !c.ledges[l.index - 1].crumbly);
    const slideAfter = (icy) => {
      const s = newSession();
      s.start('bio-a', { startIndex: 20 });
      const from = s.course.ledge(target.index - 1);
      const to = s.course.ledge(target.index);
      to.icy = icy; // the same ledge, with and without ice
      s.currentIndex = from.index;
      s.standing = from;
      s.player.pos = { x: from.x, y: from.top, z: from.z };
      s.near.index = -1;
      const sol = s.solveNextJump();
      s.jump(sol.power, sol.aimOffset);
      let landed = null;
      for (let k = 0; k < 900; k++) {
        s.step();
        for (const e of s.drainEvents()) if (e.type === 'land') landed = { ...s.player.pos };
        if (landed && s.state === 'ready') break;
      }
      return Math.hypot(s.player.pos.x - landed.x, s.player.pos.z - landed.z);
    };
    expect(slideAfter(true)).toBeGreaterThan(slideAfter(false));
  });
});

describe('the summit', () => {
  it('stronger, gusty winds: the gust follows the time since the jump', () => {
    const c = course('bio-a');
    const base = { x: 2, z: -1 };
    const w = summitWind(base, { gustAmp: 0.3, gustPeriod: 1, gustPhase: 0 });
    expect(Math.hypot(w.x, w.z)).toBeCloseTo(Math.hypot(base.x, base.z) * BIOMES.summit.windFactor, 12);
    expect(windAt(w, 0.25).x).toBeCloseTo(w.x * 1.3, 12);
    expect(windAt(w, 0.75).x).toBeCloseTo(w.x * 0.7, 12);
    expect(windAt(base, 3)).toBe(base); // no gust below the summit
    for (let i = SUMMIT.from; i < 148; i++) expect(c.windFor(i).gust).toBeTruthy();
    for (let i = 0; i < SUMMIT.from; i++) expect(c.windFor(i).gust).toBeUndefined();
  });

  it('the session flies in the very gusts the generator proved (same landing as simulateJump)', () => {
    const s = newSession();
    s.start('bio-a', { startIndex: SUMMIT.from });
    const sol = solveSoon(s);
    const start = { ...s.player.pos };
    const wind = s.course.windFor(s.currentIndex);
    const ledges = s.course.nearby(s.currentIndex);
    s.jump(sol.power, sol.aimOffset);
    expect(s.player.vel).toEqual(launchVelocity(quantizePower(sol.power), s.player.yaw)); // (a still ledge: no carry-over)
    const sim = simulateJump(start, { ...s.player.vel }, wind, ledges);
    let point = null;
    for (let k = 0; k < 900 && !point; k++) {
      s.step();
      for (const e of s.drainEvents()) if (e.type === 'land') point = { x: e.x, z: e.z };
    }
    expect(sim.type).toBe('land');
    expect(point.x).toBeCloseTo(sim.point.x, 9);
    expect(point.z).toBeCloseTo(sim.point.z, 9);
  });

  it('thin air: the power bar fills faster', () => {
    expect(chargePeriodAt(SUMMIT.from)).toBeCloseTo(CHARGE.period * BIOMES.summit.chargeFactor, 12);
    expect(chargePeriodAt(SUMMIT.from - 1)).toBe(CHARGE.period);
    const powerAfter = (startIndex) => {
      const s = newSession();
      s.start('bio-a', { startIndex });
      s.beginCharge();
      for (let k = 0; k < 60; k++) s.step();
      return s.power;
    };
    expect(powerAfter(SUMMIT.from)).toBeGreaterThan(powerAfter(SNOW.from));
    expect(powerAfter(SUMMIT.from)).toBeCloseTo(chargePower(60 * PHYSICS.dt, CHARGE.period * BIOMES.summit.chargeFactor), 9);
  });
});

describe('every crossing stays possible', () => {
  it('through the snow and the summit, ice and gusts included (plain, moving and rope)', () => {
    for (const seed of ['bio-a', 'bio-b']) {
      const c = course(seed);
      for (let i = SNOW.from - 4; i < 146; i++) {
        const from = c.ledges[i];
        const to = c.ledges[i + 1];
        const w = c.windFor(i);
        const sol = from.motion || to.motion ? solveMovingCrossing(from, to, w, MOTION.departSamples) : solveLedgeToLedge(from, to, w);
        expect(sol, `${seed} ${i}->${i + 1}`).not.toBeNull();
        if (from.anchor) {
          expect(solveRopeCrossing({ x: from.x, y: from.top, z: from.z }, to, from.anchor, w, [from, to]), `rope ${seed} ${i}`).not.toBeNull();
        }
      }
    }
  });
});

describe('biomes replay exactly', () => {
  function climb(startIndex, jumps, outfit = null) {
    const s = newSession();
    const rec = new FallRecorder(3);
    s.onTick = (x) => rec.capture(x, { rain: 0, fog: 0, snow: 0.6, summit: 0.4 }, 0);
    s.start('bio-run', { startIndex, outfit });
    const events = [];
    for (let j = 0; j < jumps && s.state !== 'over'; j++) {
      const sol = solveSoon(s);
      if (!sol) break;
      s.beginCharge(); // charging runs at the zone's speed: the ghost must charge too
      for (let k = 0; k < 9; k++) s.step();
      s.jump(sol.power, sol.aimOffset);
      for (let k = 0; k < 900 && s.state !== 'ready' && s.state !== 'over'; k++) {
        s.step();
        for (const e of s.drainEvents()) events.push(e.type);
      }
    }
    s.jump(1, 1.2);
    for (let k = 0; k < 2400 && s.state !== 'over'; k++) s.step();
    return { s, rec, events };
  }

  it('snow and summit runs: ghost and challenge code match, the replay keeps the biome look', () => {
    for (const startIndex of [SNOW.from - 2, SUMMIT.from - 1]) {
      const { s, rec, events } = climb(startIndex, 5);
      expect(events).toContain('zone'); // crossed into the next zone
      for (const run of [s.run, decodeChallenge(encodeChallenge(s.run, 'B')).challenge]) {
        const g = new GhostRunner(run);
        g.advanceTo(s.run.ticks + 5);
        expect(g.session.player.pos).toEqual(s.player.pos);
        expect(g.session.score).toBe(s.score);
        expect(g.session.battery).toBe(s.battery);
      }
      const f = rec.frames().at(-1);
      expect(f.snow).toBe(0.6);
      expect(f.summit).toBe(0.4);
    }
  });
});
