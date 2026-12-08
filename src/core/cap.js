// The climber's woolly cap. Pure functions over a cap record, run by the
// session once per fixed tick, so the cap behaves identically in replays.
//
//   cap = { state: 'on' | 'flying' | 'resting' | 'lost',
//           pos, vel, rot: {x, z} (tumble angles), ledge (resting on), index (nearest ledge hint), time }
//
// Knocked off (by a strong gust at the top of a jump, or a hard landing) it
// becomes a light projectile: reduced gravity, extra wind push, horizontal
// drag, tumbling. It can land on any ledge top (and then rests there), bounce
// off pillar sides, or be lost below the course. A resting cap whose ledge
// collapses falls again.

import { CAP, PHYSICS } from '../config.js';

const CAP_WINDOW = CAP.ledgeWindow; // ledges either side of the cap checked for landing / hits
import { findLanding, findSideHit, resolveSideHit } from './physics.js';

export function createCap() {
  return {
    state: 'on',
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    rot: { x: 0, z: 0 },
    ledge: null,
    index: 0,
    time: 0,
  };
}

export function resetCap(cap) {
  cap.state = 'on';
  cap.ledge = null;
  cap.rot.x = 0;
  cap.rot.z = 0;
  cap.time = 0;
  return cap;
}

/** Knock the cap off the head at `feet` (climber velocity `vel`, current `wind`, ledge index hint). */
export function knockCap(cap, feet, vel, wind, index) {
  const w = Math.hypot(wind.x, wind.z);
  const wx = w > 1e-9 ? wind.x / w : 0;
  const wz = w > 1e-9 ? wind.z / w : 0;
  cap.state = 'flying';
  cap.pos.x = feet.x;
  cap.pos.y = feet.y + CAP.headHeight;
  cap.pos.z = feet.z;
  cap.vel.x = vel.x * CAP.inheritVelocity + wx * CAP.kickWind;
  cap.vel.y = Math.max(0, vel.y) * CAP.inheritVelocity + CAP.kickUp;
  cap.vel.z = vel.z * CAP.inheritVelocity + wz * CAP.kickWind;
  cap.rot.x = 0;
  cap.rot.z = 0;
  cap.ledge = null;
  cap.index = index;
  cap.time = 0;
  return cap;
}

const nearScratch = []; // reused each tick: the flying cap's hot loop allocates nothing

function nearbyLedges(course, index) {
  nearScratch.length = 0;
  for (let i = Math.max(0, index - CAP_WINDOW); i <= index + CAP_WINDOW; i++) nearScratch.push(course.ledge(i));
  return nearScratch;
}

/** Keep the nearest-ledge hint in step with the cap (the course always advances in +Z). */
function trackIndex(cap, course) {
  while (course.ledge(cap.index + 1).z <= cap.pos.z) cap.index++;
  while (cap.index > 0 && course.ledge(cap.index).z > cap.pos.z) cap.index--;
}

/**
 * Advance the cap one tick. Returns an event type when something happens
 * ('capLanded', 'capLost', 'capFalling') or null.
 */
export function capStep(cap, course, wind, dt = PHYSICS.dt, P = PHYSICS) {
  if (cap.state === 'resting') {
    if (cap.ledge.motion) {
      // a moving ledge carries the cap lying on it
      cap.pos.x += cap.ledge.delta.x;
      cap.pos.y = cap.ledge.top;
      cap.pos.z += cap.ledge.delta.z;
    }
    if (!cap.ledge.collapsed) return null;
    cap.state = 'flying'; // its ledge crumbled away under it
    cap.ledge = null;
    cap.vel.x = cap.vel.y = cap.vel.z = 0;
    cap.time = 0;
    return 'capFalling';
  }
  if (cap.state !== 'flying') return null;

  const prev = { x: cap.pos.x, y: cap.pos.y, z: cap.pos.z };
  const drag = Math.max(0, 1 - CAP.drag * dt);
  cap.vel.x = (cap.vel.x + wind.x * CAP.windFactor * dt) * drag;
  cap.vel.z = (cap.vel.z + wind.z * CAP.windFactor * dt) * drag;
  cap.vel.y -= P.gravity * CAP.gravityFactor * dt;
  cap.pos.x += cap.vel.x * dt;
  cap.pos.y += cap.vel.y * dt;
  cap.pos.z += cap.vel.z * dt;
  cap.rot.x += CAP.spinX * dt;
  cap.rot.z += CAP.spinZ * dt;
  cap.time += dt;

  trackIndex(cap, course);
  const ledges = nearbyLedges(course, cap.index);
  const landing = findLanding(prev, cap.pos, ledges);
  if (landing) {
    cap.state = 'resting';
    cap.ledge = landing.ledge;
    cap.pos.x = landing.point.x;
    cap.pos.y = landing.point.y;
    cap.pos.z = landing.point.z;
    cap.vel.x = cap.vel.y = cap.vel.z = 0;
    cap.rot.x = 0;
    cap.rot.z = 0;
    return 'capLanded';
  }
  const hit = findSideHit(cap.pos, ledges, P.sideHitEpsilon);
  if (hit) resolveSideHit(cap, hit, P.sideRestitution, P.sidePushOut);

  if (cap.pos.y < course.ledge(cap.index).top - CAP.lostDepth || cap.time > CAP.maxFlightTime) {
    cap.state = 'lost';
    return 'capLost';
  }
  return null;
}
