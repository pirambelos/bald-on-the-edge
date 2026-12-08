import { describe, it, expect } from 'vitest';
import { PHYSICS, CRUMBLE } from '../src/config.js';
import { REPLAY } from '../src/viewConfig.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { FallRecorder, frameIndexAt, ReplayPlayer } from '../src/core/replay.js';
import { dirFromYaw } from '../src/core/math.js';
import { solveJump } from '../src/core/solver.js';

const FRAME = 1 / 60;

function setup(seed) {
  const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
  const rec = new FallRecorder(REPLAY.seconds);
  const live = new Map(); // tick -> position, for checking exactness
  s.onTick = (sess) => {
    rec.capture(sess);
    live.set(sess.tick, { ...sess.player.pos });
  };
  s.start(seed);
  rec.reset();
  return { s, rec, live };
}

function jumpNext(s) {
  for (let w = 0; w < 4000; w++) {
    if (s.state === 'ready') {
      const sol = s.solveNextJump();
      if (sol) return s.jump(sol.power, sol.aimOffset);
    }
    s.update(FRAME);
  }
  throw new Error('no jump');
}

function settle(s) {
  for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += FRAME) s.update(FRAME);
}

function untilOver(s) {
  for (let t = 0; t < 20 && s.state !== 'over'; t += FRAME) s.update(FRAME);
  for (let t = 0; t < 2; t += FRAME) s.update(FRAME); // the game keeps ticking on the game-over screen
}

/** Shared checks: the window ends at game over, holds the mistake, and matches the live run exactly. */
function checkReplay({ s, rec, live }, cause) {
  expect(s.state).toBe('over');
  expect(s.cause).toBe(cause);
  const frames = rec.frames();
  expect(frames.length).toBeGreaterThan(30);
  expect(frames.length).toBeLessThanOrEqual(rec.capacity);
  const last = frames[frames.length - 1];
  expect(last.state).toBe('over');
  expect(last.tick).toBe(s.tick); // the recording ends at the game-over tick (nothing is simulated after it)
  for (let i = 1; i < frames.length; i++) expect(frames[i].tick).toBe(frames[i - 1].tick + 1);
  for (const f of frames) expect(f.pos).toEqual(live.get(f.tick));
  const m = frameIndexAt(frames, s.mistakeTick);
  expect(m).toBeGreaterThanOrEqual(0);
  return { frames, mistake: frames[m] };
}

describe('fall replay recording', () => {
  it('missing a ledge', () => {
    const ctx = setup('replay-miss');
    for (let n = 0; n < 3; n++) {
      jumpNext(ctx.s);
      settle(ctx.s);
    }
    ctx.s.jump(1, 1.3);
    untilOver(ctx.s);
    const { mistake } = checkReplay(ctx, 'missed');
    expect(['ready', 'air', 'charging']).toContain(mistake.state);
  });

  it('slipping off a rim', () => {
    const ctx = setup('slip');
    const s = ctx.s;
    const next = s.nextLedge;
    const d = dirFromYaw(s.baseYaw);
    const rimPoint = { ...next, x: next.x + d.x * next.radius * 0.88, z: next.z + d.z * next.radius * 0.88, radius: 0.12 };
    const sol = solveJump(s.player.pos, rimPoint, s.course.windFor(0), [s.course.ledge(0), rimPoint], { baseYaw: s.baseYaw, requireSettle: false });
    s.jump(sol.power, sol.aimOffset);
    untilOver(s);
    const { frames, mistake } = checkReplay(ctx, 'slipped');
    expect(mistake.state).toBe('air'); // the tick he slid off
    expect(frames.some((f) => f.state === 'sliding')).toBe(true);
  });

  it('a crumbling ledge', () => {
    const ctx = setup('crumble');
    const s = ctx.s;
    while (!s.standing?.crumbly) {
      jumpNext(s);
      settle(s);
    }
    const ledge = s.standing;
    for (let t = 0; t < CRUMBLE.delay + 1 && s.state !== 'air'; t += FRAME) s.update(FRAME);
    untilOver(s);
    const { frames, mistake } = checkReplay(ctx, 'crumbled');
    // the collapse is inside the window, so the view can show the pillar before and after
    expect(ledge.collapseTime).toBeGreaterThanOrEqual(frames[0].time);
    expect(Math.abs(mistake.time - ledge.collapseTime)).toBeLessThanOrEqual(PHYSICS.dt + 1e-9);
  });

  it('hitting a pillar side', () => {
    // find a too-weak jump towards a higher ledge
    let ctx = null;
    for (const seed of ['bonk-a', 'bonk-b', 'bonk-c', 'bonk-d', 'bonk-e', 'bonk-f']) {
      for (let n = 0; n < 25 && !ctx; n++) {
        const c = setup(seed);
        for (let k = 0; k < n; k++) {
          jumpNext(c.s);
          settle(c.s);
        }
        if (c.s.state !== 'ready' || c.s.nextLedge.top < c.s.standing.top + 0.5) continue;
        const sol = c.s.solveNextJump();
        if (!sol) continue;
        c.s.jump(sol.power * 0.8, sol.aimOffset);
        untilOver(c.s);
        if (c.s.cause === 'bonked') ctx = c;
      }
      if (ctx) break;
    }
    expect(ctx).not.toBeNull();
    const { mistake } = checkReplay(ctx, 'bonked');
    expect(mistake.state).toBe('air');
  });

  it('keeps only the last seconds', () => {
    const ctx = setup('long');
    for (let n = 0; n < 6; n++) {
      jumpNext(ctx.s);
      settle(ctx.s);
    }
    for (let i = 0; i < 900; i++) ctx.s.step(); // wait 7.5 s
    ctx.s.jump(1, 1.3);
    untilOver(ctx.s);
    const frames = ctx.rec.frames();
    expect(frames.length).toBe(ctx.rec.capacity);
    expect(frames[frames.length - 1].time - frames[0].time).toBeCloseTo(REPLAY.seconds, 1);
  });

  it('records the rain and fog that were on screen at each moment', () => {
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    const rec = new FallRecorder(REPLAY.seconds);
    const mix = { rain: 0, fog: 0 };
    s.onTick = (sess) => rec.capture(sess, mix);
    s.start('mix');
    for (let i = 0; i < 50; i++) {
      mix.rain = i / 50;
      mix.fog = 1 - i / 50;
      s.step();
    }
    const frames = rec.frames();
    expect(frames[10].rain).toBeCloseTo(10 / 50);
    expect(frames[10].fog).toBeCloseTo(1 - 10 / 50);
    expect(frames[49].rain).toBeCloseTo(49 / 50);
  });
});

describe('replay playback', () => {
  const frames = Array.from({ length: 121 }, (_, i) => ({ tick: i, time: i * PHYSICS.dt }));

  it('plays in slow motion and animates only while playing', () => {
    const p = new ReplayPlayer(frames, { slowMotion: 0.5, scrubRate: 1 });
    expect(p.playing).toBe(true);
    const anim = p.advance(0.1);
    expect(anim).toBeCloseTo(0.05);
    expect(p.head).toBeCloseTo(0.05 / PHYSICS.dt);
    p.togglePause();
    const head = p.head;
    for (let i = 0; i < 30; i++) expect(p.advance(1 / 60)).toBe(0); // paused: nothing moves
    expect(p.head).toBe(head);
  });

  it('scrubbing pauses, moves the playhead and does not animate', () => {
    const p = new ReplayPlayer(frames, { slowMotion: 0.5, scrubRate: 1 });
    p.scrubTo(0.5);
    expect(p.playing).toBe(false);
    expect(p.frame.tick).toBe(60);
    expect(p.advance(0.25, -1)).toBe(0);
    expect(p.head).toBeCloseTo(60 - 0.25 / PHYSICS.dt);
    p.advance(10, 1);
    expect(p.head).toBe(p.last); // clamped
    p.togglePause(); // at the end, play restarts from the beginning
    expect(p.head).toBe(0);
    expect(p.playing).toBe(true);
  });
});
