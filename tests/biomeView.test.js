import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { setBiomeLook, setWetness, WorldView } from '../src/view/worldView.js';
import { SnowView } from '../src/view/effects.js';
import { COLORS } from '../src/theme.js';
import { Course } from '../src/core/world.js';

// three's scene graph and materials run fine in Node (no WebGL needed)
describe('biome look', () => {
  it('rock and tops take the zone colours (blended), and the snow zone builds ice tops and snow piles', () => {
    setBiomeLook({ crags: 0, snow: 1, summit: 0 });
    setWetness(0);
    const scene = new THREE.Scene();
    const view = new WorldView(scene);
    const c = new Course('bio-view');
    c.ensure(80);
    const icy = c.ledges.find((l) => l.icy && !l.crumbly);
    view.update(0, c, icy.index, 0);
    const item = view.items.get(icy.index);
    const meshes = [];
    item.group.traverse((o) => o.isMesh && meshes.push(o));
    const hex = (m) => '#' + m.material.color.getHexString();
    expect(meshes.some((m) => hex(m) === COLORS.biomes.snow.ice)).toBe(true); // the ice top
    expect(meshes.some((m) => hex(m) === COLORS.biomes.snow.snowPile)).toBe(true); // snow on the rim
    const rock = meshes.find((m) => m.material.vertexColors);
    expect('#' + rock.material.color.getHexString()).toBe(COLORS.biomes.snow.rock);
    setBiomeLook({ crags: 0.5, snow: 0, summit: 0.5 });
    setWetness(0);
    const mixed = new THREE.Color(COLORS.ledge.rockTint).lerp(new THREE.Color(COLORS.biomes.summit.rock), 0.5);
    expect(rock.material.color.r).toBeCloseTo(mixed.r, 6);
    setBiomeLook({ crags: 1, snow: 0, summit: 0 });
    setWetness(0);
  });

  it('snowflakes show in the snow and summit zones only, blowing with the summit wind', () => {
    const snow = new SnowView();
    snow.update(0.1, 0, 0, 0, { x: 3, z: 0 }, 0, 0);
    expect(snow.lines.visible).toBe(false);
    snow.update(0.1, 0, 0, 0, { x: 3, z: 0 }, 1, 0);
    expect(snow.lines.visible).toBe(true);
    const p = snow.positions;
    const gentle = Math.abs(p[3] - p[0]);
    snow.update(0.1, 0, 0, 0, { x: 3, z: 0 }, 0, 1);
    const blown = Math.abs(p[3] - p[0]);
    expect(blown).toBeGreaterThan(gentle); // longer sideways streaks at the summit
  });
});
