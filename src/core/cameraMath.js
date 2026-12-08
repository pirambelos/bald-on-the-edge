// Camera collision against rock, done analytically: every pillar is treated
// as a vertical cylinder (slightly fatter than its mesh) from `bottom` to
// `top`. The camera is kept on the free part of the segment from the look
// target (the climber) to the desired camera position.

/**
 * First intersection parameter t in [0,1] of segment a->b with a finite
 * vertical cylinder, or null. Handles the side wall and the top cap.
 */
export function segmentCylinderHit(a, b, cyl) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const ox = a.x - cyl.x;
  const oz = a.z - cyl.z;
  const r2 = cyl.radius * cyl.radius;
  let best = null;

  const insideAt = (t) => {
    const x = ox + dx * t;
    const z = oz + dz * t;
    return x * x + z * z <= r2 + 1e-9;
  };
  const yAt = (t) => a.y + dy * t;

  // start already inside the solid
  if (insideAt(0) && a.y <= cyl.top && a.y >= cyl.bottom) return 0;

  // side wall
  const A = dx * dx + dz * dz;
  if (A > 1e-12) {
    const B = 2 * (ox * dx + oz * dz);
    const C = ox * ox + oz * oz - r2;
    const disc = B * B - 4 * A * C;
    if (disc >= 0) {
      const t = (-B - Math.sqrt(disc)) / (2 * A); // entry
      if (t >= 0 && t <= 1) {
        const y = yAt(t);
        if (y <= cyl.top && y >= cyl.bottom) best = t;
      }
    }
  }

  // top cap (entering from above)
  if (Math.abs(dy) > 1e-12 && a.y > cyl.top) {
    const t = (cyl.top - a.y) / dy;
    if (t >= 0 && t <= 1 && insideAt(t) && (best === null || t < best)) best = t;
  }
  return best;
}

/**
 * Clip the camera position so the segment target->desired never passes
 * through a cylinder, staying `margin` metres in front of the first hit.
 * Writes into `out` (a new object if omitted) and returns it.
 */
export function clipCamera(target, desired, cylinders, margin, out = { x: 0, y: 0, z: 0 }) {
  let tMin = 1;
  for (const c of cylinders) {
    const t = segmentCylinderHit(target, desired, c);
    if (t !== null && t < tMin) tMin = t;
  }
  let t = 1;
  if (tMin < 1) {
    const len = Math.hypot(desired.x - target.x, desired.y - target.y, desired.z - target.z) || 1;
    t = Math.max(0, tMin - margin / len);
  }
  out.x = target.x + (desired.x - target.x) * t;
  out.y = target.y + (desired.y - target.y) * t;
  out.z = target.z + (desired.z - target.z) * t;
  return out;
}

/** Desired chase position: behind and above the target along `yaw` (writes into `out`). */
export function chasePosition(target, yaw, distance, height, out = { x: 0, y: 0, z: 0 }) {
  out.x = target.x - Math.sin(yaw) * distance;
  out.y = target.y + height;
  out.z = target.z - Math.cos(yaw) * distance;
  return out;
}

export function insideCylinder(p, c, margin = 0) {
  return p.y < c.top + margin && p.y > c.bottom - margin && Math.hypot(p.x - c.x, p.z - c.z) < c.radius;
}

/**
 * Move a point straight up until it is `margin` above every cylinder it was
 * inside (cylinders are vertical, so going up always gets out). Mutates p.
 */
export function liftOutOfRock(p, cylinders, margin) {
  for (let pass = 0; pass <= cylinders.length; pass++) {
    let moved = false;
    for (const c of cylinders) {
      if (insideCylinder(p, c, margin)) {
        p.y = c.top + margin;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return p;
}

/**
 * Where the camera parks while the climber falls: above the ledge top he left
 * (`anchorY + height`), offset away from that ledge's centre (`from`) and
 * back along the view yaw, and never less than `minAbove` over the climber.
 */
export function fallCameraGoal(focus, from, viewYaw, anchorY, cfg, out = { x: 0, y: 0, z: 0 }) {
  let ox = from ? focus.x - from.x : 0;
  let oz = from ? focus.z - from.z : 0;
  let len = Math.hypot(ox, oz);
  if (len < 1e-3) {
    ox = -Math.sin(viewYaw);
    oz = -Math.cos(viewYaw);
    len = 1;
  }
  out.x = focus.x + (ox / len) * cfg.side - Math.sin(viewYaw) * cfg.back;
  out.z = focus.z + (oz / len) * cfg.side - Math.cos(viewYaw) * cfg.back;
  out.y = Math.max(anchorY + cfg.height, focus.y + cfg.minAbove);
  return out;
}

/**
 * Screen-space angle (radians, clockwise from "up") of a horizontal world
 * vector as seen from a camera looking along `cameraYaw`.
 */
export function screenAngle(vec, cameraYaw) {
  const fx = Math.sin(cameraYaw);
  const fz = Math.cos(cameraYaw);
  // camera right vector for a camera looking along (fx, 0, fz)
  const rx = -fz;
  const rz = fx;
  const forward = vec.x * fx + vec.z * fz;
  const right = vec.x * rx + vec.z * rz;
  return Math.atan2(right, forward);
}
