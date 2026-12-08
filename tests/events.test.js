// Session events carry what the game needs, in an order where the more
// specific messages win; blur cancels a charge; the daily climb has no checkpoints.
import { describe, it, expect } from 'vitest';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { solveJump } from '../src/core/solver.js';
import { dirFromYaw } from '../src/core/math.js';
import { landingFeedback } from '../src/controllers/feedback.js';
import { TEXT } from '../src/strings.js';
import { CHECKPOINT } from '../src/config.js';
import { solveSoon } from './helpers.js';

const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

describe('landing events', () => {
  it('a landing and a slip in the same frame: the land event alone is enough to react to it', () => {
    const s = newSession();
    s.start('slip');
    const next = s.nextLedge;
    const d = dirFromYaw(s.baseYaw);
    const rimPoint = { ...next, x: next.x + d.x * next.radius * 0.88, z: next.z + d.z * next.radius * 0.88, radius: 0.12 };
    const sol = solveJump(s.player.pos, rimPoint, s.course.windFor(0), [s.course.ledge(0), rimPoint], {
      baseYaw: s.baseYaw,
      requireSettle: false,
    });
    s.jump(sol.power, sol.aimOffset);
    s.drainEvents();
    // many ticks without handling events in between, as in one long frame
    for (let i = 0; i < 2000 && s.state !== 'over'; i++) s.step();
    const events = s.drainEvents();
    const types = events.map((e) => e.type);
    expect(types).toContain('land');
    expect(types).toContain('fall');
    expect(s.standing).toBeNull(); // what the old handler read, and crashed on
    const land = events.find((e) => e.type === 'land');
    expect(land.ledge).toBe(next);
    expect(land.top).toBe(next.top);
    const fb = landingFeedback(land);
    expect(fb.sound).toBe('rim');
    expect(fb.toast.text).toBe(TEXT.toasts.slippery);
  });

  it('is emitted before the more specific events of the same landing, so their messages win', () => {
    const s = newSession();
    s.start('crumble');
    let order = null;
    for (let n = 0; n < 80 && !order; n++) {
      const sol = solveSoon(s);
      s.jump(sol.power, sol.aimOffset);
      for (let t = 0; t < 12 && s.state !== 'ready'; t += 1 / 60) s.update(1 / 60);
      const types = s.drainEvents().map((e) => e.type);
      if (types.includes('crumbleStart')) order = types;
    }
    expect(order.indexOf('land')).toBeLessThan(order.indexOf('crumbleStart'));
  });
});

describe('charge cancel', () => {
  it('cancelling a charge returns to standing without jumping', () => {
    const s = newSession();
    s.start('cancel');
    s.beginCharge();
    for (let i = 0; i < 30; i++) s.update(1 / 60);
    expect(s.power).toBeGreaterThan(0);
    expect(s.cancelCharge()).toBe(true);
    expect(s.state).toBe('ready');
    expect(s.power).toBe(0);
    expect(s.release()).toBe(false); // a late release does nothing
    expect(s.state).toBe('ready');
    expect(s.cancelCharge()).toBe(false);
  });
});

describe('checkpoints and the daily climb', () => {
  it('a daily run notes and announces no checkpoint', () => {
    const run = (checkpoints) => {
      const s = newSession();
      s.start('cp', { checkpoints });
      const types = [];
      while (s.currentIndex < CHECKPOINT.every + 1) {
        const sol = solveSoon(s);
        s.jump(sol.power, sol.aimOffset);
        for (let t = 0; t < 12 && s.state !== 'ready'; t += 1 / 60) s.update(1 / 60);
        types.push(...s.drainEvents().map((e) => e.type));
      }
      return { s, types };
    };
    const daily = run(false);
    expect(daily.s.checkpoint).toBeNull();
    expect(daily.types).not.toContain('checkpoint');
    const normal = run(true);
    expect(normal.s.checkpoint).toBe(CHECKPOINT.every);
    expect(normal.types).toContain('checkpoint');
  });
});

describe('after game over', () => {
  it('nothing is simulated any more, but the views keep their clock and restart is possible', () => {
    const s = newSession();
    let ticks = 0;
    s.onTick = () => ticks++;
    s.start('over-guard');
    s.jump(1, 1.3);
    for (let i = 0; i < 4000 && s.state !== 'over'; i++) s.step();
    expect(s.state).toBe('over');
    s.drainEvents();
    const frozen = { tick: s.tick, ticks, pos: { ...s.player.pos }, cap: JSON.stringify(s.cap), time: s.time };
    for (let i = 0; i < 600; i++) s.update(1 / 60);
    expect(s.tick).toBe(frozen.tick);
    expect(ticks).toBe(frozen.ticks); // onTick no longer called
    expect(s.player.pos).toEqual(frozen.pos);
    expect(JSON.stringify(s.cap)).toBe(frozen.cap);
    expect(s.drainEvents()).toHaveLength(0);
    expect(s.time).toBe(frozen.time);
    expect(s.viewTime).toBeGreaterThan(frozen.time + 9); // views keep moving on the game-over screen
    expect(s.canRestart).toBe(true);
  });

  it('a cap landing event says where it came down and where he was', () => {
    const s = newSession();
    s.start('cap-event');
    s.jump(0.5, 0);
    // knock the cap off by hand and let it come down on the start ledge
    s.cap.state = 'flying';
    s.cap.pos = { x: s.player.pos.x, y: s.player.pos.y + 3, z: s.player.pos.z };
    s.cap.vel = { x: 0, y: 0, z: 0 };
    s.cap.index = 0;
    let landed = null;
    for (let i = 0; i < 600 && !landed; i++) {
      s.step();
      landed = s.drainEvents().find((e) => e.type === 'capLanded') ?? null;
    }
    expect(landed).not.toBeNull();
    expect(landed.ledgeIndex).toBe(0);
    expect(typeof landed.climberIndex).toBe('number');
  });
});
