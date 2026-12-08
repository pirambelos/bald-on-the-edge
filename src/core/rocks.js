// Falling rocks. A rock line belongs to a gap (stored on the departure ledge
// as ledge.rocks): every `period` seconds, starting at `phase`, a rock of
// `radius` breaks off at height y0 above (x, z) and falls straight down with
// ROCKS.gravity until it reaches `endY` (a ledge top under the line, or the
// floor). `refY` is the height where its shadow is drawn (the climber's level).
// `overIndex` is the ledge under the line (or null): if that ledge has
// collapsed before a rock gets down to it, the rock falls on past where its
// top was, and no shadow is drawn there any more (callers pass that ledge). Everything is a pure function of run time, so the ghost, the daily
// climb, checkpoints and the fall replay see rocks exactly where they were.

import { ROCKS, WORLD } from '../config.js';

/** Where a rock that broke off at `breakoff` stops: the ledge top, or the floor if that ledge collapsed first. */
function endFor(line, breakoff, under) {
  if (!under || under.collapseTime === null) return line.endY;
  return under.collapseTime <= breakoff + fallTime(line, line.endY) ? WORLD.floorY : line.endY;
}

/**
 * State of a rock line at run time t (writes into out): { active, cycle, x, y, z, vy }.
 * @param {object|null} under  the ledge under the line (course.ledges[line.overIndex]), if any
 */
export function rockAt(line, t, out = {}, under = null) {
  const since = t - line.phase;
  const cycle = Math.floor(since / line.period);
  const local = since - cycle * line.period; // seconds since this cycle's rock broke off
  const y = line.y0 - 0.5 * ROCKS.gravity * local * local;
  const endY = endFor(line, line.phase + cycle * line.period, under);
  out.cycle = cycle;
  out.x = line.x;
  out.z = line.z;
  out.y = y;
  out.vy = -ROCKS.gravity * local;
  out.active = since >= 0 && y > endY - line.radius;
  return out;
}

/**
 * Warning for the next rock on a line at time t: 0 when none is coming,
 * rising from 0 to 1 from warnLead before it breaks off until it passes the
 * climber's level (refY): the shadow grows over that time.
 */
export function rockWarning(line, t, under = null) {
  if (under && under.collapseTime !== null && t >= under.collapseTime) return 0; // nothing left to throw a shadow on
  const fall = fallTime(line, line.refY);
  // the cycle whose warning window [start - warnLead, start + fall] contains t
  const since = t - line.phase + ROCKS.warnLead;
  if (since < 0) return 0;
  const cycle = Math.floor(since / line.period);
  const local = since - cycle * line.period; // since the warning of that cycle started
  const span = ROCKS.warnLead + fall;
  return local <= span ? local / span : 0;
}

/** Seconds a rock takes from breaking off to reach height y. */
export function fallTime(line, y) {
  return Math.sqrt((2 * Math.max(0, line.y0 - y)) / ROCKS.gravity);
}

/** Does a rock at (x, y, z) touch the climber standing / flying with his feet at `feet`? */
export function rockHits(rock, radius, feet) {
  const dx = feet.x - rock.x;
  const dz = feet.z - rock.z;
  // closest point of the body segment (feet .. feet + height) to the rock centre
  const y = Math.max(feet.y, Math.min(feet.y + ROCKS.bodyHeight, rock.y));
  const dy = y - rock.y;
  const reach = radius + ROCKS.bodyRadius;
  return dx * dx + dy * dy + dz * dz < reach * reach;
}

/** Horizontal unit direction from the rock to the climber (a fallback when straight above/below). */
export function pushDirection(rock, feet, fallback, out = {}) {
  let dx = feet.x - rock.x;
  let dz = feet.z - rock.z;
  let len = Math.hypot(dx, dz);
  if (len < 1e-6) {
    dx = fallback.x;
    dz = fallback.z;
    len = Math.hypot(dx, dz) || 1;
    if (len === 1 && !dx && !dz) dx = 1;
  }
  out.x = dx / len;
  out.z = dz / len;
  return out;
}

/** True if no rock on `line` touches the body along `path` (feet per tick) when leaving at t0. */
export function pathClearOfRocks(path, line, t0, dt) {
  const r = {};
  for (let k = 0; k < path.length; k++) {
    rockAt(line, t0 + (k + 1) * dt, r);
    if (r.active && rockHits(r, line.radius, path[k])) return false;
  }
  return true;
}
