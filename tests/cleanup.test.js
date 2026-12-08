// Small regressions from the second cleanup: the flight loop reuses its
// results, and the ghost's cap leaves with the ghost.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { airTick, flightStep } from '../src/core/physics.js';
import { Course } from '../src/core/world.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostController } from '../src/controllers/ghost.js';

describe('allocation-free flight loop', () => {
  it('flightStep and airTick hand back reused results while in the air', () => {
    const body = { pos: { x: 0, y: 50, z: 0 }, vel: { x: 0, y: 5, z: 0 } };
    const a = flightStep(body, { x: 0, z: 0 }, []);
    const b = flightStep(body, { x: 0, z: 0 }, []);
    expect(a).toBe(b);
    expect(a.type).toBe('air');
    const t1 = airTick(body, null, false, { x: 0, z: 0 }, [], []);
    const t2 = airTick(body, null, false, { x: 0, z: 0 }, [], []);
    expect(t1).toBe(t2);
  });

  it('Course.nearby can refill an array in place', () => {
    const c = new Course('near');
    const out = [];
    const r1 = c.nearby(5, out);
    expect(r1).toBe(out);
    expect(out.map((l) => l.index)).toEqual(c.nearby(5).map((l) => l.index));
    c.nearby(9, out);
    expect(out[0].index).toBe(6);
  });
});

describe('ghost controller', () => {
  it("hides the ghost's cap once the ghost has finished its run", () => {
    // record a short run that ends with a miss, to replay as the ghost
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    s.start('ghostcap');
    const sol = s.solveNextJump();
    s.jump(sol.power, sol.aimOffset);
    for (let i = 0; i < 2000 && s.state !== 'ready'; i++) s.step();
    s.jump(1, 1.3);
    for (let i = 0; i < 4000 && s.state !== 'over'; i++) s.step();
    const storage = createMemoryStorage();
    const hud = { onGhostToggle() {}, setGhostScore() {}, setGhostOption() {} };
    const ghost = new GhostController(storage, hud, new THREE.Scene(), null);
    expect(ghost.offer(s.run)).toBe(true);
    ghost.onRunStart('ghostcap', false);
    const player = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    player.start('ghostcap');
    ghost.runner.session.cap.state = 'flying'; // pretend its cap was knocked off
    ghost.update(1 / 60, player);
    expect(ghost.capView.root.visible).toBe(true);
    for (let i = 0; i < s.run.ticks + 10; i++) player.step(); // the player just stands; the ghost runs and falls
    ghost.update(1 / 60, player);
    expect(ghost.runner.finished).toBe(true);
    expect(ghost.capView.root.visible).toBe(false);
  });
});
