import { describe, it, expect } from 'vitest';
import { segmentCylinderHit, clipCamera, chasePosition, screenAngle } from '../src/core/cameraMath.js';
import { createRng } from '../src/core/rng.js';

const cyl = { x: 0, z: 5, radius: 1, top: 3, bottom: -60 };
const insideRock = (p, c) => Math.hypot(p.x - c.x, p.z - c.z) < c.radius && p.y < c.top && p.y > c.bottom;

describe('camera collision', () => {
  it('finds side and cap intersections', () => {
    expect(segmentCylinderHit({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }, cyl)).toBeCloseTo(0.4);
    expect(segmentCylinderHit({ x: 0, y: 10, z: 5 }, { x: 0, y: 0, z: 5 }, cyl)).toBeCloseTo(0.7);
    expect(segmentCylinderHit({ x: 0, y: 10, z: 0 }, { x: 0, y: 10, z: 10 }, cyl)).toBeNull();
    expect(segmentCylinderHit({ x: 3, y: 0, z: 0 }, { x: 3, y: 0, z: 10 }, cyl)).toBeNull();
  });

  it('pulls the camera in front of rock between it and the climber', () => {
    const target = { x: 0, y: 1, z: 0 };
    const desired = { x: 0, y: 1, z: 10 };
    const cam = clipCamera(target, desired, [cyl], 0.35);
    expect(cam.z).toBeLessThan(4);
    expect(insideRock(cam, cyl)).toBe(false);
  });

  it('never ends up inside rock (randomised)', () => {
    const rng = createRng('cam');
    const cyls = Array.from({ length: 6 }, () => ({
      x: rng.range(-6, 6), z: rng.range(-6, 6), radius: rng.range(0.8, 2.5), top: rng.range(-3, 3), bottom: -60,
    }));
    for (let i = 0; i < 2000; i++) {
      const target = { x: rng.range(-8, 8), y: 4.5, z: rng.range(-8, 8) };
      const desired = chasePosition(target, rng.range(-Math.PI, Math.PI), rng.range(4, 9), rng.range(-6, 4));
      const cam = clipCamera(target, desired, cyls, 0.35);
      for (const c of cyls) expect(insideRock(cam, c)).toBe(false);
    }
  });

  it('writes into a provided object instead of allocating', () => {
    const out = { x: 0, y: 0, z: 0 };
    expect(clipCamera({ x: 0, y: 10, z: 0 }, { x: 0, y: 10, z: -5 }, [cyl], 0.35, out)).toBe(out);
    expect(out).toEqual({ x: 0, y: 10, z: -5 });
    expect(chasePosition({ x: 0, y: 0, z: 0 }, 0, 2, 1, out)).toBe(out);
    expect(out.z).toBeCloseTo(-2);
  });

  it('maps world directions to screen angles', () => {
    // camera looking along +Z: +Z is up on screen, -X is screen right
    expect(screenAngle({ x: 0, z: 1 }, 0)).toBeCloseTo(0);
    expect(screenAngle({ x: -1, z: 0 }, 0)).toBeCloseTo(Math.PI / 2);
    expect(screenAngle({ x: 1, z: 0 }, 0)).toBeCloseTo(-Math.PI / 2);
  });
});
