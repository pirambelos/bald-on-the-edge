import { describe, it, expect } from 'vitest';
import { RACE, PHYSICS } from '../src/config.js';
import { Race } from '../src/core/race.js';
import { Course } from '../src/core/world.js';

/** Make player p jump to the next ledge as soon as a jump exists (stepping the whole race meanwhile). */
function jumpNext(race, p) {
  const s = race.players[p].session;
  for (let i = 0; i < 4000; i++) {
    if (s.state === 'ready') {
      const sol = s.solveNextJump();
      if (sol) return s.jump(sol.power, sol.aimOffset);
    }
    race.step();
  }
  throw new Error('no jump');
}

function settle(race, p) {
  const s = race.players[p].session;
  for (let i = 0; i < 2000 && s.state !== 'ready' && s.state !== 'over' && !race.finished; i++) race.step();
}

describe('two sessions on one course and clock', () => {
  it('share the very same ledges (and their crumbling), wind and weather, stepped from one clock', () => {
    const race = new Race('race-a');
    const [a, b] = race.players.map((p) => p.session);
    expect(a.course).toBe(b.course);
    expect(a.course.ledge(10)).toBe(b.course.ledge(10));
    expect(a.course.windFor(5)).toBe(b.course.windFor(5));
    // the same course as a solo run on that seed
    const solo = new Course('race-a');
    solo.ensure(32);
    for (let i = 0; i < 32; i++) expect([a.course.ledges[i].x, a.course.ledges[i].weather]).toEqual([solo.ledges[i].x, solo.ledges[i].weather]);
    for (let i = 0; i < 300; i++) race.step();
    expect(a.tick).toBe(race.tick);
    expect(b.tick).toBe(race.tick);
    expect(a.course.time).toBeCloseTo(race.time, 9);
  });

  it('a crumbling ledge crumbles once for both: its timer runs at real speed with two players on it', () => {
    // find a crumbly ledge both can stand on
    const race = new Race('crumble');
    const target = race.course.ledges.findIndex((l, i) => i > 0 && l.crumbly);
    expect(target).toBeGreaterThan(0);
    for (const p of [0, 1]) {
      while (race.players[p].session.currentIndex < target - 1) {
        jumpNext(race, p);
        settle(race, p);
      }
    }
    // both jump onto it, the crumble starts with the first landing
    jumpNext(race, 0);
    settle(race, 0);
    const ledge = race.course.ledge(target);
    expect(race.players[0].session.currentIndex).toBe(target);
    const started = ledge.crumbleStart;
    let collapsedAt = null;
    for (let i = 0; i < 2000 && collapsedAt === null; i++) {
      race.step();
      if (ledge.collapsed) collapsedAt = race.time;
    }
    expect(collapsedAt - started).toBeCloseTo(2.4, 1); // CRUMBLE.delay, not twice as fast
    expect(race.drainEvents().map((e) => e.type)).toContain('collapse');
  });
});

describe('respawn after a fall', () => {
  it('waits the countdown, then starts again from the last ledge stood on', () => {
    const race = new Race('respawn');
    const p = race.players[0];
    const s = p.session;
    for (let n = 0; n < 3; n++) {
      jumpNext(race, 0);
      settle(race, 0);
    }
    const last = s.currentIndex;
    s.jump(1, 1.3); // way off
    let overAt = null;
    let backAt = null;
    for (let i = 0; i < 3000 && backAt === null; i++) {
      race.step();
      if (s.state === 'over' && overAt === null) overAt = race.time;
      if (overAt !== null && s.state === 'ready') backAt = race.time;
    }
    expect(overAt).not.toBeNull();
    expect(backAt - overAt).toBeCloseTo(RACE.respawnDelay, 1);
    expect(s.currentIndex).toBe(last);
    const l = race.course.ledge(last);
    expect(s.player.pos).toEqual({ x: l.x, y: l.top, z: l.z });
    expect(p.falls).toBe(1);
    expect(s.tick).toBe(race.tick);
  });
});

describe('win condition', () => {
  it('the first to stand on ledge 30 wins; the result waits for the other or the grace time', () => {
    const race = new Race('win', { goal: 6 });
    // player 0 climbs; player 1 stays put
    while (race.winner === null) {
      jumpNext(race, 0);
      settle(race, 0);
    }
    expect(race.winner).toBe(0);
    expect(race.players[0].session.state).toBe('ready'); // settled on the goal, not sliding
    expect(race.players[0].session.currentIndex).toBe(6);
    expect(race.players[0].finishTime).toBeCloseTo(race.winTime, 9);
    expect(race.players[1].finishTime).toBeNull();
    expect(race.finished).toBe(false);
    for (let i = 0; i < Math.ceil(RACE.graceSeconds / PHYSICS.dt) + 2; i++) race.step();
    expect(race.finished).toBe(true);
    const tick = race.tick;
    race.update(1);
    expect(race.tick).toBe(tick); // nothing moves after the result
    expect(RACE.goal).toBe(30);
  });

  it('when both finish the result comes at once, with both times', () => {
    const race = new Race('both', { goal: 4 });
    while (race.players.some((p) => p.finishTime === null)) {
      for (const p of [0, 1]) {
        if (race.players[p].finishTime !== null) continue;
        jumpNext(race, p);
        settle(race, p);
      }
    }
    expect(race.finished).toBe(true);
    const [t0, t1] = race.players.map((p) => p.finishTime);
    expect(Math.min(t0, t1)).toBe(race.winTime);
  });
});
