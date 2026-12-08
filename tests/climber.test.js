import { describe, it, expect } from 'vitest';
import { CLIMBERS, PHYSICS, MOTION, STORAGE_KEY, BIRDS } from '../src/config.js';
import { climberPhysics, CLIMBER_IDS } from '../src/core/climber.js';
import { launchVelocity, frictionAt, stepBody, flightStep, slideVelocityFromLanding } from '../src/core/physics.js';
import { solveLedgeToLedge, solveMovingCrossing, solveRopeCrossing } from '../src/core/solver.js';
import { Course } from '../src/core/world.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { SettingsStore } from '../src/core/settings.js';
import { GhostStore, GhostRunner } from '../src/core/ghost.js';
import { HistoryStore, rerun } from '../src/core/history.js';
import { FallRecorder } from '../src/core/replay.js';
import { makeFlight, flockCenter } from '../src/core/wildlife.js';
import { encodeChallenge, decodeChallenge } from '../src/core/challenge.js';
import { solveSoon } from './helpers.js';

const sturdy = climberPhysics('sturdy');
const wiry = climberPhysics('wiry');
const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

describe('the two climbers', () => {
  it('the sturdy climber is the original physics', () => {
    for (const k of ['gravity', 'minSpeed', 'maxSpeed', 'muGrip', 'muRim', 'landingKeep']) expect(sturdy[k]).toBe(PHYSICS[k]);
    expect(CLIMBER_IDS).toEqual(['sturdy', 'wiry']);
  });

  it('the wiry one jumps a little farther', () => {
    const a = launchVelocity(0.7, 0, sturdy);
    const b = launchVelocity(0.7, 0, wiry);
    expect(b.z / a.z).toBeCloseTo(CLIMBERS.wiry.speed, 9);
    expect(CLIMBERS.wiry.speed).toBeGreaterThan(1);
  });

  it('slides more on slippery rims and ice, not on a dry, firm middle', () => {
    const plain = { x: 0, z: 0, radius: 2, weather: 'clear', icy: false };
    const icy = { ...plain, icy: true };
    const rim = { x: 1.9, z: 0 };
    const middle = { x: 0.2, z: 0 };
    expect(frictionAt(plain, rim, wiry)).toBeCloseTo(frictionAt(plain, rim, sturdy) * CLIMBERS.wiry.slip, 12);
    expect(frictionAt(icy, middle, wiry)).toBeCloseTo(frictionAt(icy, middle, sturdy) * CLIMBERS.wiry.slip, 12);
    expect(frictionAt(plain, middle, wiry)).toBe(frictionAt(plain, middle, sturdy));
    expect(slideVelocityFromLanding({ x: 3, y: -5, z: 0 }, wiry)).toEqual(slideVelocityFromLanding({ x: 3, y: -5, z: 0 }, sturdy));
  });

  it('is pushed harder by the wind', () => {
    const run = (P) => stepBody({ pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } }, { x: 2, z: 0 }, 0.5, P).vel.x;
    expect(run(wiry) / run(sturdy)).toBeCloseTo(CLIMBERS.wiry.wind, 9);
  });

  it('swings faster on the rope', () => {
    const swing = (P) => {
      const body = { pos: { x: -3, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
      const rope = { anchor: { x: 0, y: 3, z: 0 }, length: Math.hypot(3, 3) };
      for (let k = 0; k < 40; k++) flightStep(body, { x: 0, z: 0 }, [], P.dt, P, rope);
      return body.pos.x; // how far round the swing after the same time
    };
    expect(swing(wiry)).toBeGreaterThan(swing(sturdy));
  });

  it('is pushed harder by birds (and rocks and the goat use the same factor)', () => {
    const push = (climber) => {
      const s = newSession();
      s.start('push', { climber });
      s.jump(0, 0);
      // a flock high in the open air, away from every ledge
      const f = makeFlight({ index: 0, x: 40, y: 30, z: -40, count: 5, seed: 1 }, s.time, 40, 30, -40, { x: 1, z: 0 });
      s.flights.push(f);
      const c = flockCenter(f, s.time - f.time + PHYSICS.dt);
      s.player.pos = { x: c.x, y: c.y - 0.9, z: c.z };
      s.player.vel = { x: 0, y: 0, z: 0 };
      s.step();
      return s.player.vel.x;
    };
    expect(push('sturdy')).toBeCloseTo(BIRDS.push, 3); // (plus one tick of wind)
    expect(push('wiry')).toBeCloseTo(BIRDS.push * CLIMBERS.wiry.knock, 3);
  });
});

describe('the course stays possible for both climbers', () => {
  it('every crossing (plain, moving, rope) for each climber', () => {
    for (const seed of ['both-a', 'both-b']) {
      const c = new Course(seed);
      c.ensure(130);
      for (let i = 0; i < 128; i++) {
        const from = c.ledges[i];
        const to = c.ledges[i + 1];
        const w = c.windFor(i);
        for (const P of [sturdy, wiry]) {
          const sol = from.motion || to.motion ? solveMovingCrossing(from, to, w, MOTION.departSamples, undefined, P) : solveLedgeToLedge(from, to, w, [from, to], P);
          expect(sol, `${seed} ${i}->${i + 1} ${P.climber}`).not.toBeNull();
          if (from.anchor) expect(solveRopeCrossing({ x: from.x, y: from.top, z: from.z }, to, from.anchor, w, [from, to], { physics: P }), `rope ${i} ${P.climber}`).not.toBeNull();
        }
      }
    }
  });

  it('a solver-driven wiry climber climbs 30 ledges', () => {
    const s = newSession();
    s.start('wiry-climb', { climber: 'wiry' });
    for (let j = 0; j < 30; j++) {
      const sol = solveSoon(s, {}, { maxSeconds: 20 });
      expect(sol, `jump ${j}`).not.toBeNull();
      s.jump(sol.power, sol.aimOffset);
      for (let k = 0; k < 900 && s.state !== 'ready' && s.state !== 'over'; k++) s.step();
      if (s.state === 'over') break;
    }
    expect(s.score).toBeGreaterThanOrEqual(25);
  });
});

describe('the choice and the runs', () => {
  it('the choice is saved, per player', () => {
    const storage = createMemoryStorage();
    const a = new SettingsStore(storage);
    expect(a.values.climbers).toEqual(['sturdy', 'sturdy']);
    expect(a.setClimber(0, 'wiry')).toBe(true);
    expect(a.setClimber(1, 'wiry')).toBe(true);
    expect(a.setClimber(0, 'goat')).toBe(false);
    expect(new SettingsStore(storage).values.climbers).toEqual(['wiry', 'wiry']);
  });

  it('recorded with the run: history, challenge code', () => {
    const s = newSession();
    s.start('rec', { climber: 'wiry' });
    s.jump(1, 1.2);
    for (let k = 0; k < 2400 && s.state !== 'over'; k++) s.step();
    expect(s.run.climber).toBe('wiry');
    expect(decodeChallenge(encodeChallenge(s.run, '')).challenge.climber).toBe('wiry');
    const h = new HistoryStore();
    h.record({ date: 1, seed: 'rec', mode: 'normal', startIndex: 0, score: s.score, time: 1, cause: s.cause, climber: s.climber });
    expect(h.runs[0].climber).toBe('wiry');
  });

  it('the ghost, a code and the fall replay play the run with its own climber', () => {
    const s = newSession();
    const rec = new FallRecorder(4);
    s.onTick = (x) => rec.capture(x);
    s.start('wiry-ghost', { climber: 'wiry' });
    for (let j = 0; j < 4 && s.state !== 'over'; j++) {
      const sol = solveSoon(s);
      s.beginCharge();
      for (let k = 0; k < 8; k++) s.step();
      s.jump(sol.power, sol.aimOffset);
      for (let k = 0; k < 900 && s.state !== 'ready' && s.state !== 'over'; k++) s.step();
    }
    s.jump(1, 1.2);
    for (let k = 0; k < 2400 && s.state !== 'over'; k++) s.step();
    expect(rec.climber).toBe('wiry');
    const storage = createMemoryStorage();
    new GhostStore(storage).offer(s.run);
    const run = new GhostStore(storage).forSeed('wiry-ghost', 'wiry');
    expect(run.climber).toBe('wiry');
    expect(new GhostStore(storage).forSeed('wiry-ghost')).toBeNull(); // the sturdy climber has his own ghosts
    const g = new GhostRunner(run);
    g.advanceTo(s.run.ticks + 5);
    expect(g.session.climber).toBe('wiry');
    expect(g.session.player.pos).toEqual(s.player.pos);
    const again = rerun(newSession(), decodeChallenge(encodeChallenge(s.run, '')).challenge);
    expect(again.player.pos).toEqual(s.player.pos);
    // the same inputs as the sturdy climber end elsewhere: the climber really matters
    const wrong = rerun(newSession(), { ...decodeChallenge(encodeChallenge(s.run, '')).challenge, climber: 'sturdy' });
    expect(wrong.player.pos).not.toEqual(s.player.pos);
  });

  it('each climber keeps his own best', () => {
    const storage = createMemoryStorage();
    const boards = { sturdy: new Scoreboard(storage), wiry: new Scoreboard(storage, `${STORAGE_KEY}.wiry`) };
    boards.sturdy.reset(0, true);
    boards.sturdy.reach(12);
    boards.sturdy.save();
    boards.wiry.reset(0, true);
    boards.wiry.reach(5);
    boards.wiry.save();
    expect(new Scoreboard(storage).best).toBe(12);
    expect(new Scoreboard(storage, `${STORAGE_KEY}.wiry`).best).toBe(5);
  });
});
