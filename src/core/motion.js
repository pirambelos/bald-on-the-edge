// Moving ledges. A moving ledge follows a fixed sine path in time:
//   side: back and forth horizontally along `dir` (across the course)
//   bob:  up and down
// offset(t) = amplitude * sin(2*PI*t/period + phase), with t = run time in
// seconds (session tick * PHYSICS.dt), so its position at any tick is exact
// and identical in replays.
//
// A ledge's x / z / top always hold its CURRENT position (the session calls
// Course.setTime every tick), so collision code needs no special cases. The
// rest position lives in motion.base. applyMotion also records how far the
// ledge moved since the previous update (`delta`, used to carry the climber
// and a resting cap), its top before the move (`prevTop`, so landing on a
// rising top can't tunnel) and its velocity (`vel`, added to a jump).

const TWO_PI = Math.PI * 2;

export const STILL = Object.freeze({ x: 0, y: 0, z: 0 });

export function makeMotion({ axis, amplitude, period, phase, dir, base }) {
  return { axis, amplitude, period, phase, dir: { ...dir }, base: { ...base } };
}

/** Position {x, z, top} and velocity {vx, vy, vz} of a motion at time t (writes into out). */
export function motionAt(m, t, out = {}) {
  const w = TWO_PI / m.period;
  const off = m.amplitude * Math.sin(w * t + m.phase);
  const v = m.amplitude * w * Math.cos(w * t + m.phase);
  if (m.axis === 'bob') {
    out.x = m.base.x;
    out.z = m.base.z;
    out.top = m.base.top + off;
    out.vx = 0;
    out.vy = v;
    out.vz = 0;
  } else {
    out.x = m.base.x + m.dir.x * off;
    out.z = m.base.z + m.dir.z * off;
    out.top = m.base.top;
    out.vx = m.dir.x * v;
    out.vy = 0;
    out.vz = m.dir.z * v;
  }
  return out;
}

const scratch = {};

/** Move a ledge to its position at time t (no-op for still ledges). */
export function applyMotion(ledge, t) {
  if (!ledge.motion) return ledge;
  const s = motionAt(ledge.motion, t, scratch);
  ledge.delta.x = s.x - ledge.x;
  ledge.delta.y = s.top - ledge.top;
  ledge.delta.z = s.z - ledge.z;
  ledge.prevTop = ledge.top;
  ledge.x = s.x;
  ledge.z = s.z;
  ledge.top = s.top;
  ledge.vel.x = s.vx;
  ledge.vel.y = s.vy;
  ledge.vel.z = s.vz;
  return ledge;
}

/** A private copy of a moving ledge placed at time t (for the solver; still ledges are returned as is). */
export function cloneAt(ledge, t) {
  if (!ledge.motion) return ledge;
  const c = { ...ledge, vel: { x: 0, y: 0, z: 0 }, delta: { x: 0, y: 0, z: 0 } };
  applyMotion(c, t);
  c.prevTop = c.top;
  c.delta.x = c.delta.y = c.delta.z = 0;
  return c;
}
