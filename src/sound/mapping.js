// Pure mappings from game state to sound parameters (unit tested).

import { SOUND } from '../viewConfig.js';
import { clamp, lerp } from '../core/math.js';

/**
 * Wind loudness, filter pitch and stereo pan from the wind strength (m/s^2)
 * and its screen angle (rad, clockwise from "up", as the HUD arrow).
 */
export function windSound(strength, screenAngle, out = { gain: 0, freq: 0, pan: 0 }) {
  const W = SOUND.wind;
  out.gain = clamp(W.minGain + strength * W.gainPerWind, 0, W.maxGain);
  out.freq = W.baseFreq + strength * W.freqPerWind;
  out.pan = clamp(Math.sin(screenAngle), -1, 1); // blowing to the right pans right
  return out;
}

/** Charging tone pitch: follows the power bar exactly (0..1 -> min..max frequency). */
export function chargeFrequency(power) {
  return lerp(SOUND.charge.minFreq, SOUND.charge.maxFreq, clamp(power, 0, 1));
}

/** Rope creak pitch and loudness from the swing speed (m/s). */
export function creakSound(speed, out = { gain: 0, freq: 0 }) {
  const R = SOUND.rope;
  out.gain = clamp(speed * R.creakGainPerSpeed, 0, R.creakMaxGain);
  out.freq = R.creakMinFreq + speed * R.creakFreqPerSpeed;
  return out;
}

/** Thud loudness from the landing speed (m/s). */
export function thudGain(impact) {
  return clamp(impact * SOUND.thud.gainPerImpact, 0, SOUND.thud.maxGain);
}

/** Which landing sound fits: a crumbly ledge, the slippery rim, or a normal ledge. */
export function landingKind(ledge, rimFraction, rimStart) {
  if (ledge.crumbly) return 'crumbly';
  if (rimFraction >= rimStart) return 'rim';
  return 'normal';
}
