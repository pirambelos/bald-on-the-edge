// Biomes: the climb passes from the crags into a snowy zone (BIOMES.zones)
// and then a windswept summit. Pure functions of the ledge index (and, for
// the summit's gusts, of the time since the jump), so the ghost, the daily
// climb, checkpoints, challenge codes and the fall replay all see the same.
//
//   zoneAt(index)            the zone id of a ledge
//   biomeWeights(x)          how much of each zone's look at (fractional) ledge x, blended over BIOMES.blend ledges
//   windAt(wind, t)          the wind t seconds into a jump: summit winds carry a gust ({ amp, period, phase })
//   chargePeriodAt(index)    the power bar's cycle on a ledge (shorter in the thin summit air)

import { BIOMES, CHARGE } from '../config.js';

const ZONES = BIOMES.zones;

export function zoneIndexAt(index) {
  let z = 0;
  for (let i = 0; i < ZONES.length; i++) if (index >= ZONES[i].from) z = i;
  return z;
}

export function zoneAt(index) {
  return ZONES[zoneIndexAt(index)].id;
}

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Weights of each zone's look at ledge position x (sum 1), blending across each border. */
export function biomeWeights(x, out = {}) {
  for (const z of ZONES) out[z.id] = 0;
  let w = 1; // share still available for the zones from here on
  out[ZONES[0].id] = 1;
  for (let i = 1; i < ZONES.length; i++) {
    const k = smooth((x - (ZONES[i].from - BIOMES.blend / 2)) / BIOMES.blend);
    out[ZONES[i - 1].id] = w * (1 - k);
    out[ZONES[i].id] = w * k;
    w *= k;
    if (k === 0) break;
  }
  // (the last non-zero pair holds the whole weight)
  let sum = 0;
  for (const z of ZONES) sum += out[z.id];
  for (const z of ZONES) out[z.id] /= sum;
  return out;
}

/** The wind t seconds after the jump (writes out; the same object back when there is no gust). */
export function windAt(wind, t, out = { x: 0, z: 0 }) {
  const g = wind.gust;
  if (!g) return wind;
  const f = 1 + g.amp * Math.sin((2 * Math.PI * t) / g.period + g.phase);
  out.x = wind.x * f;
  out.z = wind.z * f;
  return out;
}

export function chargePeriodAt(index, period = CHARGE.period) {
  return zoneAt(index) === 'summit' ? period * BIOMES.summit.chargeFactor : period;
}

/** The biome draws for one ledge (always the same number, from the '#biome' stream). */
export function drawBiome(rng) {
  return {
    icyRoll: rng.next(),
    gustAmp: rng.range(...BIOMES.summit.gustAmp),
    gustPeriod: rng.range(...BIOMES.summit.gustPeriod),
    gustPhase: rng.range(0, Math.PI * 2),
  };
}

/** A summit wind: stronger, with its gust. */
export function summitWind(wind, d) {
  const f = BIOMES.summit.windFactor;
  return { x: wind.x * f, z: wind.z * f, gust: { amp: d.gustAmp, period: d.gustPeriod, phase: d.gustPhase } };
}
