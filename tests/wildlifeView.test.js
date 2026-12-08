import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { WildlifeView } from '../src/view/wildlife.js';
import { Course } from '../src/core/world.js';
import { goatAt, makeFlight, birdAt } from '../src/core/wildlife.js';
import { BIRDS } from '../src/config.js';

describe('wildlife view', () => {
  it('draws the goat where the rules put it, and birds resting until their flight, then flying, then gone', () => {
    const c = new Course('goats');
    c.ensure(40);
    const goatLedge = c.ledges.find((l) => l.goat);
    const flockLedge = c.ledges.find((l) => l.flock && Math.abs(l.index - goatLedge.index) < 6) ?? c.ledges.find((l) => l.flock);
    const scene = new THREE.Scene();
    const view = new WildlifeView(scene);
    const t = 12.34;
    view.update(c, goatLedge.index, t, [[]]);
    const g = goatAt(goatLedge.goat, goatLedge, t);
    const goat = view.goats.get(goatLedge.index).model.root;
    expect(goat.position.toArray()).toEqual([g.x, g.y, g.z]);
    expect(goat.rotation.y).toBeCloseTo(g.yaw, 9);

    view.update(c, flockLedge.index, t, [[]]);
    const flock = view.flocks.get(flockLedge.index);
    expect(flock.group.visible).toBe(true);
    const restY = flock.birds[0].root.position.y;
    const f = makeFlight(flockLedge.flock, t, flockLedge.x, flockLedge.top, flockLedge.z, { x: 1, z: 0 });
    view.update(c, flockLedge.index, t - 1, [[f]]); // before the takeoff (a replay scrubbed back): still resting
    expect(flock.birds[0].root.position.y).toBe(restY);
    view.update(c, flockLedge.index, t + 1, [[f]]);
    const p = birdAt(f, 0, 1);
    expect(flock.birds[0].root.position.x).toBeCloseTo(p.x, 9);
    view.update(c, flockLedge.index, t + BIRDS.duration + 0.5, [[f]]);
    expect(flock.group.visible).toBe(false);
    const before = scene.children.length;
    view.reset();
    expect(view.goats.size + view.flocks.size).toBe(0);
    expect(scene.children.length).toBeLessThan(before);
  });
});
