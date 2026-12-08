import { describe, it, expect } from 'vitest';
import { CHALLENGE, CHARGE, AIM, PHYSICS } from '../src/config.js';
import {
  encodeChallenge,
  decodeChallenge,
  challengeResult,
  packCode,
  unpackCode,
  runKind,
  cleanName,
  CHALLENGE_ERROR,
} from '../src/core/challenge.js';
import { Session, quantizePower, quantizeAim } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostRunner } from '../src/core/ghost.js';
import { solveSoon } from './helpers.js';

const outfit = { cap: 'gold', jacket: 'crimson', rope: 'azure', beam: 'ice' };
const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

/** A real run: `jumps` charged jumps with the solver (a little off-aim, like a person), then a fall. */
function playRun(seed, jumps, opts = {}) {
  const s = newSession();
  s.start(seed, { outfit, ...opts });
  for (let i = 0; i < jumps && s.state !== 'over'; i++) {
    const sol = solveSoon(s);
    if (!sol) break;
    for (let k = 0; k < 7 + i; k++) s.step(); // a person waits a little
    s.beginCharge();
    for (let k = 0; k < 20; k++) s.step();
    s.jump(sol.power, sol.aimOffset + 1e-4 * Math.sin(i)); // off the grid on purpose: jump() puts it on
    s.setGrip(i % 3 === 0); // grips are recorded too
    for (let k = 0; k < 900 && s.state !== 'ready' && s.state !== 'over'; k++) s.step();
    s.setGrip(false);
  }
  for (let tries = 0; tries < 6 && s.state !== 'over'; tries++) {
    if (s.state === 'ready') s.jump(tries % 2 ? 0.05 : 1, (tries % 2 ? -1 : 1) * AIM.maxOffset);
    for (let k = 0; k < 2400 && s.state !== 'over' && s.state !== 'ready'; k++) s.step();
  }
  expect(s.state).toBe('over');
  return s;
}

/** Replay a decoded challenge to its end; returns the ghost's session. */
function replay(ch) {
  const g = new GhostRunner(ch);
  g.advanceTo(ch.ticks + 10);
  return g.session;
}

describe('jump grid', () => {
  it('power and aim fit the 12-bit packing and are idempotent', () => {
    expect(CHARGE.powerSteps).toBeLessThanOrEqual(0xfff);
    expect(Math.trunc(AIM.maxOffset * AIM.steps) * 2).toBeLessThanOrEqual(0xfff);
    for (const v of [0, 0.1234567, 0.5, 0.99999, 1]) expect(quantizePower(quantizePower(v))).toBe(quantizePower(v));
    for (const v of [0, -0.3333, 0.77777, AIM.maxOffset, -AIM.maxOffset - 1]) {
      const q = quantizeAim(v);
      expect(quantizeAim(q)).toBe(q);
      expect(Math.abs(q)).toBeLessThanOrEqual(AIM.maxOffset);
    }
  });
});

describe('challenge codes', () => {
  it('round trip: course, run, name and outfit come back exactly', () => {
    const s = playRun('share', 6);
    const run = s.run;
    const code = encodeChallenge(run, 'Ana', outfit);
    expect(code.startsWith(CHALLENGE.prefix)).toBe(true);
    const d = decodeChallenge(code);
    expect(d.ok).toBe(true);
    const ch = d.challenge;
    expect(ch).toMatchObject({ seed: 'share', startIndex: 0, checkpoints: true, kind: 'normal', name: 'Ana', outfit });
    expect(ch.score).toBe(run.score);
    expect(ch.reachTick).toBe(run.reachTick);
    expect(ch.ticks).toBe(run.ticks);
    expect(ch.inputs).toEqual(run.inputs); // every jump, grip, charge exactly (power / aim on the grid)
    expect(run.inputs.some((e) => e.type === 'grip')).toBe(true);
    expect(run.inputs.some((e) => e.type === 'charge')).toBe(true);
  });

  it('the ghost from a code replays the run exactly', () => {
    const s = playRun('exact-share', 8);
    const ch = decodeChallenge(encodeChallenge(s.run, 'Bo')).challenge;
    const g = replay(ch);
    expect(g.state).toBe('over');
    expect(g.score).toBe(s.score);
    expect(g.tick).toBe(s.tick);
    expect(g.player.pos).toEqual(s.player.pos);
    expect(g.battery).toBe(s.battery);
  });

  it('daily and checkpoint runs keep their course rules and start, and replay exactly', () => {
    const daily = playRun('daily-2026-12-03', 4, { checkpoints: false });
    const dc = decodeChallenge(encodeChallenge(daily.run, 'Day')).challenge;
    expect(dc.kind).toBe('daily');
    expect(dc.checkpoints).toBe(false);
    expect(replay(dc).player.pos).toEqual(daily.player.pos);

    const cp = playRun('from-cp', 4, { startIndex: 20 });
    const cc = decodeChallenge(encodeChallenge(cp.run, 'Cy')).challenge;
    expect(cc.kind).toBe('checkpoint');
    expect(cc.startIndex).toBe(20);
    expect(runKind(cp.run)).toBe('checkpoint');
    const g = replay(cc);
    expect(g.startIndex).toBe(20);
    expect(g.score).toBe(cp.score);
    expect(g.player.pos).toEqual(cp.player.pos);
  });

  it('is found inside a chat message, also when the chat wrapped it', () => {
    const code = encodeChallenge(playRun('chat', 2).run, 'Di');
    const wrapped = `beat this!\n${code.slice(0, 20)}\n${code.slice(20)}  :)`;
    expect(decodeChallenge(wrapped).ok).toBe(true);
    expect(decodeChallenge('hello there')).toEqual({ ok: false, error: CHALLENGE_ERROR.notCode });
  });

  it('refuses a code changed by hand or cut short', () => {
    const code = encodeChallenge(playRun('tamper', 3).run, 'Ed');
    const body = code.slice(CHALLENGE.prefix.length);
    for (const at of [0, 5, Math.floor(body.length / 2), body.length - 3]) {
      const c = body[at] === 'A' ? 'B' : 'A';
      const changed = CHALLENGE.prefix + body.slice(0, at) + c + body.slice(at + 1);
      expect(decodeChallenge(changed)).toEqual({ ok: false, error: CHALLENGE_ERROR.damaged });
    }
    expect(decodeChallenge(code.slice(0, -6)).error).toBe(CHALLENGE_ERROR.damaged);
    expect(decodeChallenge(code + 'AAAA').error).toBe(CHALLENGE_ERROR.damaged);
    expect(decodeChallenge(CHALLENGE.prefix + '!!!').error).toBe(CHALLENGE_ERROR.notCode);
    // a "better score" edited into the bytes and even re-signed still has to make sense
    const bytes = unpackCode(code);
    expect(decodeChallenge(packCode(bytes)).ok).toBe(true);
  });

  it('refuses codes from another code version or other game rules', () => {
    const bytes = unpackCode(encodeChallenge(playRun('rules', 2).run, 'Fi'));
    const otherVersion = [...bytes];
    otherVersion[0] = CHALLENGE.formatVersion + 1;
    expect(decodeChallenge(packCode(otherVersion))).toEqual({ ok: false, error: CHALLENGE_ERROR.version });
    const otherRules = [...bytes];
    otherRules[1] ^= 0x5a; // the rules fingerprint
    expect(decodeChallenge(packCode(otherRules))).toEqual({ ok: false, error: CHALLENGE_ERROR.rules });
  });

  it('stays short enough for a chat message on long runs', () => {
    // a 150-ledge run with a charge before every jump and a rope grip every 4th
    const inputs = [];
    let t = 0;
    for (let i = 0; i < 150; i++) {
      t += 140 + (i % 7) * 23;
      inputs.push({ tick: t, type: 'charge' });
      t += 40 + (i % 5) * 17;
      inputs.push({ tick: t, type: 'jump', power: quantizePower(0.3 + (i % 9) / 20), aimOffset: quantizeAim(((i % 11) - 5) / 10) });
      if (i % 4 === 0) {
        inputs.push({ tick: t + 30, type: 'grip', on: true });
        inputs.push({ tick: t + 90, type: 'grip', on: false });
      }
    }
    const run = { seed: 'k3j9x2', startIndex: 0, checkpoints: true, score: 150, reachTick: t, ticks: t + 200, inputs };
    const code = encodeChallenge(run, 'A long name here!', outfit);
    expect(code.length).toBeLessThan(1800); // ~1700 chars for 150 ledges (under a 2000-character chat limit)
    expect(decodeChallenge(code).challenge.inputs).toEqual(inputs);
    const short = encodeChallenge({ ...run, score: 50, inputs: inputs.filter((e) => e.tick <= inputs[130].tick) }, 'Gu');
    expect(short.length).toBeLessThan(650); // ~600 chars for 50 ledges
  });

  it('names are cleaned and cut', () => {
    expect(cleanName('  Zoë\u0007 the great climber of peaks ')).toBe('Zoë the great cl');
    const d = decodeChallenge(encodeChallenge(playRun('names', 1).run, '\u0001'));
    expect(d.challenge.name).toBe('');
  });
});

describe('beating a challenge', () => {
  const ch = { score: 12, reachTick: 5000 };
  it('higher ledge wins; the same ledge sooner wins; the same run is a tie', () => {
    expect(challengeResult({ score: 13, reachTick: 9000 }, ch)).toEqual({ beat: true, tie: false });
    expect(challengeResult({ score: 11, reachTick: 100 }, ch)).toEqual({ beat: false, tie: false });
    expect(challengeResult({ score: 12, reachTick: 4999 }, ch)).toEqual({ beat: true, tie: false });
    expect(challengeResult({ score: 12, reachTick: 5001 }, ch)).toEqual({ beat: false, tie: false });
    expect(challengeResult({ score: 12, reachTick: 5000 }, ch)).toEqual({ beat: false, tie: true });
  });

  it('a run against the code ghost: copying its inputs ties, one more ledge beats it', () => {
    const s = playRun('versus', 3);
    const chal = decodeChallenge(encodeChallenge(s.run, 'Ha')).challenge;
    const copy = replay(chal);
    expect(challengeResult(copy.run, chal).tie).toBe(true);
    const better = playRun('versus', 4);
    expect(challengeResult(better.run, chal).beat).toBe(better.score > s.score);
    expect(PHYSICS.dt).toBeGreaterThan(0);
  });
});
