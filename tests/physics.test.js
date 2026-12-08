import { describe, it, expect } from 'vitest';
import { PHYSICS } from '../src/config.js';
import {
  chargePower,
  launchVelocity,
  stepBody,
  findLanding,
  findSideHit,
  flightStep,
  slideStep,
  simulateJump,
  frictionAt,
} from '../src/core/physics.js';

const ledge = (x, z, top, radius) => ({ x, z, top, radius, bottom: -60, collapsed: false });

describe('charge', () => {
  it('ping-pongs between 0 and 1', () => {
    expect(chargePower(0, 2)).toBe(0);
    expect(chargePower(0.5, 2)).toBeCloseTo(0.5);
    expect(chargePower(1, 2)).toBeCloseTo(1);
    expect(chargePower(1.5, 2)).toBeCloseTo(0.5);
    expect(chargePower(2, 2)).toBeCloseTo(0);
  });
});

describe('ballistics', () => {
  it('launch velocity follows yaw convention (yaw 0 = +Z, PI/2 = +X)', () => {
    const v0 = launchVelocity(1, 0);
    expect(v0.x).toBeCloseTo(0);
    expect(v0.z).toBeGreaterThan(0);
    expect(v0.y).toBeGreaterThan(0);
    const v1 = launchVelocity(1, Math.PI / 2);
    expect(v1.x).toBeGreaterThan(0);
    expect(v1.z).toBeCloseTo(0);
  });

  it('stepping matches the analytic arc exactly (constant acceleration)', () => {
    const wind = { x: 1.5, z: -0.5 };
    const body = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 2, y: 9, z: 6 } };
    const steps = 97;
    for (let i = 0; i < steps; i++) stepBody(body, wind, PHYSICS.dt);
    const t = steps * PHYSICS.dt;
    expect(body.pos.x).toBeCloseTo(2 * t + 0.5 * 1.5 * t * t, 9);
    expect(body.pos.y).toBeCloseTo(9 * t - 0.5 * PHYSICS.gravity * t * t, 9);
    expect(body.pos.z).toBeCloseTo(6 * t - 0.5 * 0.5 * t * t, 9);
  });

  it('wind pushes a jump sideways', () => {
    const target = ledge(0, 8, 0, 2);
    const vel = launchVelocity(0.6, 0);
    const calm = simulateJump({ x: 0, y: 0, z: 0 }, vel, { x: 0, z: 0 }, [], { killY: -1 });
    const windy = simulateJump({ x: 0, y: 0, z: 0 }, vel, { x: 3, z: 0 }, [], { killY: -1 });
    expect(Math.abs(calm.pos.x)).toBeLessThan(1e-9);
    expect(windy.pos.x).toBeGreaterThan(0.5);
    expect(target).toBeTruthy();
  });
});

describe('landing', () => {
  const l = ledge(0, 5, 2, 1.5);

  it('lands only when crossing the top face downward inside the disc', () => {
    expect(findLanding({ x: 0, y: 2.2, z: 5 }, { x: 0, y: 1.9, z: 5 }, [l])?.ledge).toBe(l);
    // upward crossing
    expect(findLanding({ x: 0, y: 1.9, z: 5 }, { x: 0, y: 2.2, z: 5 }, [l])).toBeNull();
    // outside the disc
    expect(findLanding({ x: 3, y: 2.2, z: 5 }, { x: 3, y: 1.9, z: 5 }, [l])).toBeNull();
    // collapsed ledges are ignored
    expect(findLanding({ x: 0, y: 2.2, z: 5 }, { x: 0, y: 1.9, z: 5 }, [{ ...l, collapsed: true }])).toBeNull();
  });

  it('detects side hits below the top', () => {
    expect(findSideHit({ x: 0, y: 1, z: 5 }, [l])).toBe(l);
    expect(findSideHit({ x: 0, y: 3, z: 5 }, [l])).toBeNull();
    expect(findSideHit({ x: 2, y: 1, z: 5 }, [l])).toBeNull();
  });

  it('a body flying into a pillar side bonks instead of passing through', () => {
    const wall = ledge(0, 4, 5, 1.5);
    const body = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 3, z: 10 } };
    let sawBonk = false;
    for (let i = 0; i < 200; i++) {
      const r = flightStep(body, { x: 0, z: 0 }, [wall]);
      if (r.type === 'bonk') sawBonk = true;
      expect(Math.hypot(body.pos.x - wall.x, body.pos.z - wall.z) >= wall.radius || body.pos.y >= wall.top).toBe(true);
    }
    expect(sawBonk).toBe(true);
  });
});

describe('edge slip', () => {
  const l = ledge(0, 0, 0, 2);

  it('the rim is slippery and the centre grips', () => {
    expect(frictionAt(l, { x: 0, z: 0 })).toBe(PHYSICS.muGrip);
    expect(frictionAt(l, { x: 0, z: 1.9 })).toBe(PHYSICS.muRim);
  });

  it('a slide from the centre stops; the same slide on the rim goes over the edge', () => {
    const centre = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 3 } };
    let r;
    do r = slideStep(centre, l, PHYSICS.dt);
    while (r === 'sliding');
    expect(r).toBe('stopped');

    const rim = { pos: { x: 0, y: 0, z: 1.5 }, vel: { x: 0, y: 0, z: 3 } };
    do r = slideStep(rim, l, PHYSICS.dt);
    while (r === 'sliding');
    expect(r).toBe('off');
  });
});
