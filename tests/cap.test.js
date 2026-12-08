import { describe, it, expect, afterEach } from 'vitest';
import { CAP } from '../src/config.js';
import { createCap, knockCap, capStep } from '../src/core/cap.js';
import { makeLedge } from '../src/core/world.js';
import { Session } from '../src/core/session.js';
import { solveSoon } from './helpers.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';

const FRAME = 1 / 60;
const saved = { ...CAP };
afterEach(() => Object.assign(CAP, saved));

/** A tiny stand-in course: ledges along +Z. */
function fakeCourse(ledges) {
  return {
    ledge: (i) => ledges[Math.max(0, Math.min(i, ledges.length - 1))],
    range: (a, b) => ledges.slice(Math.max(0, a), Math.min(ledges.length, b + 1)),
  };
}

const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

function settle(s) {
  const events = [];
  for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += FRAME) {
    s.update(FRAME);
    events.push(...s.drainEvents());
  }
  return events;
}

describe('cap physics', () => {
  it('flies with the wind, tumbles, and lands on a ledge top', () => {
    const ledges = [makeLedge(0, 0, 0, 0, 2), makeLedge(1, 0, 6, -2, 3)];
    const course = fakeCourse(ledges);
    const cap = createCap();
    knockCap(cap, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 6 }, { x: 1, z: 0 }, 0);
    expect(cap.state).toBe('flying');
    let ev = null;
    let maxSpin = 0;
    for (let i = 0; i < 2000 && !ev; i++) {
      ev = capStep(cap, course, { x: 1, z: 0 });
      maxSpin = Math.max(maxSpin, cap.rot.x);
    }
    expect(ev).toBe('capLanded');
    expect(cap.state).toBe('resting');
    expect(cap.ledge).toBe(ledges[1]);
    expect(cap.pos.y).toBe(-2);
    expect(cap.pos.x).toBeGreaterThan(0); // carried by the wind
    expect(maxSpin).toBeGreaterThan(1); // tumbled
  });

  it('is lost when it falls into the void, and falls again if its ledge collapses', () => {
    const ledges = [makeLedge(0, 0, 0, 0, 1), makeLedge(1, 0, 6, 0, 1)];
    const course = fakeCourse(ledges);
    const cap = createCap();
    knockCap(cap, { x: 5, y: 0, z: 3 }, { x: 0, y: 0, z: 0 }, { x: 0, z: 0 }, 0);
    let ev = null;
    for (let i = 0; i < 5000 && ev !== 'capLost'; i++) ev = capStep(cap, course, { x: 0, z: 0 });
    expect(cap.state).toBe('lost');

    const rest = createCap();
    rest.state = 'resting';
    rest.ledge = ledges[1];
    rest.pos = { x: 0, y: 0, z: 6 };
    expect(capStep(rest, course, { x: 0, z: 0 })).toBeNull();
    ledges[1].collapsed = true;
    expect(capStep(rest, course, { x: 0, z: 0 })).toBe('capFalling');
    expect(rest.state).toBe('flying');
  });
});

describe('cap in a run', () => {
  it('a strong gust at the top of a jump blows it off', () => {
    CAP.hardLanding = Infinity; // only gusts in this test
    const s = newSession();
    s.start('gusty');
    for (let n = 0; n < 80 && Math.hypot(s.wind.x, s.wind.z) < CAP.gustWind; n++) {
      const sol = solveSoon(s);
      s.jump(sol.power, sol.aimOffset);
      settle(s);
    }
    expect(Math.hypot(s.wind.x, s.wind.z)).toBeGreaterThanOrEqual(CAP.gustWind);
    expect(s.capOn).toBe(true);
    const sol = solveSoon(s);
    s.jump(sol.power, sol.aimOffset);
    const events = settle(s);
    expect(events.find((e) => e.type === 'capOff')?.reason).toBe('gust');
    expect(s.capOn).toBe(false);
  });

  it('a hard landing knocks it off', () => {
    CAP.hardLanding = 1; // any landing is "hard" for this test
    const s = newSession();
    s.start('hard');
    const sol = solveSoon(s);
    s.jump(sol.power, sol.aimOffset);
    const events = settle(s);
    expect(events.find((e) => e.type === 'capOff')?.reason).toBe('landing');
    expect(s.cap.state === 'flying' || s.cap.state === 'resting' || s.cap.state === 'lost').toBe(true);
  });

  it('landing on the ledge where the cap lies puts it back on', () => {
    const s = newSession();
    s.start('pickup');
    const next = s.nextLedge;
    s.cap.state = 'resting';
    s.cap.ledge = next;
    s.cap.pos = { x: next.x, y: next.top, z: next.z };
    const sol = solveSoon(s);
    s.jump(sol.power, sol.aimOffset);
    const events = settle(s);
    expect(events.map((e) => e.type)).toContain('capPickup');
    expect(s.capOn).toBe(true);
  });

  it('the game-over event says whether the cap was still on', () => {
    const s = newSession();
    s.start('capover');
    s.jump(1, 1.3);
    const over = settle(s).find((e) => e.type === 'gameover');
    expect(over.capOn).toBe(true);
  });

  it('the ghost replays the cap exactly', () => {
    const s = newSession();
    s.start('gusty');
    let capOffTick = -1;
    for (let n = 0; n < 80 && s.state !== 'over'; n++) {
      if (capOffTick >= 0 && n > 3) break;
      const sol = solveSoon(s);
      if (!sol) break;
      s.jump(sol.power, sol.aimOffset);
      for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += FRAME) {
        s.update(FRAME * 0.83);
        for (const e of s.drainEvents()) if (e.type === 'capOff' && capOffTick < 0) capOffTick = s.tick;
      }
    }
    expect(capOffTick).toBeGreaterThan(0);
    s.jump(1, 1.3);
    for (let t = 0; t < 12 && s.state !== 'over'; t += FRAME) s.update(FRAME);
    const run = s.run;
    const trace = [];
    const g = new GhostRunner(run);
    for (let t = 0; t <= run.ticks; t += 9) {
      g.advanceTo(t);
      trace.push(g.session.cap.state);
    }
    g.advanceTo(run.ticks);
    expect(trace).toContain('flying');
    expect(g.session.cap.state).toBe(s.cap.state);
    expect(g.session.cap.pos).toEqual(s.cap.pos);
    expect(g.session.cap.rot).toEqual(s.cap.rot);
  });
});
