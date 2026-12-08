// The fall replay camera, end to end with the real views on the two runs
// that showed the problems in the game: on every replayed moment the climber
// must be visible (in front of the camera, inside the frame, no drawn rock in
// between) and the camera must really circle the place of the mistake.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { FallRecorder, frameIndexAt, replayOrbitAngle, replayCameraSpot, lineOfSight, visiblePoint } from '../src/core/replay.js';
import { WorldView, visualRadius } from '../src/view/worldView.js';
import { ReplayCamera } from '../src/view/replayCamera.js';
import { REPLAY, CAMERA } from '../src/viewConfig.js';
import { insideCylinder } from '../src/core/cameraMath.js';

const FRAME = 1 / 60;

function newRun(seed) {
  const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
  const rec = new FallRecorder(REPLAY.seconds);
  s.onTick = (x) => rec.capture(x);
  s.start(seed);
  return { s, rec };
}

/** Like Game.autoJump driven by frames: jump once a solution exists. */
function autoJumps(s, n) {
  let made = 0;
  for (let guard = 0; made < n && guard < 40000 && s.state !== 'over'; guard++) {
    if (s.state === 'ready') {
      const sol = s.solveNextJump();
      if (sol) {
        s.jump(sol.power, sol.aimOffset);
        made++;
      }
    }
    s.update(FRAME);
  }
  for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += FRAME) s.update(FRAME);
}

function untilOver(s) {
  for (let t = 0; t < 20 && s.state !== 'over'; t += FRAME) s.update(FRAME);
  for (let t = 0; t < 0.7; t += FRAME) s.update(FRAME);
}

/** s1: six jumps, then a short jump into the next pillar's side. */
function bonkRun() {
  const { s, rec } = newRun('s1');
  autoJumps(s, 6);
  const sol = s.solveNextJump();
  s.jump(sol.power * 0.7, sol.aimOffset);
  untilOver(s);
  expect(s.cause).toBe('bonked');
  return { s, rec };
}

/** rev2: 17 jumps to a crumbling ledge, then wait for it to collapse. */
function crumbleRun() {
  const { s, rec } = newRun('rev2');
  autoJumps(s, 17);
  expect(s.standing.crumbly).toBe(true);
  untilOver(s);
  expect(s.cause).toBe('crumbled');
  return { s, rec };
}

/** Independent visibility check against the rock as drawn (sampled segment, unwidened radius). */
function blocked(cam, chest, world) {
  for (const item of world.items.values()) {
    const l = item.ledge;
    const r = visualRadius(l);
    const top = l.top - item.drop;
    for (let k = 1; k < 80; k++) {
      const t = k / 80;
      const x = cam.x + (chest.x - cam.x) * t;
      const y = cam.y + (chest.y - cam.y) * t;
      const z = cam.z + (chest.z - cam.z) * t;
      if (y < top && y > l.bottom - item.drop && Math.hypot(x - l.x, z - l.z) < r) return true;
    }
  }
  return false;
}

function playReplay({ s, rec }, { step = 3, paused = false } = {}) {
  const frames = rec.frames();
  const mistake = frames[frameIndexAt(frames, s.mistakeTick)];
  const center = { x: mistake.pos.x, y: mistake.pos.y + CAMERA.targetHeight, z: mistake.pos.z };
  const scene = new THREE.Scene();
  const world = new WorldView(scene);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const rc = new ReplayCamera(camera);
  let swept = 0;
  let prevAngle = null;
  const problems = [];
  for (let i = 0; i < frames.length; i += step) {
    const f = frames[i];
    s.course.setTime(f.time);
    world.update(0, s.course, f.index, f.time);
    const progress = i / (frames.length - 1);
    rc.update(paused ? 0 : (step * 1) / 120, center, f.pos, replayOrbitAngle(0.3, progress, REPLAY.turns), world.rockCylinders());
    camera.updateMatrixWorld();
    const chest = new THREE.Vector3(f.pos.x, f.pos.y + REPLAY.chestHeight, f.pos.z);
    const ndc = chest.clone().project(camera);
    if (Math.abs(ndc.x) > 0.95 || Math.abs(ndc.y) > 0.95 || ndc.z > 1) problems.push(`frame ${i}: off screen`);
    // visible if any of his body can be seen: chest, head, or the chest's outer side when pressed against a pillar
    const head = new THREE.Vector3(f.pos.x, f.pos.y + 1.75, f.pos.z);
    const outer = visiblePoint(f.pos, world.rockCylinders(), REPLAY);
    if ([chest, head, outer].every((p) => blocked(camera.position, p, world))) problems.push(`frame ${i}: hidden by rock`);
    for (const c of world.rockCylinders()) if (insideCylinder(camera.position, c)) problems.push(`frame ${i}: camera in rock`);
    const a = Math.atan2(camera.position.x - center.x, camera.position.z - center.z);
    if (prevAngle !== null) {
      let d = a - prevAngle;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      swept += d;
    }
    prevAngle = a;
  }
  return { problems, sweptDeg: (Math.abs(swept) * 180) / Math.PI };
}

describe('fall replay camera', () => {
  it('keeps the climber visible for the whole replay of a pillar hit (seed s1)', () => {
    const { problems } = playReplay(bonkRun());
    expect(problems).toEqual([]);
  });

  it('keeps the climber visible for the whole replay of a crumbling ledge (seed rev2)', () => {
    const { problems } = playReplay(crumbleRun());
    expect(problems).toEqual([]);
  });

  it('also when paused or scrubbed (no smoothing), and it really circles the mistake', () => {
    const run = crumbleRun();
    const { problems, sweptDeg } = playReplay(run, { step: 7, paused: true });
    expect(problems).toEqual([]);
    expect(sweptDeg).toBeGreaterThan(250); // was ~155 degrees before
  });

  it('finds another spot when the orbit position is behind rock', () => {
    // a tall pillar between the orbit spot (angle 0 -> +Z side) and the climber
    const rock = [{ x: 0, z: 4, radius: 1.5, top: 20, bottom: -60 }];
    const climber = { x: 0, y: 0, z: 0 };
    const spot = replayCameraSpot({ x: 0, y: 1.3, z: 0 }, climber, 0, rock, REPLAY);
    expect(spot.clear).toBe(true);
    expect(lineOfSight(spot, { x: 0, y: REPLAY.chestHeight, z: 0 }, rock)).toBe(true);
  });
});
