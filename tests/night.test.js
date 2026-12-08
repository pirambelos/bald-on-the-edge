import { describe, it, expect } from 'vitest';
import { NIGHT, PHYSICS } from '../src/config.js';
import { nightAt, batteryStep, beamAt } from '../src/core/night.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';
import { FallRecorder } from '../src/core/replay.js';
import { solveSoon } from './helpers.js';

const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

describe('nightfall', () => {
  it('darkens between ledge 40 and 50 and stays night after', () => {
    expect(nightAt(0)).toBe(0);
    expect(nightAt(NIGHT.startLedge)).toBe(0);
    expect(nightAt(45)).toBeCloseTo(0.5);
    expect(nightAt(NIGHT.endLedge)).toBe(1);
    expect(nightAt(200)).toBe(1);
    for (let i = NIGHT.startLedge; i < NIGHT.endLedge; i++) expect(nightAt(i + 1)).toBeGreaterThan(nightAt(i));
  });

  it('a checkpoint run at ledge 40+ starts at the same time of day as the run it continues', () => {
    const s = newSession();
    s.start('night', { startIndex: 40 });
    expect(s.night).toBe(nightAt(40));
    s.start('night', { startIndex: 60 });
    expect(s.night).toBe(1);
  });
});

describe('headlamp battery', () => {
  it('drains while charging, refills while standing still, clamped to 0..1', () => {
    expect(batteryStep(1, 'charging', 1)).toBeCloseTo(1 - NIGHT.batteryDrain);
    expect(batteryStep(0.5, 'ready', 1)).toBeCloseTo(0.5 + NIGHT.batteryRefill);
    expect(batteryStep(0.5, 'air', 1)).toBe(0.5);
    expect(batteryStep(0.01, 'charging', 1)).toBe(0);
    expect(batteryStep(0.99, 'ready', 1)).toBe(1);
  });

  it('in a session: holding a charge drains it, standing still brings it back', () => {
    const s = newSession();
    s.start('battery');
    s.beginCharge();
    for (let i = 0; i < 2 / PHYSICS.dt; i++) s.step();
    expect(s.battery).toBeCloseTo(1 - 2 * NIGHT.batteryDrain, 6);
    s.cancelCharge();
    for (let i = 0; i < 1 / PHYSICS.dt; i++) s.step();
    expect(s.battery).toBeCloseTo(1 - 2 * NIGHT.batteryDrain + NIGHT.batteryRefill, 6);
  });

  it('the beam is steady when charged, and flickers and narrows when low', () => {
    const full = beamAt(1, 123);
    expect(full.intensity).toBe(1);
    expect(full.angle).toBe(NIGHT.beamAngle);
    const ticks = Array.from({ length: 600 }, (_, t) => beamAt(0.05, t).intensity);
    expect(new Set(ticks).size).toBeGreaterThan(1); // flickers
    expect(Math.max(...ticks)).toBeLessThan(1); // and is dimmer
    expect(beamAt(0.05, 0).angle).toBeLessThan(NIGHT.beamAngle); // narrower
    expect(beamAt(0.05, 77)).toEqual(beamAt(0.05, 77)); // the same at the same tick
  });
});

describe('determinism', () => {
  it('the ghost replays the battery and beam of its run exactly', () => {
    const s = newSession();
    s.start('lamp');
    for (let n = 0; n < 4; n++) {
      // charge for a while each time to drain the battery
      s.beginCharge();
      for (let i = 0; i < 1.3 / PHYSICS.dt; i++) s.step();
      s.cancelCharge();
      const sol = solveSoon(s);
      s.jump(sol.power, sol.aimOffset);
      for (let t = 0; t < 12 && s.state !== 'ready'; t += 1 / 60) s.update(1 / 60);
    }
    s.jump(1, 1.3);
    for (let t = 0; t < 12 && s.state !== 'over'; t += 1 / 60) s.update(1 / 60);
    const g = new GhostRunner(s.run);
    g.advanceTo(s.run.ticks);
    expect(g.session.battery).toBe(s.battery);
    expect(g.session.beam()).toEqual(s.beam());
  });

  it('the fall replay records the night blend and the battery of each moment', () => {
    const s = newSession();
    const rec = new FallRecorder(2);
    let shown = 0.3;
    s.onTick = (x) => rec.capture(x, { rain: 0, fog: 0 }, shown);
    s.start('rec');
    s.beginCharge();
    for (let i = 0; i < 100; i++) {
      shown += 0.001;
      s.step();
    }
    const f = rec.frames();
    expect(f[50].night).toBeCloseTo(0.3 + 0.051, 6);
    expect(f[99].battery).toBeCloseTo(s.battery, 9);
    expect(f[10].battery).toBeGreaterThan(f[99].battery);
  });
});
