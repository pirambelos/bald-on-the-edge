// Mountain wildlife.
//
// Goats (from GOAT.from): a goat lives on a ledge and its outcrop beside it.
// Each visit it hops onto the top, wanders between waypoints with pauses,
// hops back to the outcrop and waits there (the top is free), then comes
// back: a cycle of `stay + away` seconds. Everything is a pure function of
// run time (goatAt), like the rocks, so the ghost, the daily climb,
// checkpoints, challenge codes and the fall replay see it in the same place.
// Landing within reach of it on the top bumps the climber off (Session).
// Every cycle has an away window, and goats only sit where waiting on the
// ledge before is always possible (still, firm, no rocks over the gap), so a
// goat never makes a ledge unreachable: wait for it to leave, then jump.
//
// Birds (from BIRDS.from): a flock rests on a ledge top. When the climber
// lands within BIRDS.triggerRange (that ledge or a neighbour), it takes off:
// a flight record { index, time, ... } in the session's flight list (append
// only). The flock swirls up around his head (briefly in the way of the
// view), then flies off across the course, rising. Flying through its centre in the air pushes him a little
// along its flight (once per flight). flockCenter / birdAt are pure functions
// of the flight record and the time since takeoff.

import { GOAT, BIRDS } from '../config.js';
import { lerp } from './math.js';

const TAU = Math.PI * 2;

/** Integer hash -> [0, 1). */
function rand(seed, a, b) {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The wildlife draws for one ledge (always the same number of draws, from
 * the course's own '#wildlife' stream).
 */
export function drawWildlife(rng) {
  return {
    goatRoll: rng.next(),
    stay: rng.range(...GOAT.stay),
    away: rng.range(...GOAT.away),
    phase: rng.next(),
    seed: Math.floor(rng.next() * 4294967296) >>> 0,
    side: rng.next() < 0.5 ? -1 : 1,
    flockRoll: rng.next(),
    count: Math.round(rng.range(...BIRDS.count)),
    flockAngle: rng.range(0, TAU),
    flockDist: Math.sqrt(rng.next()),
  };
}

/** A goat on `ledge` (still), with its outcrop across the course direction `dir` ({x, z} unit). */
export function makeGoat(ledge, dir, d) {
  const out = ledge.radius + GOAT.outcropGap;
  return {
    stay: d.stay,
    away: d.away,
    phase: d.phase,
    seed: d.seed,
    awayX: ledge.x + dir.z * d.side * out,
    awayZ: ledge.z - dir.x * d.side * out,
    awayY: ledge.top - GOAT.outcropDrop,
  };
}

/** A resting flock on `ledge`. */
export function makeFlock(ledge, d) {
  const r = d.flockDist * BIRDS.restSpread * ledge.radius;
  return { index: ledge.index, count: d.count, x: ledge.x + Math.sin(d.flockAngle) * r, z: ledge.z + Math.cos(d.flockAngle) * r, y: ledge.top, seed: d.seed };
}

function waypoint(goat, ledge, c, k, out) {
  const a = rand(goat.seed, c, 2 * k) * TAU;
  const r = Math.sqrt(rand(goat.seed, c, 2 * k + 1)) * GOAT.wander * ledge.radius;
  out.x = ledge.x + Math.sin(a) * r;
  out.z = ledge.z + Math.cos(a) * r;
  return out;
}

const wpA = { x: 0, z: 0 };
const wpB = { x: 0, z: 0 };

/** Where the goat walks `tau` seconds after landing on the top in cycle c (writes x, z, yaw, walking). */
function walk(goat, ledge, c, tau, out) {
  let p = waypoint(goat, ledge, c, 0, wpA);
  for (let k = 0; k < 64; k++) {
    const q = waypoint(goat, ledge, c, k + 1, k % 2 === 0 ? wpB : wpA);
    const yaw = Math.atan2(q.x - p.x, q.z - p.z);
    const pause = lerp(GOAT.pause[0], GOAT.pause[1], rand(goat.seed, c, 1000 + k));
    if (tau < pause) {
      out.x = p.x;
      out.z = p.z;
      out.yaw = yaw;
      out.walking = false;
      return out;
    }
    tau -= pause;
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const walkT = len / GOAT.speed;
    if (tau < walkT) {
      const f = tau / walkT;
      out.x = p.x + (q.x - p.x) * f;
      out.z = p.z + (q.z - p.z) * f;
      out.yaw = yaw;
      out.walking = true;
      return out;
    }
    tau -= walkT;
    p = q;
  }
  out.x = p.x;
  out.z = p.z;
  out.walking = false;
  return out;
}

const hopFrom = { x: 0, z: 0, yaw: 0, walking: false };

/**
 * The goat at run time t (writes out): { onTop (blocks landings), x, y, z,
 * yaw, state: 'away' | 'hopIn' | 'top' | 'hopOut', walking, cycle }.
 */
export function goatAt(goat, ledge, t, out = {}) {
  const period = goat.stay + goat.away;
  const s = t - goat.phase * period;
  const c = Math.floor(s / period);
  const local = s - c * period;
  out.cycle = c;
  out.walking = false;
  out.onTop = false;
  if (local >= goat.stay) {
    out.state = 'away';
    out.x = goat.awayX;
    out.y = goat.awayY;
    out.z = goat.awayZ;
    out.yaw = Math.atan2(ledge.x - goat.awayX, ledge.z - goat.awayZ); // watching the ledge
    return out;
  }
  const hop = GOAT.hop;
  if (local < hop || local > goat.stay - hop) {
    const comingIn = local < hop;
    const f = comingIn ? local / hop : (goat.stay - local) / hop; // 0 at the outcrop, 1 on the top
    const top = comingIn ? waypoint(goat, ledge, c, 0, hopFrom) : walk(goat, ledge, c, goat.stay - 2 * hop, hopFrom);
    out.state = comingIn ? 'hopIn' : 'hopOut';
    out.x = goat.awayX + (top.x - goat.awayX) * f;
    out.z = goat.awayZ + (top.z - goat.awayZ) * f;
    out.y = goat.awayY + (ledge.top - goat.awayY) * f + Math.sin(f * Math.PI) * GOAT.hopHeight;
    out.yaw = comingIn ? Math.atan2(top.x - goat.awayX, top.z - goat.awayZ) : Math.atan2(goat.awayX - top.x, goat.awayZ - top.z);
    return out;
  }
  walk(goat, ledge, c, local - hop, out);
  out.state = 'top';
  out.y = ledge.top;
  out.onTop = true;
  return out;
}

/** Would a landing at (x, z) on the goat's ledge at time t hit the goat? (radius: the climber's) */
export function landsOnGoat(goat, ledge, t, x, z, climberRadius, scratch = {}) {
  const g = goatAt(goat, ledge, t, scratch);
  return g.onTop && Math.hypot(x - g.x, z - g.z) < GOAT.bodyRadius + climberRadius ? g : null;
}

/**
 * A flock takes off at `time`, startled by a landing at (cx, cy, cz); it
 * heads along `dir` ({x, z} unit, towards the next ledge).
 */
export function makeFlight(flock, time, cx, cy, cz, dir) {
  return { index: flock.index, time, x0: flock.x, y0: flock.y, z0: flock.z, cx, cy, cz, dirX: dir.x, dirZ: dir.z, count: flock.count, seed: flock.seed, pushed: false };
}

/** The flock centre `dt` seconds after takeoff (writes out), or null when gone. */
export function flockCenter(f, dt, out = {}) {
  if (dt < 0 || dt > BIRDS.duration) return null;
  const burst = BIRDS.burst;
  const k = Math.min(1, dt / burst);
  const e = k * k * (3 - 2 * k);
  const hx = f.cx;
  const hy = f.cy + BIRDS.headHeight;
  const hz = f.cz;
  out.x = f.x0 + (hx - f.x0) * e;
  out.y = f.y0 + (hy - f.y0) * e;
  out.z = f.z0 + (hz - f.z0) * e;
  if (dt > burst) {
    const a = dt - burst;
    out.x += f.dirX * BIRDS.speed * a;
    out.z += f.dirZ * BIRDS.speed * a;
    out.y += BIRDS.rise * a;
  }
  return out;
}

/** Bird i of a flight `dt` seconds after takeoff (writes out): position and wing beat; null when gone. */
export function birdAt(f, i, dt, out = {}) {
  const c = flockCenter(f, dt, out);
  if (!c) return null;
  const a = (i / f.count) * TAU + dt * (2.2 + rand(f.seed, i, 7)) + rand(f.seed, i, 3) * 0.8;
  const r = BIRDS.swirl * (0.35 + 0.65 * Math.min(1, dt / BIRDS.burst)) * (0.6 + 0.4 * rand(f.seed, i, 5));
  out.x += Math.sin(a) * r;
  out.z += Math.cos(a) * r;
  out.y += Math.sin(dt * 3 + i) * 0.35;
  out.yaw = a + Math.PI / 2;
  out.flap = Math.sin(dt * 22 + i * 1.7);
  return out;
}

/** Bird i resting (writes out): a little ring on the top. */
export function restingBird(flock, i, out = {}) {
  const a = rand(flock.seed, i, 11) * TAU;
  const r = 0.15 + rand(flock.seed, i, 13) * 0.45;
  out.x = flock.x + Math.sin(a) * r;
  out.y = flock.y;
  out.z = flock.z + Math.cos(a) * r;
  out.yaw = rand(flock.seed, i, 17) * TAU;
  out.flap = 0;
  return out;
}
