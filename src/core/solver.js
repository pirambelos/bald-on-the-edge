// Jump solver: finds a (power, yaw) that carries the climber from one ledge
// to the centre of another under a given wind. The world generator uses it to
// guarantee every generated jump is makeable; tests use it to auto-play runs.

import { PHYSICS, AIM, WORLD, SOLVER } from '../config.js';
import { launchSpeed, launchVelocity, simulateJump, slideStep, slideVelocityFromLanding, airTick, flightStep } from './physics.js';
import { STILL, cloneAt, applyMotion, motionAt } from './motion.js';
import { yawTo, wrapAngle } from './math.js';
import { windAt } from './biome.js';

/**
 * Analytic landing check for a given power: time of flight to reach the target
 * top (descending), and the horizontal velocity needed to cancel wind drift.
 * Returns { t, need, have } or null if the target height is unreachable.
 */
function analytic(power, from, to, wind, P, base = STILL) {
  const s = launchSpeed(power, P);
  const vy = s * Math.sin(P.launchPitch) + base.y; // a moving ledge adds its velocity to the jump
  const have = s * Math.cos(P.launchPitch);
  const dy = to.top - from.y;
  const disc = vy * vy - 2 * P.gravity * dy;
  if (disc < 0) return null;
  const t = (vy + Math.sqrt(disc)) / P.gravity;
  // horizontal velocity the climber must add himself, on top of the ledge's
  const w = P.windScale ?? 1; // (a light climber is pushed harder)
  const nx = (to.x - from.x - 0.5 * wind.x * w * t * t) / t - base.x;
  const nz = (to.z - from.z - 0.5 * wind.z * w * t * t) / t - base.z;
  return { t, need: Math.hypot(nx, nz), have, nx, nz };
}

/** Run the slide after touchdown until it stops or leaves the ledge. */
export function settleOnLedge(point, landingVel, ledge, P = PHYSICS) {
  // the slide happens relative to the ledge (a moving ledge carries the climber)
  const lv = ledge.vel ?? STILL;
  const rel = { x: landingVel.x - lv.x, y: landingVel.y - lv.y, z: landingVel.z - lv.z };
  const body = { pos: { ...point }, vel: slideVelocityFromLanding(rel, P, ledge) };
  for (let i = 0; i < SOLVER.maxSettleSteps; i++) {
    const r = slideStep(body, ledge, P.dt, P);
    if (r !== 'sliding') return { result: r, pos: body.pos };
  }
  return { result: 'stopped', pos: body.pos };
}

/**
 * Highest the top of a ledge can be (a bobbing ledge rises above its rest
 * top). Once the climber falls below it he can no longer land on that ledge,
 * since landing needs a downward crossing of the top: simulations stop there.
 */
function landingFloor(ledge) {
  const m = ledge.motion;
  const top = m && m.axis === 'bob' ? m.base.top + m.amplitude : (m ? m.base.top : ledge.top);
  return top - SOLVER.floorMargin;
}

const fallenPast = (body, floor) => body.vel.y <= 0 && body.pos.y < floor;

/**
 * Simulate a jump while moving ledges follow their paths: before flight tick k
 * (k = 1, 2, ...) every moving ledge is placed at startTime + k*dt, exactly as
 * the session does. `ledges` must be private copies (cloneAt).
 */
function simulateMovingJump(start, vel, wind, ledges, startTime, P, floor = -Infinity) {
  const body = { pos: { ...start }, vel: { ...vel } };
  const maxTicks = Math.ceil(P.maxFlightTime / P.dt);
  const w = { x: 0, z: 0 };
  for (let k = 1; k <= maxTicks && !fallenPast(body, floor); k++) {
    for (const l of ledges) applyMotion(l, startTime + k * P.dt);
    const r = flightStep(body, windAt(wind, (k - 1) * P.dt, w), ledges, P.dt, P);
    if (r.type === 'land') return { type: 'land', ledge: r.ledge, point: r.point, vel: body.vel, time: k * P.dt };
  }
  return { type: 'miss' };
}

/**
 * Find the lowest power jump from `fromPos` ({x,y,z}) that lands on ledge `to`
 * and stays there. `ledges` are the obstacles considered by the verification
 * simulation (should include the source and target ledges).
 *
 * Moving ledges: pass opts.startTime (run time of the jump, s) and
 * opts.baseVel (velocity of the ledge jumped from); the target is aimed at
 * where it will be on arrival (iterated on the flight time) and the check
 * simulates every ledge moving. Without them, ledges are treated as still.
 */
export function solveJump(fromPos, to, wind, ledges, opts = {}) {
  const P = opts.physics || PHYSICS;
  const moving = opts.startTime !== undefined && (to.motion || ledges.some((l) => l.motion) || (opts.baseVel && opts.baseVel !== STILL));
  if (moving) return solveMovingJump(fromPos, to, wind, ledges, opts, P);
  const maxPower = opts.maxPower ?? 1;
  const aimLimit = opts.aimLimit ?? AIM.maxOffset;
  const baseYaw = opts.baseYaw ?? yawTo(fromPos, to);
  const steps = SOLVER.powerSteps;

  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const p = (i / steps) * maxPower;
    const a = analytic(p, fromPos, to, wind, P);
    const f = a ? a.have - a.need : null;
    if (prev && f !== null && prev.f !== null && prev.f < 0 && f >= 0) {
      // bisection between prev.p and p
      let lo = prev.p;
      let hi = p;
      for (let k = 0; k < SOLVER.bisections; k++) {
        const mid = (lo + hi) / 2;
        const am = analytic(mid, fromPos, to, wind, P);
        if (am && am.have - am.need >= 0) hi = mid;
        else lo = mid;
      }
      const sol = analytic(hi, fromPos, to, wind, P);
      const yaw = Math.atan2(sol.nx, sol.nz);
      const offset = wrapAngle(yaw - baseYaw);
      if (Math.abs(offset) <= aimLimit) {
        const vel = launchVelocity(hi, yaw, P);
        const sim = simulateJump(fromPos, vel, wind, ledges, { P, floor: landingFloor(to) });
        if (sim.type === 'land' && sim.ledge === to) {
          const settle = opts.requireSettle === false ? null : settleOnLedge(sim.point, sim.vel, to, P);
          if (!settle || settle.result === 'stopped') {
            return { power: hi, yaw, aimOffset: offset, flightTime: sim.time, landing: sim.point };
          }
        }
      }
    }
    prev = { p, f };
  }
  return null;
}

const snapshot = (body, rope) => ({ pos: { ...body.pos }, vel: { ...body.vel }, rope });

/**
 * Fly without gripping from a state until landing, falling below killY or
 * timing out. `rope` (if any) is let go on the first tick, as the session does
 * when the grip is released. Returns the airTick result of the landing or null.
 */
function flyOut(state, wind, ledges, anchors, floor, P, fromTick = 0) {
  const body = { pos: { ...state.pos }, vel: { ...state.vel } };
  let rope = state.rope;
  const maxTicks = Math.ceil(P.maxFlightTime / P.dt);
  const w = { x: 0, z: 0 };
  for (let k = 0; k < maxTicks && !fallenPast(body, floor); k++) {
    const r = airTick(body, rope, false, windAt(wind, (fromTick + k) * P.dt, w), ledges, anchors, P);
    rope = r.rope;
    if (r.result.type === 'land') return { ledge: r.result.ledge, point: r.result.point, vel: body.vel };
  }
  return null;
}

/**
 * Prove an anchored gap can be crossed with the rope: jump towards the anchor,
 * hold the grip from the first tick (hooking as soon as it is in reach), let go
 * after `releaseAfter` ticks, and land on `to` and stay there. Uses airTick, the
 * same rule the session runs, so the result holds in the game exactly.
 * Returns { power, aimOffset, releaseAfter } (ticks counted from the jump) or null.
 */
export function solveRopeCrossing(fromPos, to, anchor, wind, ledges, opts = {}) {
  const P = opts.physics || PHYSICS;
  const anchors = [anchor];
  const baseYaw = opts.baseYaw ?? yawTo(fromPos, to);
  const toAnchor = wrapAngle(yawTo(fromPos, anchor) - baseYaw);
  const killY = Math.min(fromPos.y, to.top) - P.fallMargin;
  const stays = (land) => land && land.ledge === to && settleOnLedge(land.point, land.vel, to, P).result === 'stopped';

  for (const delta of SOLVER.ropeAimOffsets) {
    const aimOffset = toAnchor + delta;
    if (Math.abs(aimOffset) > AIM.maxOffset) continue;
    for (const power of SOLVER.ropePowers) {
      const body = { pos: { ...fromPos }, vel: launchVelocity(power, baseYaw + aimOffset, P) };
      let rope = null;
      const swing = []; // states after each tick while hooked: [tick, snapshot]
      const w = { x: 0, z: 0 };
      for (let k = 1; k <= SOLVER.maxSwingTicks && body.pos.y > killY; k++) {
        const r = airTick(body, rope, true, windAt(wind, (k - 1) * P.dt, w), ledges, anchors, P);
        rope = r.rope;
        if (r.result.type === 'land') {
          if (stays({ ledge: r.result.ledge, point: r.result.point, vel: body.vel }) && swing.length) {
            return { power, aimOffset, releaseAfter: k }; // swung straight onto the ledge
          }
          break;
        }
        if (rope && k % SOLVER.releaseStride === 0) swing.push([k, snapshot(body, rope)]);
      }
      for (const [k, state] of swing) {
        if (stays(flyOut(state, wind, ledges, anchors, landingFloor(to), P, k))) return { power, aimOffset, releaseAfter: k };
      }
    }
  }
  return null;
}

function solveMovingJump(fromPos, to, wind, ledges, opts, P) {
  const t0 = opts.startTime;
  const base = opts.baseVel ?? STILL;
  const maxPower = opts.maxPower ?? 1;
  const aimLimit = opts.aimLimit ?? AIM.maxOffset;
  const at = {};
  let flight = 0;
  for (let iter = 0; iter < 4; iter++) {
    // where the target will be after the current flight-time estimate
    const target = to.motion ? motionAt(to.motion, t0 + flight, at) : { x: to.x, z: to.z, top: to.top };
    const baseYaw = opts.baseYaw ?? yawTo(fromPos, target);
    let prev = null;
    let found = null;
    for (let i = 0; i <= SOLVER.powerSteps && !found; i++) {
      const p = (i / SOLVER.powerSteps) * maxPower;
      const a = analytic(p, fromPos, target, wind, P, base);
      const f = a ? a.have - a.need : null;
      if (prev && f !== null && prev.f !== null && prev.f < 0 && f >= 0) {
        let lo = prev.p;
        let hi = p;
        for (let k = 0; k < SOLVER.bisections; k++) {
          const mid = (lo + hi) / 2;
          const am = analytic(mid, fromPos, target, wind, P, base);
          if (am && am.have - am.need >= 0) hi = mid;
          else lo = mid;
        }
        found = { power: hi, sol: analytic(hi, fromPos, target, wind, P, base), baseYaw };
      }
      prev = { p, f };
    }
    if (!found) return null;
    const yaw = Math.atan2(found.sol.nx, found.sol.nz);
    const offset = wrapAngle(yaw - found.baseYaw);
    if (Math.abs(offset) <= aimLimit) {
      const copies = ledges.map((l) => cloneAt(l, t0));
      const toCopy = copies.find((c) => c.index === to.index) ?? cloneAt(to, t0);
      if (!copies.includes(toCopy)) copies.push(toCopy);
      const v = launchVelocity(found.power, yaw, P);
      const vel = { x: v.x + base.x, y: v.y + base.y, z: v.z + base.z };
      const sim = simulateMovingJump(fromPos, vel, wind, copies, t0, P, landingFloor(to));
      if (sim.type === 'land' && sim.ledge === toCopy && settleOnLedge(sim.point, sim.vel, toCopy, P).result === 'stopped') {
        return { power: found.power, yaw, aimOffset: offset, flightTime: sim.time, landing: sim.point };
      }
    }
    if (Math.abs(found.sol.t - flight) < 1e-3) return null; // converged without a landing
    flight = found.sol.t;
  }
  return null;
}

/**
 * Prove a gap can be crossed when one or both ledges move: some departure
 * moment across the cycle must work (from the centre of the departure ledge,
 * with its velocity added to the jump).
 */
export function solveMovingCrossing(from, to, wind, samples, maxPower = WORLD.solverMaxPower, P = PHYSICS) {
  const period = Math.max(from.motion?.period ?? 0, to.motion?.period ?? 0);
  for (let k = 0; k < samples; k++) {
    const t0 = (k / samples) * period;
    const f = cloneAt(from, t0);
    const sol = solveJump({ x: f.x, y: f.top, z: f.z }, to, wind, [from, to], {
      startTime: t0,
      baseVel: f.vel ?? STILL,
      maxPower,
      physics: P,
    });
    if (sol) return { ...sol, startTime: t0 };
  }
  return null;
}

/**
 * Feet positions after each tick of a jump until it lands (or times out),
 * for checking a path against falling rocks.
 */
export function jumpPath(fromPos, vel, wind, ledges, P = PHYSICS) {
  const body = { pos: { ...fromPos }, vel: { ...vel } };
  const path = [];
  const maxTicks = Math.ceil(P.maxFlightTime / P.dt);
  const w = { x: 0, z: 0 };
  for (let k = 0; k < maxTicks; k++) {
    const r = flightStep(body, windAt(wind, k * P.dt, w), ledges, P.dt, P);
    path.push({ x: body.pos.x, y: body.pos.y, z: body.pos.z });
    if (r.type === 'land') break;
  }
  return path;
}

/** Convenience: solve from the centre of one ledge to another under the generator's limits. */
export function solveLedgeToLedge(from, to, wind, ledges = [from, to], P = PHYSICS) {
  return solveJump({ x: from.x, y: from.top, z: from.z }, to, wind, ledges, {
    maxPower: WORLD.solverMaxPower,
    physics: P,
  });
}
