import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CameraRig } from '../src/view/cameraRig.js';
import { WorldView, visualRadius } from '../src/view/worldView.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { insideCylinder, liftOutOfRock, fallCameraGoal } from '../src/core/cameraMath.js';
import { CAMERA, LEDGE_VIEW } from '../src/viewConfig.js';
import { CRUMBLE } from '../src/config.js';
import { solveSoon } from './helpers.js';

const FRAME = 1 / 60;

describe('fall camera helpers', () => {
  it('lifts a point out of any rock it is inside', () => {
    const rock = [
      { x: 0, z: 0, radius: 2, top: 3, bottom: -60 },
      { x: 1, z: 0, radius: 2, top: 5, bottom: -60 },
    ];
    const p = liftOutOfRock({ x: 0.5, y: 0, z: 0 }, rock, 0.5);
    expect(p.y).toBe(5.5);
    for (const c of rock) expect(insideCylinder(p, c)).toBe(false);
    const free = liftOutOfRock({ x: 10, y: 0, z: 0 }, rock, 0.5);
    expect(free.y).toBe(0);
  });

  it('parks above the ledge he fell from, away from it, and above him', () => {
    const goal = fallCameraGoal({ x: 2, y: -10, z: 0 }, { x: 0, z: 0 }, 0, 4, CAMERA.fall);
    expect(goal.y).toBe(4 + CAMERA.fall.height);
    expect(goal.x).toBeGreaterThan(2); // pushed away from the ledge centre
    const deep = fallCameraGoal({ x: 0, y: 20, z: 0 }, { x: 0, z: 0 }, 0, 4, CAMERA.fall);
    expect(deep.y).toBeGreaterThanOrEqual(20 + CAMERA.fall.minAbove);
  });
});

/**
 * The bug scenario end to end with the real views: stand on a crumbly ledge
 * until it collapses, fall, and keep rendering the game-over state. Every
 * frame the camera must be outside all rock (collapsing pillars included, at
 * their current height), at or above the climber, and looking down at him.
 */
describe('camera during a collapse fall and game over', () => {
  for (const seed of ['crumble', 'gusty', 'storm']) {
    it(`keeps the climber in view from above, never inside rock (${seed})`, () => {
      const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
      s.start(seed);
      const scene = new THREE.Scene();
      const world = new WorldView(scene);
      const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
      const rig = new CameraRig(camera);
      let anchorY = s.player.pos.y;
      let from = { x: s.standing.x, z: s.standing.z };
      rig.snap(s.player.pos, s.aimYaw);
      let time = 0;
      const frame = () => {
        s.update(FRAME);
        time += FRAME;
        for (const e of s.drainEvents()) {
          if (e.type === 'land') {
            anchorY = s.standing.top;
            from = { x: s.standing.x, z: s.standing.z };
          }
        }
        world.update(FRAME, s.course, s.currentIndex, s.viewTime);
        const losing = s.state === 'over' || (s.state === 'air' && (s.cause === 'crumbled' || s.cause === 'slipped' || s.player.pos.y < anchorY - CAMERA.fall.trigger));
        const yaw = s.state === 'ready' || s.state === 'charging' ? s.aimYaw : rig.yaw;
        rig.update(FRAME, s.player.pos, yaw, anchorY, world.cameraCylinders(), losing ? from : null);
        return losing;
      };
      // climb to a crumbly ledge
      for (let n = 0; n < 80 && !s.standing?.crumbly; n++) {
        const sol = solveSoon(s); // (waits for birds in the way)
        s.jump(sol.power, sol.aimOffset);
        for (let t = 0; t < 12 && s.state !== 'ready'; t += FRAME) frame();
      }
      expect(s.standing.crumbly).toBe(true);
      const ledge = s.standing;
      let losingFrames = 0;
      for (let t = 0; t < CRUMBLE.delay + 8; t += FRAME) {
        if (!frame()) continue;
        losingFrames++;
        const cam = camera.position;
        // the rock as drawn: every pillar in the scene at its current (possibly collapsing) height
        for (const item of world.items.values()) {
          const l = item.ledge;
          const rock = { x: l.x, z: l.z, radius: visualRadius(l), top: l.top - item.drop, bottom: l.bottom - item.drop };
          expect(insideCylinder(cam, rock), `inside rock at t=${t.toFixed(2)}`).toBe(false);
        }
        expect(cam.y).toBeGreaterThanOrEqual(s.player.pos.y + CAMERA.fall.minAbove - 1e-6);
        expect(rig.look.y).toBeLessThan(cam.y); // looking down
      }
      expect(ledge.collapsed).toBe(true);
      expect(s.state).toBe('over');
      expect(losingFrames).toBeGreaterThan(60);
      expect(LEDGE_VIEW.removeAfterDrop).toBeGreaterThan(0);
    });
  }
});
