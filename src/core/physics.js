// Hand-written jump physics. Pure functions over plain objects:
//   body  = { pos: {x,y,z}, vel: {x,y,z} }
//   ledge = { x, z, top, radius, bottom, collapsed }
//   wind  = { x, z }  horizontal acceleration (m/s^2)
//
// Integration uses the exact constant-acceleration update
// (p += v*dt + a*dt^2/2), so the stepped simulation matches the analytic
// ballistic arc used by the solver, independent of frame rate.

import { PHYSICS, CHARGE, ROPE, WEATHER, BIOMES } from '../config.js';
import { windAt } from './biome.js';
import { clamp } from './math.js';

/** Ping-pong charge curve: 0 -> 1 over half a period, then back to 0. */
export function chargePower(t, period = CHARGE.period) {
  const phase = (((t % period) + period) % period) / period;
  return phase < 0.5 ? phase * 2 : 2 - phase * 2;
}

export function launchSpeed(power, P = PHYSICS) {
  return P.minSpeed + (P.maxSpeed - P.minSpeed) * clamp(power, 0, 1);
}

/** Launch velocity for a power in [0,1] and a horizontal yaw. */
export function launchVelocity(power, yaw, P = PHYSICS) {
  const s = launchSpeed(power, P);
  const h = s * Math.cos(P.launchPitch);
  return { x: Math.sin(yaw) * h, y: s * Math.sin(P.launchPitch), z: Math.cos(yaw) * h };
}

/** Advance a body by dt under gravity plus horizontal wind acceleration (mutates). */
export function stepBody(body, wind, dt, P = PHYSICS) {
  const w = P.windScale ?? 1; // a light climber is pushed harder (core/climber.js)
  const ax = wind.x * w;
  const ay = -P.gravity;
  const az = wind.z * w;
  const hdt2 = 0.5 * dt * dt;
  body.pos.x += body.vel.x * dt + ax * hdt2;
  body.pos.y += body.vel.y * dt + ay * hdt2;
  body.pos.z += body.vel.z * dt + az * hdt2;
  body.vel.x += ax * dt;
  body.vel.y += ay * dt;
  body.vel.z += az * dt;
  return body;
}

const isSolid = (l) => !l.collapsed;

/**
 * Landing check on the top face: the feet crossed a ledge's top plane moving
 * downward between prev and cur, and the crossing point is inside the top disc.
 * Returns { ledge, point } for the highest such ledge, or null.
 */
export function findLanding(prev, cur, ledges) {
  let best = null;
  for (const l of ledges) {
    if (!isSolid(l)) continue;
    // a moving top may have risen this tick: compare the start of the step with where the top was
    const topBefore = l.prevTop ?? l.top;
    if (!(prev.y >= topBefore && cur.y < l.top)) continue;
    const a = prev.y - topBefore;
    const b = cur.y - l.top;
    const f = a - b > 0 ? a / (a - b) : 0;
    const x = prev.x + (cur.x - prev.x) * f;
    const z = prev.z + (cur.z - prev.z) * f;
    if (Math.hypot(x - l.x, z - l.z) <= l.radius) {
      if (!best || l.top > best.ledge.top) best = { ledge: l, point: { x, y: l.top, z } };
    }
  }
  return best;
}

/** Side collision: feet are inside a pillar's footprint while below its top. */
export function findSideHit(pos, ledges, epsilon = PHYSICS.sideHitEpsilon) {
  for (const l of ledges) {
    if (!isSolid(l)) continue;
    if (pos.y < l.top - epsilon && pos.y > l.bottom && Math.hypot(pos.x - l.x, pos.z - l.z) < l.radius) {
      return l;
    }
  }
  return null;
}

/**
 * Bounce off a pillar side: push the body back out to the rim and kill the
 * inward horizontal velocity (reflect with a small restitution).
 */
export function resolveSideHit(body, ledge, restitution = PHYSICS.sideRestitution, pushOut = PHYSICS.sidePushOut) {
  let nx = body.pos.x - ledge.x;
  let nz = body.pos.z - ledge.z;
  const d = Math.hypot(nx, nz) || 1;
  nx /= d;
  nz /= d;
  body.pos.x = ledge.x + nx * (ledge.radius + pushOut);
  body.pos.z = ledge.z + nz * (ledge.radius + pushOut);
  const vn = body.vel.x * nx + body.vel.z * nz;
  if (vn < 0) {
    body.vel.x -= (1 + restitution) * vn * nx;
    body.vel.z -= (1 + restitution) * vn * nz;
  }
  return body;
}

const isWet = (ledge) => ledge.weather === 'rain';

/** Where the slippery rim starts on a ledge, as a fraction of its radius (rain widens it). */
export function rimStartFor(ledge, P = PHYSICS) {
  return isWet(ledge) ? WEATHER.rain.rimStart : P.rimStart;
}

/** Friction coefficient at a point on a ledge top: the rim is slippery, and rain makes everything slicker. */
export function frictionAt(ledge, pos, P = PHYSICS) {
  const frac = Math.hypot(pos.x - ledge.x, pos.z - ledge.z) / ledge.radius;
  const wet = isWet(ledge);
  const slip = P.slipScale ?? 1; // a light climber slides more on rims and ice
  const ice = ledge.icy ? BIOMES.icy.friction * slip : 1; // an icy top is much slipperier everywhere
  if (frac >= rimStartFor(ledge, P)) return (wet ? WEATHER.rain.muRim : P.muRim) * (ledge.icy ? ice : slip);
  return (wet ? WEATHER.rain.muGrip : P.muGrip) * ice;
}

/**
 * Velocity a slide starts with after touchdown. On an icy ledge more of the
 * landing speed is kept, and there is always a slight slide along it.
 */
export function slideVelocityFromLanding(vel, P = PHYSICS, ledge = null) {
  if (!ledge?.icy) return { x: vel.x * P.landingKeep, y: 0, z: vel.z * P.landingKeep };
  const I = BIOMES.icy;
  const h = Math.hypot(vel.x, vel.z);
  if (h < 1e-9) return { x: 0, y: 0, z: 0 };
  const speed = Math.max(h * I.landingKeep, I.minSlide);
  return { x: (vel.x / h) * speed, y: 0, z: (vel.z / h) * speed };
}

/**
 * One step of sliding across a ledge top with Coulomb friction (mutates body).
 * Returns 'stopped', 'sliding' or 'off' (slid past the edge).
 */
export function slideStep(body, ledge, dt, P = PHYSICS, mu = null) {
  const speed = Math.hypot(body.vel.x, body.vel.z);
  const dec = (mu ?? frictionAt(ledge, body.pos, P)) * P.gravity * dt; // mu: override (staggering)
  if (speed <= dec) {
    body.vel.x = 0;
    body.vel.z = 0;
    return 'stopped';
  }
  const k = (speed - dec) / speed;
  body.vel.x *= k;
  body.vel.z *= k;
  body.pos.x += body.vel.x * dt;
  body.pos.z += body.vel.z * dt;
  body.pos.y = ledge.top;
  if (Math.hypot(body.pos.x - ledge.x, body.pos.z - ledge.z) > ledge.radius) return 'off';
  return 'sliding';
}

/** Nearest anchor within `reach` of the feet, or null. */
export function findAnchor(pos, anchors, reach = ROPE.reach) {
  let best = null;
  let bestD = reach;
  for (const a of anchors) {
    const d = Math.hypot(pos.x - a.x, pos.y - a.y, pos.z - a.z);
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

/**
 * Rigid rope (pendulum): put the body back at the rope's length from the
 * anchor and remove the velocity along the rope, so only the swing remains.
 */
export function constrainRope(body, rope) {
  const a = rope.anchor;
  const dx = body.pos.x - a.x;
  const dy = body.pos.y - a.y;
  const dz = body.pos.z - a.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const nz = dz / len;
  body.pos.x = a.x + nx * rope.length;
  body.pos.y = a.y + ny * rope.length;
  body.pos.z = a.z + nz * rope.length;
  const vr = body.vel.x * nx + body.vel.y * ny + body.vel.z * nz;
  body.vel.x -= vr * nx;
  body.vel.y -= vr * ny;
  body.vel.z -= vr * nz;
  return body;
}

/**
 * One fixed step of flight: integrate (gravity + wind), keep a hooked rope at
 * its length, then resolve landing / side hit.
 * Returns { type: 'air' | 'land' | 'bonk', ledge?, point? }.
 */
// Scratch and constant results so the per-tick flight loop allocates nothing
// (flightStep / airTick are not re-entrant; callers read results right away).
const prevScratch = { x: 0, y: 0, z: 0 };
const IN_AIR = Object.freeze({ type: 'air' });
const tickResult = { rope: null, hooked: false, released: false, result: IN_AIR };

export function flightStep(body, wind, ledges, dt = PHYSICS.dt, P = PHYSICS, rope = null) {
  const prev = prevScratch;
  prev.x = body.pos.x;
  prev.y = body.pos.y;
  prev.z = body.pos.z;
  stepBody(body, wind, dt, rope && P.swingP ? P.swingP : P); // (on the rope a light climber swings faster)
  if (rope) constrainRope(body, rope);
  const landing = findLanding(prev, body.pos, ledges); // only matches downward crossings
  if (landing) {
    body.pos.x = landing.point.x;
    body.pos.y = landing.point.y;
    body.pos.z = landing.point.z;
    return { type: 'land', ledge: landing.ledge, point: landing.point };
  }
  const hit = findSideHit(body.pos, ledges, P.sideHitEpsilon);
  if (hit) {
    resolveSideHit(body, hit, P.sideRestitution, P.sidePushOut);
    return { type: 'bonk', ledge: hit };
  }
  return IN_AIR;
}

/**
 * One airborne tick with the rope rules, shared by the session, the solver
 * and so the ghost: holding the grip with no rope hooks the nearest anchor in
 * reach (rope length = current distance, at least ROPE.minLength); letting go
 * of the grip unhooks, keeping the current velocity. Then one flight step.
 * Returns { rope, hooked, released, result }.
 */
export function airTick(body, rope, grip, wind, ledges, anchors, P = PHYSICS) {
  let hooked = false;
  let released = false;
  if (rope && !grip) {
    rope = null;
    released = true;
  } else if (!rope && grip && anchors.length) {
    const a = findAnchor(body.pos, anchors, ROPE.reach);
    if (a) {
      const length = Math.max(ROPE.minLength, Math.hypot(body.pos.x - a.x, body.pos.y - a.y, body.pos.z - a.z));
      rope = { anchor: a, length };
      hooked = true;
    }
  }
  const result = flightStep(body, wind, ledges, P.dt, P, rope);
  if (result.type === 'land') rope = null;
  // reused object: read it before the next call
  tickResult.rope = rope;
  tickResult.hooked = hooked;
  tickResult.released = released;
  tickResult.result = result;
  return tickResult;
}

/**
 * Full deterministic jump simulation (used by the solver and tests). The game
 * runs the very same flightStep per fixed step, so results match exactly.
 */
export function simulateJump(start, vel, wind, ledges, { killY = -Infinity, floor = -Infinity, P = PHYSICS } = {}) {
  const body = { pos: { ...start }, vel: { ...vel } };
  let bonked = false;
  let t = 0;
  // floor: once falling below it the jump can't land where the caller cares any more
  const w = { x: 0, z: 0 };
  while (t < P.maxFlightTime && body.pos.y > killY && !(body.vel.y <= 0 && body.pos.y < floor)) {
    const r = flightStep(body, windAt(wind, t, w), ledges, P.dt, P); // (summit gusts follow the time since the jump)
    t += P.dt;
    if (r.type === 'land') return { type: 'land', ledge: r.ledge, point: r.point, vel: body.vel, time: t, bonked };
    if (r.type === 'bonk') bonked = true;
  }
  return { type: 'miss', pos: body.pos, time: t, bonked };
}
