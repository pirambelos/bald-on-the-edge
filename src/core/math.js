// Tiny math helpers shared by core modules (no three.js dependency so the
// core stays testable in plain Node).

export const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/** Yaw convention: yaw 0 faces +Z, yaw PI/2 faces +X (matches three's rotation.y). */
export const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
export const dirFromYaw = (yaw) => ({ x: Math.sin(yaw), z: Math.cos(yaw) });

export function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
