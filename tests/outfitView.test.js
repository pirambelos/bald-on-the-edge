import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { COLORS, OUTFIT_COLORS } from '../src/theme.js';
import { GHOST_VIEW } from '../src/viewConfig.js';
import { outfitLook } from '../src/view/outfit.js';
import { GhostController } from '../src/controllers/ghost.js';
import { GhostStore } from '../src/core/ghost.js';
import { defaultOutfit } from '../src/core/outfit.js';
import { createMemoryStorage } from '../src/core/scoring.js';

const hex = (c) => '#' + c.getHexString();

describe('outfit look', () => {
  it('the default outfits are the base climber and the second race player', () => {
    const one = outfitLook(defaultOutfit(0));
    expect({ ...COLORS.climber, ...one.palette }).toEqual(COLORS.climber);
    expect(one.rope).toBe(COLORS.anchor.rope);
    expect(one.beam).toBe(COLORS.night.lamp);
    const two = outfitLook(defaultOutfit(1), 1);
    for (const [k, v] of Object.entries(COLORS.climber2)) expect(two.palette[k]).toBe(v);
  });

  it('items set their colours', () => {
    const look = outfitLook({ cap: 'gold', jacket: 'crimson', rope: 'azure', beam: 'ice' });
    expect(look.palette.capWool).toBe(OUTFIT_COLORS.cap.gold.capWool);
    expect(look.palette.jacket).toBe(OUTFIT_COLORS.jacket.crimson.jacket);
    expect(look.rope).toBe(OUTFIT_COLORS.rope.azure);
    expect(look.beam).toBe(OUTFIT_COLORS.beam.ice);
  });
});

describe('the ghost wears the outfit of its run', () => {
  it('ghost models, rope and beam take the stored run outfit (tinted, translucent)', () => {
    const storage = createMemoryStorage();
    const outfit = { cap: 'gold', jacket: 'crimson', rope: 'azure', beam: 'ice' };
    const run = { seed: 'g', startIndex: 0, score: 2, reachTick: 100, ticks: 300, inputs: [{ tick: 10, type: 'jump', power: 0.5, aimOffset: 0 }], outfit };
    new GhostStore(storage).offer(run);
    const hud = { onGhostToggle() {}, setGhostOption() {}, setGhostScore() {} };
    const scene = new THREE.Scene();
    const ghost = new GhostController(storage, hud, scene, null);
    ghost.onRunStart('g', false);
    expect(ghost.outfit).toEqual(outfit);
    const capColor = ghost.view.cap.children[0].material.color; // the dome
    const expected = new THREE.Color(OUTFIT_COLORS.cap.gold.capWool).lerp(new THREE.Color(COLORS.ghost.body), GHOST_VIEW.tint);
    expect(hex(capColor)).toBe(hex(expected));
    expect(ghost.view.cap.children[0].material.transparent).toBe(true);
    expect(hex(ghost.rope.material.color)).toBe(OUTFIT_COLORS.rope.azure);
    expect(hex(ghost.lamp.coneMat.color)).toBe(OUTFIT_COLORS.beam.ice);
    expect(scene.children).toContain(ghost.view.root); // the rebuilt ghost is in the scene
    // a course with no stored run keeps the last look; a default run goes back to default
    new GhostStore(storage).offer({ ...run, seed: 'h', outfit: undefined });
    const g2 = new GhostController(storage, hud, new THREE.Scene(), null);
    g2.onRunStart('h', false);
    expect(g2.outfit).toEqual(defaultOutfit(0));
  });
});
