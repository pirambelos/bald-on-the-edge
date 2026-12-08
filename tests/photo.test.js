import { describe, it, expect } from 'vitest';
import { PHOTO } from '../src/config.js';
import { PhotoMode, constrainPhotoCamera, defaultShot } from '../src/core/photo.js';
import { insideCylinder, segmentCylinderHit } from '../src/core/cameraMath.js';
import { Course } from '../src/core/world.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { FallRecorder, ReplayPlayer } from '../src/core/replay.js';
import { createRng } from '../src/core/rng.js';
import { PhotoInput } from '../src/photoInput.js';
import { solveSoon } from './helpers.js';

/** Rock volumes around ledge i, like WorldView.cameraCylinders(). */
function cylinders(course, i) {
  return course.nearby(i).map((l) => ({ x: l.x, z: l.z, radius: l.radius * 1.1, top: l.top, bottom: l.bottom }));
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function legal(p, target, cyls) {
  expect(dist(p, target)).toBeLessThanOrEqual(PHOTO.maxDistance + 1e-9);
  for (const c of cyls) {
    expect(insideCylinder(p, c)).toBe(false);
    expect(segmentCylinderHit(target, p, c)).toBeNull(); // he stays in view
  }
}

describe('photo camera limits', () => {
  it('never inside rock, never farther than the limit, always with him in view', () => {
    const rng = createRng('photo');
    for (const seed of ['a', 'b', 'storm']) {
      const c = new Course(seed);
      for (const i of [3, 12, 25]) {
        const l = c.ledge(i);
        const target = { x: l.x, y: l.top + PHOTO.targetHeight, z: l.z };
        const cyls = cylinders(c, i);
        for (let k = 0; k < 300; k++) {
          const want = { x: target.x + rng.range(-25, 25), y: target.y + rng.range(-30, 20), z: target.z + rng.range(-25, 25) };
          legal(constrainPhotoCamera(want, target, cyls), target, cyls);
        }
      }
    }
  });

  it('flying hard in every direction keeps it legal', () => {
    const c = new Course('fly');
    const l = c.ledge(8);
    const target = { x: l.x, y: l.top + PHOTO.targetHeight, z: l.z };
    const cyls = cylinders(c, 8);
    const photo = new PhotoMode();
    photo.enter({ pos: { x: target.x, y: target.y + 2, z: target.z - 5 }, yaw: 0, pitch: 0 }, target, { rain: 0, fog: 0, night: 0 }, 60, cyls);
    const rng = createRng('moves');
    for (let k = 0; k < 2000; k++) {
      photo.move(
        { forward: rng.range(-1, 1), right: rng.range(-1, 1), up: rng.range(-1, 1), yaw: rng.range(-0.3, 0.3), pitch: rng.range(-0.3, 0.3), dolly: rng.range(-2, 2) },
        0.05,
        cyls,
      );
      legal(photo.cam.pos, target, cyls);
      expect(Math.abs(photo.cam.pitch)).toBeLessThanOrEqual(PHOTO.maxPitch);
    }
  });
});

describe('photo mode leaves the game as it was', () => {
  const snapshot = (s) =>
    JSON.stringify({
      state: s.state,
      tick: s.tick,
      acc: s.acc,
      pos: s.player.pos,
      vel: s.player.vel,
      yaw: s.player.yaw,
      power: s.power,
      battery: s.battery,
      run: s.run,
      flights: s.flights,
      cap: s.cap,
      wind: s.wind,
      index: s.currentIndex,
    });

  it('the session is untouched, and continues exactly as if never paused', () => {
    const play = (photoAt) => {
      const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
      s.start('photo-run');
      for (let j = 0; j < 4; j++) {
        const sol = solveSoon(s);
        s.jump(sol.power, sol.aimOffset);
        for (let k = 0; k < 120; k++) {
          if (j === 2 && k === photoAt) {
            // photo mode in the middle of a jump: everything the game passes in, and lots of changes
            const before = snapshot(s);
            const feet = { ...s.player.pos };
            const atmos = { rain: 0.2, fog: 0.1, night: 0 };
            const photo = new PhotoMode();
            photo.enter({ pos: { x: feet.x, y: feet.y + 2, z: feet.z - 4 }, yaw: 0.3, pitch: -0.2 }, feet, atmos, 60, cylinders(s.course, s.currentIndex));
            for (let m = 0; m < 50; m++) photo.move({ forward: 1, right: 0.5, yaw: 0.05 }, 0.05, cylinders(s.course, s.currentIndex));
            for (const [n, v] of [['fov', 30], ['roll', 0.4], ['dof', 1], ['night', 1], ['rain', 1], ['fog', 1], ['filter', 'sepia'], ['frame', 'film'], ['size', 2]]) photo.set(n, v);
            photo.leave();
            expect(snapshot(s)).toBe(before);
            expect(feet).toEqual(s.player.pos);
            expect(atmos).toEqual({ rain: 0.2, fog: 0.1, night: 0 }); // the scene's weather values are only read
          }
          s.step();
        }
        for (let k = 0; k < 600 && s.state !== 'ready' && s.state !== 'over'; k++) s.step();
      }
      return s;
    };
    const plain = play(-1);
    const paused = play(40);
    expect(snapshot(paused)).toBe(snapshot(plain));
  });

  it('the fall replay keeps its moment and playhead', () => {
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    const rec = new FallRecorder(3);
    s.onTick = (x) => rec.capture(x);
    s.start('photo-fall');
    s.jump(1, 1.2);
    for (let k = 0; k < 2400 && s.state !== 'over'; k++) s.step();
    const player = new ReplayPlayer(rec.frames(), { slowMotion: 0.35, scrubRate: 1 });
    player.advance(0.4, 0);
    const before = JSON.stringify({ t: player.time, f: player.frame, p: player.progress });
    const photo = new PhotoMode();
    const f = player.frame;
    photo.enter({ pos: { x: f.pos.x, y: f.pos.y + 3, z: f.pos.z - 4 }, yaw: 0, pitch: 0 }, f.pos, { rain: f.rain, fog: f.fog, night: f.night }, 60);
    photo.move({ forward: 1 }, 1, []);
    photo.set('night', 1);
    photo.leave();
    expect(JSON.stringify({ t: player.time, f: player.frame, p: player.progress })).toBe(before);
  });

  it('the shot settings reset on leave: the next photo starts from the defaults', () => {
    const photo = new PhotoMode();
    const atmos = { rain: 0.3, fog: 0, night: 0.5 };
    photo.enter({ pos: { x: 0, y: 3, z: -4 }, yaw: 0, pitch: 0 }, { x: 0, y: 1, z: 0 }, atmos, 60);
    expect(photo.shot).toEqual(defaultShot(atmos, 60));
    photo.set('filter', 'mono');
    photo.set('frame', 'border');
    photo.set('dof', 0.7);
    photo.set('night', 0);
    photo.leave();
    expect(photo.active).toBe(false);
    expect(photo.shot).toBeNull();
    photo.enter({ pos: { x: 0, y: 3, z: -4 }, yaw: 0, pitch: 0 }, { x: 0, y: 1, z: 0 }, atmos, 60);
    expect(photo.shot).toEqual(defaultShot(atmos, 60));
  });

  it('settings are clamped to what the camera allows', () => {
    const photo = new PhotoMode();
    photo.enter({ pos: { x: 0, y: 3, z: -4 }, yaw: 0, pitch: 0 }, { x: 0, y: 1, z: 0 }, { rain: 0, fog: 0, night: 0 }, 60);
    expect(photo.set('fov', 500)).toBe(PHOTO.fov[1]);
    expect(photo.set('roll', -9)).toBe(-PHOTO.roll);
    expect(photo.set('dof', 2)).toBe(1);
    expect(photo.set('filter', 'glitter')).toBe('none');
    expect(photo.set('size', 7)).toBe(PHOTO.sizes[0]);
    expect(photo.set('size', 2)).toBe(2);
    expect(photo.set('nope', 1)).toBeUndefined();
    expect(photo.focus).toBeCloseTo(dist(photo.cam.pos, photo.target), 9);
  });
});

describe('photo controls', () => {
  it('keyboard, mouse, touch and gamepad move and turn the camera', () => {
    const input = new PhotoInput();
    input.keyDown('KeyW');
    input.keyDown('KeyE');
    input.keyDown('ArrowLeft');
    let m = input.sample(0.5);
    expect(m.forward).toBe(1);
    expect(m.up).toBe(1);
    expect(m.yaw).toBeGreaterThan(0);
    input.keyUp('KeyW');
    input.keyUp('KeyE');
    input.keyUp('ArrowLeft');
    // mouse drag to the right turns right (negative yaw); the wheel flies in
    input.pointerDown(1, 'mouse', 100, 100);
    input.pointerMove(1, 160, 80);
    input.wheel(-100);
    m = input.sample(0.016);
    expect(input.device).toBe('mouse');
    expect(m.yaw).toBeLessThan(0);
    expect(m.pitch).toBeGreaterThan(0);
    expect(m.dolly).toBeGreaterThan(0);
    input.pointerUp(1);
    // touch: two fingers spreading fly forward
    input.pointerDown(2, 'touch', 100, 300);
    input.pointerDown(3, 'touch', 200, 300);
    input.pointerMove(3, 260, 300);
    m = input.sample(0.016);
    expect(input.device).toBe('touch');
    expect(m.dolly).toBeGreaterThan(0);
    input.pointerUp(2);
    input.pointerUp(3);
    expect(input.sample(0.016).dolly).toBe(0); // drags are used once
    // gamepad: sticks and buttons
    const pad = (axes, pressed = []) => [{ connected: true, axes, buttons: Array.from({ length: 12 }, (_, i) => ({ pressed: pressed.includes(i) })) }];
    input.readPads(pad([0.8, -0.9, -0.7, 0], [5]));
    m = input.sample(0.1);
    expect(input.device).toBe('gamepad');
    expect(m.forward).toBeGreaterThan(0);
    expect(m.right).toBeGreaterThan(0);
    expect(m.up).toBe(1);
    expect(m.yaw).toBeGreaterThan(0);
    input.readPads(pad([0, 0, 0, 0], [0]));
    input.keyDown('Escape');
    expect(input.drainEvents()).toEqual(['save', 'leave']);
    input.detach();
    expect(input.keys.size + input.pointers.size).toBe(0);
  });
});
