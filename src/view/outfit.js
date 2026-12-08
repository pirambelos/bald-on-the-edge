// From an outfit (item ids, core/outfit.js) to what the views draw: the
// climber palette (cap and jacket colours over COLORS.climber), the rope
// colour and the headlamp beam colour. Plus disposal for rebuilt models.

import { OUTFIT_COLORS } from '../theme.js';
import { sanitizeOutfit } from '../core/outfit.js';

/** @returns {{ palette: object, rope: string, beam: string }} */
export function outfitLook(outfit, player = 0) {
  const o = sanitizeOutfit(outfit, player);
  return {
    palette: { ...OUTFIT_COLORS.jacket[o.jacket], ...OUTFIT_COLORS.cap[o.cap] },
    rope: OUTFIT_COLORS.rope[o.rope],
    beam: OUTFIT_COLORS.beam[o.beam],
  };
}

/** The colour shown for an item in the wardrobe. */
export function swatchColor(slot, id, base) {
  const c = OUTFIT_COLORS[slot][id];
  if (slot === 'cap') return c.capWool;
  if (slot === 'jacket') return c.jacket ?? base.jacket;
  return c;
}

/** Free the GPU resources of a model that is being replaced. */
export function disposeObject(root) {
  const seen = new Set();
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      if (m.map) m.map.dispose();
      m.dispose();
    }
  });
}
