// What a landing sounds and reads like. Pure: everything comes from the
// event, because several fixed ticks run per frame and by the time the event
// is handled the climber may already have slipped off the ledge.

import { rimStartFor } from '../core/physics.js';
import { landingKind } from '../sound/mapping.js';
import { HUD } from '../viewConfig.js';
import { TEXT } from '../strings.js';

/**
 * @param {object} e  a session 'land' event ({ ledge, x, z, impact, scored, score })
 * @returns {{ sound: 'normal'|'rim'|'crumbly', toast: { text, kind } | null }}
 */
export function landingFeedback(e) {
  const l = e.ledge;
  const rimFraction = Math.hypot(e.x - e.ledgeX, e.z - e.ledgeZ) / l.radius;
  const rimStart = rimStartFor(l);
  const sound = landingKind(l, rimFraction, rimStart);
  let toast = null;
  if (l.icy) toast = { text: TEXT.toasts.icy, kind: 'warn' };
  else if (rimFraction >= rimStart) toast = { text: TEXT.toasts.slippery, kind: 'warn' };
  else if (e.scored) {
    const milestone = e.score % HUD.milestoneEvery === 0;
    toast = { text: milestone ? TEXT.toasts.milestone(e.score) : TEXT.toasts.scored, kind: 'good' };
  }
  return { sound, toast };
}
