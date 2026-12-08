import { describe, it, expect } from 'vitest';
import { TUTORIAL, PHYSICS, AIM } from '../src/config.js';
import { TutorialCourse, TutorialRun, TutorialStore } from '../src/core/tutorial.js';
import { Session, quantizePower } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostStore } from '../src/core/ghost.js';
import { AchievementTracker, ProgressStore } from '../src/core/achievements.js';
import { solveJump, jumpPath } from '../src/core/solver.js';
import { pathClearOfRocks } from '../src/core/rocks.js';
import { launchVelocity } from '../src/core/physics.js';
import { Input } from '../src/input.js';
import { solveSoon } from './helpers.js';

function tutorialSession(startIndex = 0, storage = createMemoryStorage()) {
  const s = new Session({ scoreboard: new Scoreboard(storage, 'best') });
  s.start(TUTORIAL.seed, { course: new TutorialCourse(), shared: false, startIndex, checkpoints: false, tutorial: true });
  return s;
}

/** Step the session, feeding its events to the run (and collecting them). */
function stepFeed(s, run, ticks, until) {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    s.step();
    for (const e of s.drainEvents()) {
      run?.observe(e);
      events.push(e);
    }
    if (until && until()) break;
  }
  return events;
}

/** A jump onto the next ledge as a player who follows the hints would make it. */
function playJump(s, run) {
  stepFeed(s, run, 600, () => s.state === 'ready');
  const from = s.standing;
  if (from.anchor) {
    // the rope: jump, hold through the swing, let go
    const sol = s.solveNextRopeJump();
    s.setGrip(true);
    s.jump(sol.power, sol.aimOffset);
    stepFeed(s, run, sol.releaseAfter);
    s.setGrip(false);
  } else {
    if (run?.step.needs === 'aim') {
      s.setAimOffset(0.3); // steer the aim a little first
      run.update(s);
    }
    let sol = solveSoon(s, {}, { maxSeconds: 15 }); // (waits for the goat)
    // falling rocks: wait until the jump's path is clear of them
    for (let k = 0; k < 2000 && from.rocks; k++) {
      sol = s.solveNextJump();
      if (sol) {
        const v = launchVelocity(quantizePower(sol.power), sol.yaw, s.P);
        const path = jumpPath(s.player.pos, v, s.course.windFor(s.currentIndex), s.course.nearby(s.currentIndex), s.P);
        if (pathClearOfRocks(path, from.rocks, s.time, PHYSICS.dt)) break;
      }
      stepFeed(s, run, 1);
    }
    s.jump(sol.power, sol.aimOffset);
  }
  return stepFeed(s, run, 900, () => s.state === 'ready' || s.state === 'over');
}

/** Play the current step to completion; returns the completed step. */
function playStep(s, run) {
  for (let jumps = 0; jumps < 4; jumps++) {
    const events = playJump(s, run);
    expect(s.state, `step ${run.step.id}: ${events.map((e) => e.type).join(',')}`).toBe('ready');
    for (let k = 0; k < 240; k++) {
      const done = run.update(s);
      if (done) return done;
      stepFeed(s, run, 1);
    }
  }
  return null;
}

describe('tutorial course', () => {
  it('is fixed and teaches each thing where the steps say', () => {
    const a = new TutorialCourse();
    const b = new TutorialCourse();
    expect(a.ledges.map((l) => [l.x, l.z, l.top, l.radius])).toEqual(b.ledges.map((l) => [l.x, l.z, l.top, l.radius]));
    const at = (id) => TUTORIAL.steps.find((st) => st.id === id);
    const ledge = (i) => a.ledge(i);
    // the rope gap is too far for a plain jump at full power, but the rope carries him
    const rope = at('rope');
    const from = ledge(rope.from);
    expect(from.anchor).not.toBeNull();
    expect(solveJump({ x: from.x, y: from.top, z: from.z }, ledge(rope.goal), a.windFor(rope.from), [from, ledge(rope.goal)], { baseYaw: 0 })).toBeNull();
    expect(Math.hypot(a.windFor(at('wind').from).x, a.windFor(at('wind').from).z)).toBeGreaterThan(2);
    expect(ledge(at('rim').goal).radius).toBeLessThan(ledge(at('rim').from).radius);
    expect([...Array(at('crumble').goal - at('crumble').from).keys()].some((k) => ledge(at('crumble').from + 1 + k).crumbly)).toBe(true);
    expect(ledge(at('rocks').from).rocks).not.toBeNull();
    expect(ledge(at('goat').goal).goat).not.toBeNull();
    // the steps follow each other: each starts where the last one ended
    TUTORIAL.steps.forEach((st, i) => {
      if (i > 0) expect(st.from).toBe(TUTORIAL.steps[i - 1].goal);
    });
    expect(TUTORIAL.steps.map((st) => st.id)).toEqual(['charge', 'aim', 'wind', 'rim', 'rope', 'crumble', 'rocks', 'goat']);
    // calm filler past the end, never generated randomly
    expect(a.ledge(a.end + 3).goat).toBeNull();
    expect(a.windFor(a.end + 2)).toEqual({ x: 0, z: 0 });
  });

  it('is always solvable: the whole tutorial in one go, in step order', () => {
    const s = tutorialSession();
    const run = new TutorialRun();
    run.restartStep();
    const order = [];
    while (!run.done) {
      const step = playStep(s, run);
      expect(step).not.toBeNull();
      order.push(step.id);
    }
    expect(order).toEqual(TUTORIAL.steps.map((st) => st.id));
  });

  it('every step can be played from its own start (a retry after a fall)', () => {
    TUTORIAL.steps.forEach((st, i) => {
      const run = new TutorialRun();
      run.index = i;
      const s = tutorialSession(st.from);
      run.restartStep();
      expect(playStep(s, run)?.id).toBe(st.id);
    });
  });
});

describe('tutorial steps', () => {
  const s = (state, currentIndex, aimOffset = 0) => ({ state, currentIndex, aimOffset });

  it('a step waits until its goal is reached and what it asks is done', () => {
    const run = new TutorialRun();
    run.restartStep();
    expect(run.update(s('ready', 0))).toBeNull();
    run.observe({ type: 'land', index: 1 });
    expect(run.update(s('ready', 1))?.id).toBe('charge');
    // aim: landing without steering is not enough; steering afterwards finishes it
    run.observe({ type: 'land', index: 2 });
    expect(run.update(s('ready', 2))).toBeNull();
    expect(run.update(s('ready', 2, AIM.maxOffset / 3))?.id).toBe('aim');
    run.observe({ type: 'land', index: 3 });
    expect(run.update(s('ready', 3))?.id).toBe('wind');
    // rim: still sliding does not count, standing still on it does
    run.observe({ type: 'land', index: 4 });
    expect(run.update(s('sliding', 4))).toBeNull();
    expect(run.update(s('ready', 4))?.id).toBe('rim');
    // rope: only with a swing
    run.observe({ type: 'land', index: 5 });
    expect(run.update(s('ready', 5))).toBeNull();
    run.observe({ type: 'hook' });
    expect(run.update(s('ready', 5))?.id).toBe('rope');
    run.observe({ type: 'land', index: 6 });
    expect(run.update(s('ready', 6))).toBeNull(); // still on the crumbling ledge
    run.observe({ type: 'land', index: 7 });
    expect(run.update(s('ready', 7))?.id).toBe('crumble');
    run.observe({ type: 'land', index: 8 });
    expect(run.update(s('ready', 8))?.id).toBe('rocks');
    run.observe({ type: 'land', index: 9 });
    expect(run.update(s('ready', 9))?.id).toBe('goat');
    expect(run.done).toBe(true);
    expect(run.update(s('ready', 9))).toBeNull();
  });

  it('a fall retries the current step from its start, on a fresh course', () => {
    const run = new TutorialRun();
    run.index = TUTORIAL.steps.findIndex((st) => st.id === 'crumble');
    run.restartStep();
    const s1 = tutorialSession(run.startLedge);
    playJump(s1, run); // onto the crumbling ledge...
    const crumbly = s1.standing;
    expect(crumbly.crumbly).toBe(true);
    stepFeed(s1, run, 2000, () => s1.state === 'over'); // ...and wait there: it collapses under him
    expect(s1.state).toBe('over');
    expect(run.step.id).toBe('crumble'); // not completed, not reset to the start
    run.restartStep();
    const s2 = tutorialSession(run.startLedge);
    expect(s2.currentIndex).toBe(TUTORIAL.steps[run.index].from);
    expect(s2.course.ledge(crumbly.index).collapsed).toBe(false);
    expect(run.reached).toBe(run.startLedge);
    expect(playStep(s2, run)?.id).toBe('crumble');
  });
});

describe('the tutorial counts for nothing', () => {
  it('no best score, no ghost, no achievements; it is marked as a tutorial run', () => {
    const storage = createMemoryStorage();
    const s = tutorialSession(0, storage);
    const run = new TutorialRun();
    run.restartStep();
    const tracker = new AchievementTracker(new ProgressStore(createMemoryStorage()));
    tracker.startRun(null); // what Game does for the tutorial
    for (let i = 0; i < 3; i++) {
      const done = playStep(s, run);
      expect(done).not.toBeNull();
    }
    expect(s.score).toBeGreaterThan(0);
    expect(s.practice).toBe(true);
    s.scoreboard.save();
    expect(Number(storage.getItem('best') ?? 0)).toBe(0); // the best did not move
    expect(s.best).toBe(0);
    expect(s.run.tutorial).toBe(true);
    expect(new GhostStore(createMemoryStorage()).offer({ ...s.run, score: 3 })).toBe(false);
    expect(tracker.handle({ type: 'land', index: 60, scored: true, ledge: s.standing, x: 0, z: 0, ledgeX: 0, ledgeZ: 0 })).toEqual([]);
    expect(tracker.handle({ type: 'jump' })).toEqual([]);
  });
});

describe('first launch and finishing', () => {
  it('is offered once, on the very first launch, and remembered when finished', () => {
    const storage = createMemoryStorage();
    const first = new TutorialStore(storage);
    expect(first.shouldOffer()).toBe(true);
    first.markOffered();
    expect(new TutorialStore(storage).shouldOffer()).toBe(false); // the next launch
    expect(new TutorialStore(storage).finished).toBe(false);
    new TutorialStore(storage).markFinished();
    expect(new TutorialStore(storage).finished).toBe(true);
    const finishedFirst = createMemoryStorage();
    new TutorialStore(finishedFirst).markFinished();
    expect(new TutorialStore(finishedFirst).shouldOffer()).toBe(false);
    expect(new TutorialStore(createMemoryStorage({ [TUTORIAL.storageKey]: '{oops' })).shouldOffer()).toBe(true);
  });
});

describe('the input device for hints (and the gamepad)', () => {
  it('follows the device used last', () => {
    const input = new Input();
    expect(input.device).toBe('keyboard');
    input.pointerDown(1, 'touch', 0.5);
    expect(input.device).toBe('touch');
    input.pointerUp(1, 'touch');
    input.pointerMove(2, 'mouse', 0.3);
    expect(input.device).toBe('mouse');
    input.keyDown('Space');
    expect(input.device).toBe('keyboard');
    const pad = (charge, x = 0, back = false) => [{ connected: true, axes: [x, 0], buttons: [{ pressed: charge }, { pressed: back }] }];
    input.keyUp('Space');
    input.drainEvents();
    input.readPads(pad(true));
    expect(input.device).toBe('gamepad');
    expect(input.drainEvents().map((e) => e.type)).toEqual(['press']);
    input.readPads(pad(false, -0.9));
    input.update(0.5);
    expect(input.aim).toBeGreaterThan(0); // stick left aims left
    input.readPads(pad(false, 0, true));
    expect(input.drainEvents().map((e) => e.type)).toEqual(['release', 'back']);
    input.readPads(null);
    expect(input.padAxis).toBe(0);
  });
});
