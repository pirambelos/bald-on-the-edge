// Outfits: which cosmetic item the climber wears in each slot (cap, jacket,
// rope, headlamp beam). Pure data handling; colours are resolved in the view
// (view/outfit.js). An outfit is { cap, jacket, rope, beam } of item ids.

import { OUTFIT } from '../config.js';

/** The default outfit of a player (0: solo / race player 1, 1: race player 2). */
export function defaultOutfit(player = 0) {
  return { ...OUTFIT.defaults[Math.min(player, OUTFIT.defaults.length - 1)] };
}

export const isItem = (slot, id) => Boolean(OUTFIT.items[slot]?.includes(id));

/**
 * A valid outfit from anything (stored data, a ghost run): unknown slots are
 * ignored, unknown or (with `allowed`) disallowed items fall back to the default.
 * @param {(slot: string, id: string) => boolean} [allowed]
 */
export function sanitizeOutfit(raw, player = 0, allowed = null) {
  const out = defaultOutfit(player);
  if (!raw || typeof raw !== 'object') return out;
  for (const slot of OUTFIT.slots) {
    const id = raw[slot];
    if (typeof id === 'string' && isItem(slot, id) && (!allowed || allowed(slot, id))) out[slot] = id;
  }
  return out;
}

export const sameOutfit = (a, b) => Boolean(a && b) && OUTFIT.slots.every((slot) => a[slot] === b[slot]);
