import { describe, it, expect } from 'vitest';
import { Session } from '../src/core/session.js';
import { solveSoon } from './helpers.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { solveJump } from '../src/core/solver.js';
import { dirFromYaw } from '../src/core/math.js';
import { AIM, CRUMBLE, LEDGE_WINDOW, SESSION } from '../src/config.js';

const FRAME = 1 / 60;

function newSession(storage = createMemoryStorage()) {
  return new Session({ scoreboard: new Scoreboard(storage, 'best') });
}

const solveNext = (s, opts) => solveSoon(s, opts);

/** Run frames until the session settles (ready) or the run ends. */
function runUntilSettled(s, maxSeconds = 12) {
  for (let t = 0; t < maxSeconds; t += FRAME) {
    s.update(FRAME);
    if (s.state === 'ready' || s.state === 'over') return s.state;
  }
  return s.state;
}

describe('session', () => {
  it('starts on ledge 0 in the ready state', () => {
    const s = newSession();
    expect(s.state).toBe('menu');
    s.start('t1');
    expect(s.state).toBe('ready');
    expect(s.score).toBe(0);
    expect(s.player.pos.y).toBe(s.course.ledge(0).top);
  });

  it('charging builds power and releasing jumps', () => {
    const s = newSession();
    s.start('t2');
    expect(s.beginCharge()).toBe(true);
    for (let i = 0; i < 30; i++) s.update(FRAME);
    expect(s.power).toBeGreaterThan(0.3);
    expect(s.release()).toBe(true);
    expect(s.state).toBe('air');
  });

  it('a solver-driven player climbs 30 ledges and scores each one', () => {
    const s = newSession();
    s.start('autoplay');
    for (let n = 1; n <= 30; n++) {
      const sol = solveNext(s);
      expect(sol, `jump ${n}`).not.toBeNull();
      s.jump(sol.power, sol.aimOffset);
      expect(runUntilSettled(s)).toBe('ready');
      expect(s.currentIndex).toBe(n);
      expect(s.score).toBe(n);
    }
    expect(s.best).toBe(30);
  });

  it('missing a ledge ends the run and saves the best score', () => {
    const storage = createMemoryStorage();
    const s = newSession(storage);
    s.start('miss');
    const sol = solveNext(s);
    s.jump(sol.power, sol.aimOffset);
    runUntilSettled(s);
    expect(s.score).toBe(1);
    s.jump(1, AIM.maxOffset); // way off to the side
    expect(runUntilSettled(s)).toBe('over');
    expect(s.cause === 'missed' || s.cause === 'bonked').toBe(true);
    const events = s.drainEvents().map((e) => e.type);
    expect(events).toContain('gameover');
    expect(storage.getItem('best')).toBe('1');
    // restart is gated by a short delay
    expect(s.canRestart).toBe(false);
    for (let i = 0; i < 60; i++) s.update(FRAME);
    expect(s.canRestart).toBe(true);
    s.start('miss');
    expect(s.state).toBe('ready');
    expect(s.score).toBe(0);
    expect(s.best).toBe(1);
  });

  it('landing on the far rim slips the climber off the edge', () => {
    const s = newSession();
    s.start('slip');
    const next = s.nextLedge;
    const d = dirFromYaw(s.baseYaw);
    const rimPoint = {
      ...next,
      x: next.x + d.x * next.radius * 0.88,
      z: next.z + d.z * next.radius * 0.88,
      radius: 0.12,
    };
    const i = s.currentIndex;
    const sol = solveJump(s.player.pos, rimPoint, s.course.windFor(i), [s.course.ledge(0), rimPoint], {
      baseYaw: s.baseYaw,
      requireSettle: false,
    });
    expect(sol).not.toBeNull();
    s.jump(sol.power, sol.aimOffset);
    const seen = [];
    for (let t = 0; t < 12 && s.state !== 'over'; t += FRAME) {
      s.update(FRAME);
      seen.push(...s.drainEvents().map((e) => e.type));
    }
    expect(seen).toContain('land');
    expect(seen).toContain('fall');
    expect(s.state).toBe('over');
    expect(s.cause).toBe('slipped');
  });

  it('crumbly ledges collapse under a climber who waits too long', () => {
    const s = newSession();
    s.start('crumble');
    let guard = 0;
    while (!s.standing?.crumbly && guard++ < 80) {
      const sol = solveNext(s);
      s.jump(sol.power, sol.aimOffset);
      expect(runUntilSettled(s)).toBe('ready');
    }
    expect(s.standing.crumbly).toBe(true);
    const events = [];
    for (let t = 0; t < CRUMBLE.delay + 6 && s.state !== 'over'; t += FRAME) {
      s.update(FRAME);
      events.push(...s.drainEvents().map((e) => e.type));
    }
    expect(events).toContain('collapse');
    expect(s.state).toBe('over');
    expect(s.cause).toBe('crumbled');
  });

  it('showMenu lays out a course without starting a run', () => {
    const s = newSession();
    s.showMenu();
    expect(s.state).toBe('menu');
    expect(s.seed).toBe(SESSION.menuSeed);
    expect(s.drainEvents()).toHaveLength(0);
    expect(s.canRestart).toBe(true);
    s.update(1); // nothing is simulated in the menu
    expect(s.state).toBe('menu');
  });

  it('reports a new best only when the stored best is beaten', () => {
    const storage = createMemoryStorage({ best: '2' });
    const s = newSession(storage);
    s.start('newbest');
    for (let n = 1; n <= 2; n++) {
      const sol = solveNext(s);
      s.jump(sol.power, sol.aimOffset);
      runUntilSettled(s);
      expect(s.newBest).toBe(false);
    }
    const sol = solveNext(s);
    s.jump(sol.power, sol.aimOffset);
    runUntilSettled(s);
    expect(s.newBest).toBe(true);
    expect(s.best).toBe(3);
  });

  it('uses one nearby-ledge window and declares crumble state on every ledge', () => {
    const s = newSession();
    s.start('window');
    const near = s.course.nearby(10);
    expect(near[0].index).toBe(10 - LEDGE_WINDOW.behind);
    expect(near[near.length - 1].index).toBe(10 + LEDGE_WINDOW.ahead);
    expect(s.course.nearby(0)[0].index).toBe(0);
    for (const l of s.course.ledges) {
      expect(l).toHaveProperty('crumbleLeft', null);
      expect(l).toHaveProperty('collapsed', false);
    }
  });
});
