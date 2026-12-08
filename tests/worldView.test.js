import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { WorldView } from '../src/view/worldView.js';
import { Course } from '../src/core/world.js';
import { LEDGE_VIEW } from '../src/viewConfig.js';

// three's scene graph runs fine in Node (no WebGL needed to build meshes).
describe('world view', () => {
  it('a collapsed ledge falls once and stays gone (no rebuild, no camera block)', () => {
    const scene = new THREE.Scene();
    const view = new WorldView(scene);
    const course = new Course('collapse-view');
    const index = 3;
    view.update(0, course, index, 0);
    const ledge = course.ledges[index + 1];
    expect(view.items.has(ledge.index)).toBe(true);
    const meshesBefore = scene.children.length;

    ledge.crumbleLeft = 0;
    ledge.collapsed = true;
    ledge.collapseTime = 0;
    let removedAt = -1;
    for (let f = 0; f < 60 * 20; f++) {
      view.update(1 / 60, course, index, f / 60);
      const has = view.items.has(ledge.index);
      if (!has && removedAt < 0) removedAt = f;
      if (removedAt >= 0) expect(has, `rebuilt at frame ${f}`).toBe(false);
    }
    expect(removedAt).toBeGreaterThan(0); // it did fall and get removed
    expect(view.cameraCylinders().some((c) => c.x === ledge.x && c.z === ledge.z)).toBe(false);
    expect(scene.children.length).toBeLessThan(meshesBefore);
    expect(LEDGE_VIEW.removeAfterDrop).toBeGreaterThan(0);
  });

  it('a ledge that collapsed before it came into view is never built', () => {
    const scene = new THREE.Scene();
    const view = new WorldView(scene);
    const course = new Course('collapse-view');
    course.ensure(30);
    course.ledges[5].collapsed = true;
    course.ledges[5].collapseTime = -100; // long gone
    view.update(0, course, 2, 0);
    expect(view.items.has(5)).toBe(false);
    expect(view.items.has(6)).toBe(true);
  });

  it('shows any moment of a collapse: scrubbing back rebuilds the pillar in place', () => {
    const scene = new THREE.Scene();
    const view = new WorldView(scene);
    const course = new Course('collapse-view');
    course.ensure(30);
    const l = course.ledges[4];
    l.crumbleStart = 1;
    l.collapsed = true;
    l.collapseTime = 3;
    view.update(0, course, 3, 20); // long after: gone
    expect(view.items.has(4)).toBe(false);
    view.update(0, course, 3, 3.5); // half a second after the collapse
    const item = view.items.get(4);
    expect(item.group.position.y).toBeLessThan(0);
    view.update(0, course, 3, 2); // still shaking, in place
    expect(item.group.position.y).toBe(0);
    expect(Math.hypot(item.group.position.x - l.x, item.group.position.z - l.z)).toBeGreaterThan(0);
    view.update(0, course, 3, 0.5); // before it started crumbling: still
    expect(item.group.position.x).toBe(l.x);
    expect(item.group.position.z).toBe(l.z);
  });
});
