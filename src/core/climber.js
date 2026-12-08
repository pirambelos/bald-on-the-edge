// The climbers: the sturdy climber (the original physics) and a light, wiry
// one who jumps a little farther and swings faster on the rope but slides
// more on slippery rims and ice and is pushed harder by wind, rocks, birds and
// the goat (config.js CLIMBERS). Each climber's physics is PHYSICS with those
// factors, so everything that takes a physics object (session, solver,
// generator proofs, ghost) simply plays with the right one.

import { CLIMBERS, PHYSICS } from '../config.js';

export const CLIMBER_IDS = CLIMBERS.ids;
export const DEFAULT_CLIMBER = CLIMBER_IDS[0];

export const isClimber = (id) => CLIMBER_IDS.includes(id);

const cache = new Map();

/** The physics of climber `id` (memoized per base physics object). */
export function climberPhysics(id = DEFAULT_CLIMBER, base = PHYSICS) {
  const cid = isClimber(id) ? id : DEFAULT_CLIMBER;
  let byBase = cache.get(base);
  if (!byBase) cache.set(base, (byBase = new Map()));
  if (!byBase.has(cid)) {
    const f = CLIMBERS[cid];
    const P = {
      ...base,
      climber: cid,
      minSpeed: base.minSpeed * f.speed,
      maxSpeed: base.maxSpeed * f.speed,
      slipScale: f.slip,
      windScale: f.wind,
      knockScale: f.knock,
    };
    P.swingP = f.swing === 1 ? null : { ...P, gravity: base.gravity * f.swing, swingP: null }; // gravity on the rope
    byBase.set(cid, Object.freeze(P));
  }
  return byBase.get(cid);
}
