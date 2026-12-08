// Nightfall and the headlamp beam, as pure functions so every replay of a
// run (ghost, daily, checkpoints, fall replay) shows the same time of day
// and the same beam.

import { NIGHT } from '../config.js';
import { clamp, lerp } from './math.js';

/** How far night has fallen (0 day .. 1 night) for a climber at ledge `index`. */
export function nightAt(index) {
  return clamp((index - NIGHT.startLedge) / (NIGHT.endLedge - NIGHT.startLedge), 0, 1);
}

/** Battery after one tick of `dt` in a state: drains while charging, refills while standing still. */
export function batteryStep(battery, state, dt) {
  if (state === 'charging') return Math.max(0, battery - NIGHT.batteryDrain * dt);
  if (state === 'ready') return Math.min(1, battery + NIGHT.batteryRefill * dt);
  return battery;
}

/** Deterministic 0..1 hash of an integer (the flicker pattern). */
function hash01(n) {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The beam for a battery level at a tick: { intensity 0..1, angle (rad) }.
 * Above NIGHT.lowBattery it is steady and full; below, it dims, narrows and
 * flickers more and more often (a pattern fixed per block of ticks).
 */
export function beamAt(battery, tick, out = {}) {
  const low = clamp(1 - battery / NIGHT.lowBattery, 0, 1); // 0 fine .. 1 empty
  const dark = low > 0 && hash01(Math.floor(tick / NIGHT.flickerTicks)) < low * NIGHT.flickerChance;
  out.intensity = (1 - low * NIGHT.lowDim) * (dark ? NIGHT.flickerDim : 1);
  out.angle = lerp(NIGHT.beamAngle, NIGHT.lowBeamAngle, low);
  out.low = low;
  return out;
}
