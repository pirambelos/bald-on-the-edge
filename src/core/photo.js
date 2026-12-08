// Photo mode: a free camera around the frozen climber, and the settings of
// the shot. Pure: it never touches the session, the replay or the views, so
// leaving puts the game back exactly as it was; the shot's settings live only
// while photo mode is on (a new photo mode starts from the defaults).
//
// The camera flies freely (move in its own frame, look with yaw / pitch, tilt
// with roll) but is kept within PHOTO.maxDistance of the climber's chest (and
// PHOTO.minDistance away), and clipped so the line from him to it never goes
// through rock: it can never be inside a pillar or lose sight of him.

import { PHOTO } from '../config.js';
import { clamp } from './math.js';
import { clipCamera } from './cameraMath.js';

/**
 * Keep a wanted camera position legal: within the distance band around the
 * target, with a clear line from the target (so never inside rock).
 * @param {{x,y,z}} want    where the camera would go
 * @param {{x,y,z}} target  the climber's chest
 * @param {Array} cylinders rock volumes (WorldView.cameraCylinders)
 */
export function constrainPhotoCamera(want, target, cylinders, out = { x: 0, y: 0, z: 0 }, P = PHOTO) {
  let dx = want.x - target.x;
  let dy = want.y - target.y;
  let dz = want.z - target.z;
  let d = Math.hypot(dx, dy, dz);
  if (d < 1e-9) {
    dx = 0;
    dy = 0;
    dz = -1;
    d = 1;
  }
  const k = clamp(d, P.minDistance, P.maxDistance) / d;
  const p = { x: target.x + dx * k, y: target.y + dy * k, z: target.z + dz * k };
  return clipCamera(target, p, cylinders, P.rockMargin, out);
}

/** The camera's forward and right unit vectors for yaw / pitch (yaw 0 looks along +z). */
export function photoAxes(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    forward: { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp },
    right: { x: -Math.cos(yaw), y: 0, z: Math.sin(yaw) },
  };
}

/** The settings of a new shot: the scene's own time of day and weather, no effects. */
export function defaultShot(atmosphere, fov) {
  return {
    fov,
    roll: 0,
    dof: 0, // depth of field blur, 0..1, focused on the climber
    filter: 'none',
    frame: 'none',
    night: atmosphere.night,
    rain: atmosphere.rain,
    fog: atmosphere.fog,
    size: PHOTO.sizes[0],
  };
}

export class PhotoMode {
  constructor(P = PHOTO) {
    this.P = P;
    this.active = false;
    this.cam = null; // { pos, yaw, pitch }
    this.target = null;
    this.shot = null;
  }

  /**
   * Freeze and start: from where the game camera is, around `target` (copied),
   * with the scene's atmosphere ({ rain, fog, night }) as the starting look.
   */
  enter({ pos, yaw, pitch }, target, atmosphere, fov, cylinders = []) {
    this.active = true;
    this.target = { x: target.x, y: target.y, z: target.z };
    this.cam = { pos: constrainPhotoCamera(pos, this.target, cylinders), yaw, pitch: clamp(pitch, -this.P.maxPitch, this.P.maxPitch) };
    this.shot = defaultShot(atmosphere, clamp(fov, ...this.P.fov));
  }

  /**
   * Fly for dt seconds. m: { forward, right, up } in -1..1 (held movement),
   * { dolly, panX, panY } metres to move now (wheel, pinch, two-finger drag)
   * and { yaw, pitch } radians to turn now.
   */
  move(m, dt, cylinders) {
    if (!this.active) return;
    const P = this.P;
    const c = this.cam;
    c.yaw += m.yaw ?? 0;
    c.pitch = clamp(c.pitch + (m.pitch ?? 0), -P.maxPitch, P.maxPitch);
    const { forward, right } = photoAxes(c.yaw, c.pitch);
    const s = P.speed * dt;
    const f = (m.forward ?? 0) * s + (m.dolly ?? 0);
    const r = (m.right ?? 0) * s + (m.panX ?? 0);
    const u = (m.up ?? 0) * s + (m.panY ?? 0);
    const want = {
      x: c.pos.x + forward.x * f + right.x * r,
      y: c.pos.y + forward.y * f + u,
      z: c.pos.z + forward.z * f + right.z * r,
    };
    c.pos = constrainPhotoCamera(want, this.target, cylinders);
  }

  /** Change a setting of the shot (clamped / checked). Returns the value kept. */
  set(name, value) {
    const P = this.P;
    const s = this.shot;
    if (!s || !(name in s)) return undefined;
    if (name === 'fov') s.fov = clamp(Number(value), ...P.fov);
    else if (name === 'roll') s.roll = clamp(Number(value), -P.roll, P.roll);
    else if (name === 'dof' || name === 'night' || name === 'rain' || name === 'fog') s[name] = clamp(Number(value), 0, 1);
    else if (name === 'filter') s.filter = P.filters.includes(value) ? value : s.filter;
    else if (name === 'frame') s.frame = P.frames.includes(value) ? value : s.frame;
    else if (name === 'size') s.size = P.sizes.includes(Number(value)) ? Number(value) : s.size;
    return s[name];
  }

  /** Distance from the camera to the climber (the depth of field's focus). */
  get focus() {
    const p = this.cam.pos;
    const t = this.target;
    return Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
  }

  /** Back to the game: forget the camera and the shot (the next photo starts fresh). */
  leave() {
    this.active = false;
    this.cam = null;
    this.target = null;
    this.shot = null;
  }
}
